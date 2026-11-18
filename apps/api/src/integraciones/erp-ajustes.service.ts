import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { leerAjustesErp, type AjustesErp } from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { ErpnextCliente } from './erpnext.cliente';
import { ErpDocumentosService } from './erp-documentos.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { CLAVE_COPIA_AJUSTES, CLAVE_ESTADO_AJUSTES, LECTOR_AJUSTES, ajustesDesdeErp, leerCopiaAjustes, type CopiaAjustes, type EstadoAjustes } from './ajustes-copia';

/** Cada cuanto se le pregunta al ERP si cambio algo. Con la version conocida la respuesta es de una linea. */
const CADA_MS = 5 * 60_000;

/**
 * Los ajustes de asistencia que se configuran en el ERP (ADR-116). La app le
 * pregunta al ERP cada 5 minutos (y con el boton "Traer ahora") si hay una
 * version nueva; si la hay y esta bien formada, la guarda como copia y le avisa
 * al ERP que la aplico. Si viene mal, sigue con la copia anterior y le dice al
 * ERP por que. El ERP no escribe nada en la app.
 */
@Injectable()
export class ErpAjustesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly documentos: ErpDocumentosService,
    private readonly acceso: PermisosAccesoService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 45_000);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<void> {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      const empresas = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of empresas) {
        const a = await leerAjusteErp(this.prisma, empresaId);
        if (a.activa && a.ajustes) await this.traer(empresaId);
      }
    } catch (e) {
      this.log.error(`Los ajustes de asistencia no se pudieron consultar: ${(e as Error).message}`);
    } finally {
      this.enCurso = false;
    }
  }

  /** Consulta el ERP y aplica la version nueva si la hay. Nunca lanza: lo que pasa queda en el estado. */
  async traer(empresaId: number): Promise<EstadoAjustes> {
    const copia = await leerCopiaAjustes(this.prisma, empresaId);
    const previo = await this.ultimoEstado(empresaId);
    const consultado = new Date().toISOString();
    const version = copia?.ajustes.version ?? null;
    let estado: EstadoAjustes;
    try {
      // Una copia leida con un lector anterior se pide entera (sin version): el ERP la manda de nuevo y se relee.
      const r = await this.erp.ajustesAsistencia(copia?.lector === LECTOR_AJUSTES ? version : null);
      if (r === null) {
        estado = { consultado, ok: false, version, error: 'Este ERP todavía no tiene los ajustes de asistencia', acusado: false };
      } else if (r.unchanged === true) {
        // Sin cambios. Si el acuse de esa version no habia llegado, se manda ahora.
        const acusado = previo?.acusado && previo.version === version ? true : version ? await this.acusar(version, true, 'Aplicada') : false;
        estado = { consultado, ok: true, version, error: null, acusado };
      } else {
        const leido = leerAjustesErp(r);
        if (!leido.ok) {
          const nueva = typeof r.version === 'string' ? r.version : '';
          this.log.warn(`Los ajustes de asistencia del ERP no se aplicaron: ${leido.error}`);
          const acusado = nueva ? await this.acusar(nueva, false, leido.error) : false;
          estado = { consultado, ok: false, version, error: `El ERP mandó algo que no se pudo leer: ${leido.error}`, acusado };
        } else {
          // El ERP deja de definir los permisos: quien podia marcar afuera lo conserva en la app (ADR-119).
          if (copia?.ajustes.permisosApp != null && leido.ajustes.permisosApp == null) await this.acceso.conservarFueraAlVolver(empresaId);
          await this.guardarCopia(empresaId, { ajustes: leido.ajustes, recibido: consultado, lector: LECTOR_AJUSTES });
          this.acceso.invalidar(empresaId);
          // Cada version aplicada queda en Auditoria (como "Sistema"): que cambio de version y que traia.
          await this.prisma.client.auditoria.create({
            data: {
              empresaId,
              usuarioId: null,
              accion: 'integracion.ajustes_erp',
              entidad: 'ajuste',
              entidadId: leido.ajustes.version,
              antes: version ? { version } : undefined,
              despues: { version: leido.ajustes.version, generado: leido.ajustes.generado, ...cuentaDe(leido.ajustes) },
            },
          });
          this.log.log(`Ajustes de asistencia del ERP: version ${leido.ajustes.version} aplicada`);
          const acusado = await this.acusar(leido.ajustes.version, true, resumenCorto(leido.ajustes));
          estado = { consultado, ok: true, version: leido.ajustes.version, error: null, acusado };
        }
      }
    } catch (e) {
      estado = { consultado, ok: false, version, error: (e as Error).message, acusado: previo?.version === version ? (previo?.acusado ?? false) : false };
      if (previo?.error !== estado.error) this.log.warn(`Ajustes de asistencia del ERP: ${estado.error}`);
    }
    // Los documentos (ADR-117) se ponen al dia en cada consulta que salio bien: asi un archivo que no bajo se reintenta solo.
    if (estado.ok) {
      const docs = (await leerCopiaAjustes(this.prisma, empresaId))?.ajustes.documentos;
      if (Array.isArray(docs)) {
        try {
          estado.documentos = await this.documentos.sincronizar(empresaId, docs);
        } catch (e) {
          estado.documentos = { publicados: 0, archivados: 0, pendientes: [`No se pudieron copiar los documentos: ${(e as Error).message}`] };
          this.log.error(estado.documentos.pendientes[0]!);
        }
      }
    } else if (previo?.documentos) {
      estado.documentos = previo.documentos;
    }
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_AJUSTES } },
      create: { empresaId, clave: CLAVE_ESTADO_AJUSTES, valor: { ...estado } },
      update: { valor: { ...estado } },
    });
    return estado;
  }

  private async acusar(version: string, ok: boolean, detalle: string): Promise<boolean> {
    try {
      await this.erp.acusarAjustes(version, ok, detalle);
      return true;
    } catch (e) {
      // El acuse es un aviso para RR.HH. en el ERP: si no llega, se reintenta en la vuelta siguiente.
      this.log.warn(`El ERP no recibio el acuse de los ajustes ${version}: ${(e as Error).message}`);
      return false;
    }
  }

  private async guardarCopia(empresaId: number, copia: CopiaAjustes): Promise<void> {
    const valor = copia as unknown as Prisma.InputJsonObject;
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_AJUSTES } },
      create: { empresaId, clave: CLAVE_COPIA_AJUSTES, valor },
      update: { valor },
    });
  }

  private async ultimoEstado(empresaId: number): Promise<EstadoAjustes | null> {
    const fila = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_AJUSTES } } });
    return (fila?.valor as unknown as EstadoAjustes | undefined) ?? null;
  }

  /** Lo que muestra la pantalla de la integracion: que version rige, desde cuando y como fue la ultima consulta. */
  async resumen(empresaId: number) {
    const [activo, copia, estado] = await Promise.all([ajustesDesdeErp(this.prisma, empresaId), leerCopiaAjustes(this.prisma, empresaId), this.ultimoEstado(empresaId)]);
    return {
      activo,
      version: copia?.ajustes.version ?? null,
      recibido: copia?.recibido ?? null,
      generado: copia?.ajustes.generado ?? null,
      cuenta: copia ? cuentaDe(copia.ajustes) : null,
      ultimaConsulta: estado,
    };
  }
}

function cuentaDe(a: AjustesErp) {
  return {
    horarios: a.horarios.length,
    personas: a.personas.filter((p) => p.activo).length,
    conHorario: a.personas.filter((p) => p.activo && p.tramos.length > 0).length,
    deConfianza: a.personas.filter((p) => p.activo && p.exento.some((t) => t.hasta === null)).length,
    bancosDeHoras: a.personas.reduce((n, p) => n + p.banco.filter((b) => !b.anulado).length, 0),
    feriados: a.feriados.length,
    /** null = este ERP no manda documentos (ADR-117): la biblioteca sigue en la app. */
    documentos: Array.isArray(a.documentos) ? a.documentos.filter((d) => !d.archivado).length : null,
    /** Los juegos de reglas de solicitudes que ya vienen del ERP. */
    reglasSolicitudes: {
      vacaciones: (a.reglasSolicitudes?.vacaciones.length ?? 0) > 0,
      finanzas: (a.reglasSolicitudes?.finanzas.length ?? 0) > 0,
      horasExtra: (a.reglasSolicitudes?.horasExtra.length ?? 0) > 0,
    },
    /** El ERP define que puede hacer cada rol en la app (ADR-119); false = rigen los permisos de la app. */
    permisosApp: a.permisosApp != null,
  };
}

function resumenCorto(a: AjustesErp): string {
  const c = cuentaDe(a);
  const reglas = Object.values(c.reglasSolicitudes).filter(Boolean).length;
  return `${c.horarios} horarios, ${c.conHorario} personas con horario, ${c.feriados} feriados${reglas ? `, ${reglas} juegos de reglas de solicitudes` : ''}${c.documentos !== null ? `, ${c.documentos} documentos` : ''}${c.permisosApp ? ', permisos de la app' : ''}`;
}
