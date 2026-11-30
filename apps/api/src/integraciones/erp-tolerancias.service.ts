import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { leerToleranciasDiaErp, type ToleranciasDiaErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ErpnextCliente } from './erpnext.cliente';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import {
  CLAVE_COPIA_TOLERANCIAS,
  CLAVE_ESTADO_TOLERANCIAS,
  leerCopiaToleranciasDia,
  leerEstadoToleranciasDia,
  type EstadoToleranciasDia,
} from './tolerancias-copia';

const CADA_MS = 5 * 60_000;

/**
 * Los dias con tolerancia que pone RR.HH. en el ERP (ADR-134). Con la integracion prendida,
 * cada 5 minutos la app pide la lista; si cambio, reemplaza su copia entera: la que deja de
 * venir (anulada) deja de valer. Rigen junto con las que se ponen en la app (/tolerancias).
 */
@Injectable()
export class ErpToleranciasService implements OnModuleInit, OnModuleDestroy {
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
    this.primera = setTimeout(() => void this.tick(), 55_000);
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
      this.log.error(`Las tolerancias del ERP no se pudieron consultar: ${(e as Error).message}`);
    } finally {
      this.enCurso = false;
    }
  }

  /** Consulta el ERP y guarda la lista nueva si cambio. Nunca lanza: lo que pasa queda en el estado. */
  async traer(empresaId: number): Promise<EstadoToleranciasDia> {
    const copia = await leerCopiaToleranciasDia(this.prisma, empresaId);
    const previo = await leerEstadoToleranciasDia(this.prisma, empresaId);
    const consultado = new Date().toISOString();
    const version = copia?.tolerancias.version ?? null;
    let estado: EstadoToleranciasDia;
    try {
      const r = await this.erp.toleranciasDia(version);
      if (r === null) {
        estado = { consultado, ok: false, version, error: 'Este ERP todavía no publica las tolerancias de un día' };
      } else {
        const leido = leerToleranciasDiaErp(r);
        if (!leido.ok) {
          estado = { consultado, ok: false, version, error: `El ERP mandó algo que no se pudo leer: ${leido.error}` };
        } else if (leido.sinCambios) {
          estado = { consultado, ok: true, version, error: null };
        } else {
          await this.guardar(empresaId, leido.tolerancias, consultado, copia?.tolerancias ?? null);
          estado = { consultado, ok: true, version: leido.tolerancias.version, error: null };
        }
      }
    } catch (e) {
      estado = { consultado, ok: false, version, error: (e as Error).message };
    }
    // El ERP sin el metodo no es un error que haya que repetir en el registro cada 5 minutos.
    if (!estado.ok && previo?.error !== estado.error) this.log.warn(`Tolerancias del ERP: ${estado.error}`);
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_TOLERANCIAS } },
      create: { empresaId, clave: CLAVE_ESTADO_TOLERANCIAS, valor: { ...estado } },
      update: { valor: { ...estado } },
    });
    return estado;
  }

  private async guardar(empresaId: number, nuevas: ToleranciasDiaErp, recibido: string, antes: ToleranciasDiaErp | null): Promise<void> {
    const valor = JSON.parse(JSON.stringify({ tolerancias: nuevas, recibido }));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_TOLERANCIAS } },
      create: { empresaId, clave: CLAVE_COPIA_TOLERANCIAS, valor },
      update: { valor },
    });
    const ids = (l: ToleranciasDiaErp['tolerancias']) => new Set(l.map((t) => t.id));
    const quitadas = antes ? [...ids(antes.tolerancias)].filter((id) => !ids(nuevas.tolerancias).has(id)) : [];
    await this.prisma.client.auditoria.create({
      data: {
        empresaId,
        usuarioId: null,
        accion: 'integracion.tolerancias_erp',
        entidad: 'ajuste',
        entidadId: nuevas.version,
        antes: antes ? { version: antes.version, tolerancias: antes.tolerancias.length } : undefined,
        despues: {
          version: nuevas.version,
          tolerancias: nuevas.tolerancias.map((t) => `${t.id} ${t.desde}${t.hasta !== t.desde ? `…${t.hasta}` : ''} ${t.minutos ?? 'todo el día'}`),
          quitadas,
        },
      },
    });
    this.log.log(`Tolerancias del ERP: version ${nuevas.version}, ${nuevas.tolerancias.length}`);
  }
}
