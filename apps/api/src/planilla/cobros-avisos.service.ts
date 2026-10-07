import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { horaParaErp, mesTexto } from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from '../integraciones/ajuste-erp';
import { ErpAdelantosService } from '../integraciones/erp-adelantos.service';
import { DescuentosService, type AvisoCobro } from './descuentos.service';

/** Desde esta hora (de la empresa) corre el control de cobros de cada dia: para que RRHH lo vea a la mañana. */
const HORA = 8;
const CADA_MS = 30 * 60_000;
/** Donde queda cuando corrio por ultima vez. */
const CLAVE = 'cobros.avisos';
/** En los ultimos dias del mes se avisa aunque la planilla todavia no se haya armado. */
const DIAS_FINAL_DE_MES = 5;

const bs = (n: number) => `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Control de cobros de cada dia (ADR-064): que ningun anticipo o prestamo
 * pagado se quede sin descontar.
 * - Lee el ERP: los pagos y las devoluciones quedan al dia en el estado de cuenta.
 * - Mira el mes anterior y el actual. Avisa a RRHH (quien maneja los
 *   descuentos) en la campana de lo pagado sin mandar a la planilla, cuando
 *   ya se armaron los borradores o se acerca el fin de mes, y de las boletas
 *   que se confirmaron sin la cuota.
 * - Un aviso de "sin mandar" va una vez por dia; uno de "fuera de la boleta",
 *   una sola vez.
 */
@Injectable()
export class CobrosAvisosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Cobros');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
    private readonly descuentos: DescuentosService,
    private readonly adelantosErp: ErpAdelantosService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.deCadaDia(), 6 * 60_000);
    this.temporizador = setInterval(() => void this.deCadaDia(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  private async deCadaDia(): Promise<void> {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      const ajustes = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of ajustes) {
        try {
          if (!(await leerAjusteErp(this.prisma, empresaId)).activa) continue;
          const ahora = await this.ahora(empresaId);
          if (Number(ahora.slice(11, 13)) < HORA) continue;
          const ultimo = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE } } });
          if ((ultimo?.valor as { dia?: string } | null)?.dia === ahora.slice(0, 10)) continue;
          await this.revisar(empresaId);
        } catch (e) {
          this.log.warn(`Control de cobros: ${(e as Error).message}`);
        }
      }
    } finally {
      this.enCurso = false;
    }
  }

  /** Corre el control ahora: el mes anterior y el actual. Devuelve lo que encontro. */
  async revisar(empresaId: number): Promise<{ dia: string; avisos: AvisoCobro[]; avisados: number }> {
    const ahora = await this.ahora(empresaId);
    const hoy = ahora.slice(0, 10);
    await this.adelantosErp.refrescar(empresaId);
    const actual = hoy.slice(0, 7);
    const meses = [mesAnterior(actual), actual];
    const todos: AvisoCobro[] = [];
    let avisados = 0;
    for (const mes of meses) {
      // El mes en curso se cuenta hasta ayer: el dia 1 todavia no empezo.
      if (mes === actual && hoy.endsWith('-01')) continue;
      const datos = await this.descuentos.calcular(empresaId, mes, false);
      const avisos = await this.descuentos.avisos(empresaId, datos);
      await this.descuentos.registrarFuera(empresaId, avisos);
      todos.push(...avisos);
      // "Sin mandar": cuando ya se armaron los borradores, al final del mes, o si el mes ya paso.
      const sinMandar = avisos.filter((a) => a.tipo === 'sin_mandar');
      const ultimoDia = Number(datos.ultimo.slice(8, 10));
      const urge = mes < actual || Number(hoy.slice(8, 10)) > ultimoDia - DIAS_FINAL_DE_MES || datos.personas.some((p) => p.boleta && !p.boleta.confirmada);
      if (sinMandar.length && urge) avisados += await this.avisarSinMandar(empresaId, mes, sinMandar, hoy);
      for (const a of avisos.filter((x) => x.tipo === 'fuera')) avisados += await this.avisarFuera(empresaId, a);
    }
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE } },
      create: { empresaId, clave: CLAVE, valor: { dia: hoy, avisos: todos.length, avisados } },
      update: { valor: { dia: hoy, avisos: todos.length, avisados } },
    });
    if (todos.length) this.log.log(`Control de cobros: ${todos.length} por revisar, ${avisados} avisos a RRHH`);
    return { dia: hoy, avisos: todos, avisados };
  }

  /** Un aviso por dia y por mes a quien maneja los descuentos. */
  private async avisarSinMandar(empresaId: number, mes: string, avisos: AvisoCobro[], hoy: string): Promise<number> {
    const total = Math.round(avisos.reduce((s, a) => s + a.monto, 0) * 100) / 100;
    const payload = {
      mes,
      mesTexto: mesTexto(mes),
      cantidad: avisos.length,
      total: bs(total),
      nombres: avisos.slice(0, 3).map((a) => a.nombre),
      dia: hoy,
    };
    return this.avisar(empresaId, 'cobros_sin_mandar', payload, (x) => (x as { mes?: string; dia?: string }).mes === mes && (x as { dia?: string }).dia === hoy);
  }

  /** Una sola vez por cuota que quedo fuera de su boleta. */
  private async avisarFuera(empresaId: number, a: AvisoCobro): Promise<number> {
    const payload = {
      mes: a.mes,
      mesTexto: mesTexto(a.mes),
      adelantoId: a.adelantoId,
      de: a.nombre,
      monto: bs(a.monto),
      prestamo: a.cuotas > 1,
      boleta: a.boleta,
      documento: a.documento,
    };
    return this.avisar(empresaId, 'cobro_fuera', payload, (x) => {
      const y = x as { adelantoId?: number; mes?: string };
      return y.adelantoId === a.adelantoId && y.mes === a.mes;
    });
  }

  private async avisar(empresaId: number, plantilla: string, payload: Record<string, unknown>, mismo: (p: unknown) => boolean): Promise<number> {
    const usuarios = await this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, empresaId: true, rol: true, canEditMarks: true },
    });
    const ids: number[] = [];
    for (const u of usuarios) if ((await this.acceso.efectivos(u)).includes('descuentos.gestionar')) ids.push(u.id);
    if (!ids.length) return 0;
    const previos = await this.prisma.client.notificacionOutbox.findMany({
      where: { empresaId, plantilla, usuarioId: { in: ids } },
      select: { usuarioId: true, payload: true },
    });
    const nuevos = ids.filter((id) => !previos.some((p) => p.usuarioId === id && mismo(p.payload)));
    if (!nuevos.length) return 0;
    await this.prisma.client.notificacionOutbox.createMany({
      data: nuevos.map((id) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: id,
        destinatario: String(id),
        plantilla,
        payload: payload as Prisma.InputJsonObject,
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
    return nuevos.length;
  }

  private async ahora(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return horaParaErp(new Date(), e?.timezone ?? 'America/La_Paz');
  }
}

function mesAnterior(mes: string): string {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}
