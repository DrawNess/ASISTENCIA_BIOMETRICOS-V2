import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { leerCorreccionesErp, type CorreccionesErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { HorasExtraService } from '../horas-extra/horas-extra.service';
import { ErpnextCliente } from './erpnext.cliente';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import {
  CLAVE_COPIA_CORRECCIONES,
  CLAVE_ESTADO_CORRECCIONES,
  leerCopiaCorrecciones,
  leerEstadoCorrecciones,
  type EstadoCorrecciones,
} from './correcciones-copia';

const CADA_MS = 5 * 60_000;

/**
 * Las correcciones de marca que hace RR.HH. en el ERP (ADR-136). Con la integracion prendida,
 * cada 5 minutos la app pide la lista; si cambio, reemplaza su copia entera. El calculo de
 * los dias (ReportesService) las aplica por lugar (gana la mas reciente entre el ERP y el
 * acomodo de la app) y las horas extra corregidas pasan a `hora_extra` con origen 'erp'.
 */
@Injectable()
export class ErpCorreccionesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly horasExtra: HorasExtraService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 60_000);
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
        if ((await leerAjusteErp(this.prisma, empresaId)).activa) await this.traer(empresaId);
      }
    } catch (e) {
      this.log.error(`Las correcciones del ERP no se pudieron consultar: ${(e as Error).message}`);
    } finally {
      this.enCurso = false;
    }
  }

  /** Consulta el ERP y guarda la lista nueva si cambio. Nunca lanza: lo que pasa queda en el estado. */
  async traer(empresaId: number): Promise<EstadoCorrecciones> {
    const copia = await leerCopiaCorrecciones(this.prisma, empresaId);
    const previo = await leerEstadoCorrecciones(this.prisma, empresaId);
    const consultado = new Date().toISOString();
    const version = copia?.correcciones.version ?? null;
    let estado: EstadoCorrecciones;
    try {
      const r = await this.erp.correccionesAsistencia(version);
      if (r === null) {
        estado = { consultado, ok: false, version, error: 'Este ERP todavía no publica sus correcciones de marca' };
      } else {
        const leido = leerCorreccionesErp(r);
        if (!leido.ok) {
          estado = { consultado, ok: false, version, error: `El ERP mandó algo que no se pudo leer: ${leido.error}` };
        } else if (leido.sinCambios) {
          estado = { consultado, ok: true, version, error: null };
        } else {
          await this.guardar(empresaId, leido.correcciones, consultado, copia?.correcciones ?? null);
          estado = { consultado, ok: true, version: leido.correcciones.version, error: null };
        }
      }
    } catch (e) {
      estado = { consultado, ok: false, version, error: (e as Error).message };
    }
    if (!estado.ok && previo?.error !== estado.error) this.log.warn(`Correcciones del ERP: ${estado.error}`);
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_CORRECCIONES } },
      create: { empresaId, clave: CLAVE_ESTADO_CORRECCIONES, valor: { ...estado } },
      update: { valor: { ...estado } },
    });
    return estado;
  }

  private async guardar(empresaId: number, nuevas: CorreccionesErp, recibido: string, antes: CorreccionesErp | null): Promise<void> {
    const valor = JSON.parse(JSON.stringify({ correcciones: nuevas, recibido }));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_CORRECCIONES } },
      create: { empresaId, clave: CLAVE_COPIA_CORRECCIONES, valor },
      update: { valor },
    });
    const extras = await this.horasExtra.sincronizarExtrasErp(empresaId, nuevas.correcciones);
    const ids = (l: CorreccionesErp['correcciones']) => new Set(l.map((c) => c.id));
    const quitadas = antes ? [...ids(antes.correcciones)].filter((id) => !ids(nuevas.correcciones).has(id)) : [];
    await this.prisma.client.auditoria.create({
      data: {
        empresaId,
        usuarioId: null,
        accion: 'integracion.correcciones_erp',
        entidad: 'ajuste',
        entidadId: nuevas.version,
        antes: antes ? { version: antes.version, correcciones: antes.correcciones.length } : undefined,
        despues: {
          version: nuevas.version,
          correcciones: nuevas.correcciones.map((c) => `${c.empleado ?? `app-${c.empleadoApp}`} ${c.fecha} ${c.lugar} ${c.hora ?? c.horas}`),
          quitadas,
          horasExtra: extras,
        },
      },
    });
    this.log.log(`Correcciones del ERP: version ${nuevas.version}, ${nuevas.correcciones.length}, ${extras} hora(s) extra`);
  }
}
