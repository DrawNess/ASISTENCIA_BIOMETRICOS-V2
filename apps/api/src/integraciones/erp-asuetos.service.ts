import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import { asuetosNuevosPorPersona, leerAsuetosErp, type AsuetoErp, type AsuetosErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ErpnextCliente } from './erpnext.cliente';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { CLAVE_COPIA_ASUETOS, CLAVE_ESTADO_ASUETOS, leerCopiaAsuetos, leerEstadoAsuetos, type EstadoAsuetos } from './asuetos-copia';

/** Cada cuanto se le pregunta al ERP. Con la version conocida la respuesta es de una linea. */
const CADA_MS = 5 * 60_000;
export const PLANTILLA_ASUETO = 'asueto';

function hoyEn(zona: string): string {
  const d = new TZDate(Date.now(), zona);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Los asuetos del Calendario del ERP (2026-11-18). Con la integracion prendida, cada
 * 5 minutos (y con "Traer ahora") la app pide la lista; si cambio, reemplaza su copia
 * entera: el asueto que deja de venir deja de valer. No depende de «Tomar los ajustes
 * del ERP». Con la copia, el dia de asueto no es falta ni atraso, no gasta vacacion y
 * la persona lo ve en su Inicio; a quien recibe uno nuevo (que no paso) le llega un aviso.
 */
@Injectable()
export class ErpAsuetosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 50_000);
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
        if (a.activa) await this.traer(empresaId);
      }
    } catch (e) {
      this.log.error(`Los asuetos no se pudieron consultar: ${(e as Error).message}`);
    } finally {
      this.enCurso = false;
    }
  }

  /** Para la pantalla: los asuetos que rigen y como fue la ultima consulta. */
  async resumen(empresaId: number) {
    const [copia, estado] = await Promise.all([leerCopiaAsuetos(this.prisma, empresaId), leerEstadoAsuetos(this.prisma, empresaId)]);
    const vinculos = copia
      ? await this.prisma.client.erpVinculo.findMany({
          where: { empresaId, erpEmpleado: { in: [...new Set(copia.asuetos.asuetos.flatMap((a) => a.empleados))] } },
          select: { erpEmpleado: true },
        })
      : [];
    const conFicha = new Set(vinculos.map((v) => v.erpEmpleado));
    return {
      estado,
      version: copia?.asuetos.version ?? null,
      recibido: copia?.recibido ?? null,
      reglas: copia?.asuetos.reglas ?? null,
      asuetos: (copia?.asuetos.asuetos ?? [])
        .map((a) => ({
          id: a.id,
          nombre: a.nombre,
          detalle: a.detalle,
          oficial: a.oficial,
          desde: a.desde,
          hasta: a.hasta,
          diaCompleto: a.diaCompleto,
          horaDesde: a.horaDesde,
          horaHasta: a.horaHasta,
          audiencia: a.audiencia,
          unidades: a.unidades,
          personas: a.empleados.length,
          conFicha: a.empleados.filter((e) => conFicha.has(e)).length,
        }))
        .sort((x, y) => y.desde.localeCompare(x.desde)),
    };
  }

  /** Consulta el ERP y guarda la lista nueva si cambio. Nunca lanza: lo que pasa queda en el estado. */
  async traer(empresaId: number): Promise<EstadoAsuetos> {
    const copia = await leerCopiaAsuetos(this.prisma, empresaId);
    const previo = await leerEstadoAsuetos(this.prisma, empresaId);
    const consultado = new Date().toISOString();
    const version = copia?.asuetos.version ?? null;
    let estado: EstadoAsuetos;
    try {
      const r = await this.erp.asuetos(version);
      if (r === null) {
        estado = { consultado, ok: false, version, error: 'Este ERP todavía no publica los asuetos' };
      } else {
        const leido = leerAsuetosErp(r);
        if (!leido.ok) {
          this.log.warn(`Los asuetos del ERP no se tomaron: ${leido.error}`);
          estado = { consultado, ok: false, version, error: `El ERP mandó algo que no se pudo leer: ${leido.error}` };
        } else if (leido.sinCambios) {
          estado = { consultado, ok: true, version, error: null };
        } else {
          await this.guardar(empresaId, leido.asuetos, consultado, copia?.asuetos ?? null);
          estado = { consultado, ok: true, version: leido.asuetos.version, error: null };
        }
      }
    } catch (e) {
      estado = { consultado, ok: false, version, error: (e as Error).message };
      if (previo?.error !== estado.error) this.log.warn(`Asuetos del ERP: ${estado.error}`);
    }
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_ASUETOS } },
      create: { empresaId, clave: CLAVE_ESTADO_ASUETOS, valor: { ...estado } },
      update: { valor: { ...estado } },
    });
    return estado;
  }

  private async guardar(empresaId: number, nuevos: AsuetosErp, recibido: string, antes: AsuetosErp | null): Promise<void> {
    const valor = JSON.parse(JSON.stringify({ asuetos: nuevos, recibido }));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_ASUETOS } },
      create: { empresaId, clave: CLAVE_COPIA_ASUETOS, valor },
      update: { valor },
    });
    const ids = (l: AsuetoErp[]) => new Set(l.map((a) => a.id));
    const quitados = antes ? [...ids(antes.asuetos)].filter((id) => !ids(nuevos.asuetos).has(id)) : [];
    await this.prisma.client.auditoria.create({
      data: {
        empresaId,
        usuarioId: null,
        accion: 'integracion.asuetos_erp',
        entidad: 'ajuste',
        entidadId: nuevos.version,
        antes: antes ? { version: antes.version, asuetos: antes.asuetos.length } : undefined,
        despues: { version: nuevos.version, asuetos: nuevos.asuetos.map((a) => `${a.id} ${a.desde}${a.hasta !== a.desde ? `…${a.hasta}` : ''} (${a.empleados.length})`), quitados },
      },
    });
    const avisados = await this.avisar(empresaId, antes?.asuetos ?? [], nuevos.asuetos);
    this.log.log(`Asuetos del ERP: version ${nuevos.version}, ${nuevos.asuetos.length} asueto(s), ${avisados} aviso(s)`);
  }

  /** Un aviso a cada persona por cada asueto nuevo o cambiado que todavia no paso. */
  private async avisar(empresaId: number, antes: AsuetoErp[], ahora: AsuetoErp[]): Promise<number> {
    const db = this.prisma.client;
    const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    const hoy = hoyEn(empresa?.timezone ?? 'America/La_Paz');
    const porPersona = asuetosNuevosPorPersona(antes, ahora);
    const codigos = [...porPersona.keys()];
    if (!codigos.length) return 0;
    const vinculos = await db.erpVinculo.findMany({
      where: { empresaId, erpEmpleado: { in: codigos } },
      select: { erpEmpleado: true, empleado: { select: { usuario: { select: { id: true, activo: true } } } } },
    });
    const filas = [];
    for (const v of vinculos) {
      const u = v.empleado.usuario;
      if (!u?.activo || !v.erpEmpleado) continue;
      for (const a of porPersona.get(v.erpEmpleado) ?? []) {
        if (a.hasta < hoy) continue;
        filas.push({
          empresaId,
          canal: 'inapp' as const,
          usuarioId: u.id,
          destinatario: String(u.id),
          plantilla: PLANTILLA_ASUETO,
          estado: 'enviado' as const,
          enviadoEn: new Date(),
          payload: {
            asuetoId: a.id,
            nombre: a.nombre,
            detalle: a.detalle,
            desde: a.desde,
            hasta: a.hasta,
            diaCompleto: a.diaCompleto,
            horaDesde: a.horaDesde,
            horaHasta: a.horaHasta,
          },
        });
      }
    }
    if (filas.length) await db.notificacionOutbox.createMany({ data: filas });
    return filas.length;
  }
}
