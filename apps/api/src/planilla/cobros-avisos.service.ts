import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { horaParaErp, mesTexto } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from '../integraciones/ajuste-erp';
import { ErpAdelantosService } from '../integraciones/erp-adelantos.service';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';
import { AvisosPlataService, bs } from '../integraciones/avisos-plata.service';
import { DescuentosService, type AvisoCobro } from './descuentos.service';

/** Desde esta hora (de la empresa) corre el control de cobros de cada dia: para que RRHH lo vea a la mañana. */
const HORA = 8;
const CADA_MS = 30 * 60_000;
/** Donde queda cuando corrio por ultima vez. */
const CLAVE = 'cobros.avisos';
/** En los ultimos dias del mes se avisa aunque la planilla todavia no se haya armado. */
const DIAS_FINAL_DE_MES = 5;

/** Los datos del mes, como los arma Descuentos del mes. */
type DatosMes = Awaited<ReturnType<DescuentosService['calcular']>>;

/** Una persona del mes con algo para revisar en su boleta. */
interface Revisar {
  empleadoId: number;
  nombre: string;
  /** Que: 'atrasos', 'inasistencias', 'adelanto:12'... */
  que: string;
}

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
 * - Tambien (ADR-068): los descuentos que no llegaron al ERP, las sanciones
 *   (atrasos e inasistencias) que una boleta confirmada no tiene, y las boletas
 *   con otros dias sin goce que la app. Cada situacion se avisa una vez.
 */
@Injectable()
export class CobrosAvisosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Cobros');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly descuentos: DescuentosService,
    private readonly adelantosErp: ErpAdelantosService,
    private readonly erp: ErpnextCliente,
    private readonly avisos: AvisosPlataService,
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
      avisados += await this.revisarSanciones(empresaId, datos);
    }
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE } },
      create: { empresaId, clave: CLAVE, valor: { dia: hoy, avisos: todos.length, avisados } },
      update: { valor: { dia: hoy, avisos: todos.length, avisados } },
    });
    if (todos.length) this.log.log(`Control de cobros: ${todos.length} por revisar, ${avisados} avisos a RR.HH.`);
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

  /**
   * Las sanciones y los envios del mes (ADR-068):
   * - lo que no llego al ERP (o no se pudo cambiar) de quien todavia tiene la boleta abierta;
   * - las sanciones que RRHH decidio y una boleta confirmada no tiene (no se mandaron, o no entraron);
   * - las boletas con otros dias u horas sin goce que la app.
   * Cada situacion (el mes y quienes) se avisa una vez.
   */
  private async revisarSanciones(empresaId: number, datos: DatosMes): Promise<number> {
    const conError: Revisar[] = [];
    const fuera: Revisar[] = [];
    const porRevisar: Array<Revisar & { documento: string }> = [];
    const dias: Revisar[] = [];
    for (const p of datos.personas) {
      if (!p.erpEmpleado) continue;
      const quien = { empleadoId: p.empleadoId, nombre: p.nombre };
      const confirmada = !!p.boleta?.confirmada;
      for (const c of ['atrasos', 'inasistencias'] as const) {
        const e = p[c].envio;
        const vigente = e?.estado === 'enviado' && e.documento ? e.documento : null;
        // Lo que el ERP recibio para acordar (ADR-112) lo cobra segun el acuerdo: puede quedar en cero a
        // proposito. Lo que no entro porque la boleta ya estaba confirmada ('fuera') si se avisa.
        if (confirmada && e?.propuesta && (e.estado === 'enviado' || e.estado === 'anulado')) continue;
        if (!confirmada) {
          if (e?.estado === 'error' || (vigente && e?.error)) conError.push({ ...quien, que: c });
        } else if (p[c].final > 0) {
          // Lo vigente se busca en la boleta; lo que no se mando ya quedo fuera.
          if (vigente) porRevisar.push({ ...quien, que: c, documento: vigente });
          else fuera.push({ ...quien, que: c });
        }
      }
      // Los anticipos con error de quien tiene la boleta confirmada ya los avisa "fuera de la boleta".
      if (!confirmada) for (const a of p.adelantos) if (a.envio?.estado === 'error') conError.push({ ...quien, que: `adelanto:${a.id}` });
      const deBoleta = p.boleta?.diasSinGoce;
      if (deBoleta !== null && deBoleta !== undefined && Math.abs(deBoleta - p.diasSinGoce) > 0.001) dias.push({ ...quien, que: `${p.diasSinGoce}/${deBoleta}` });
      // Las horas sin goce (ADR-096): la boleta ya las trae cruzadas, igual que la app.
      const horasDeBoleta = p.boleta?.horasSinGoce;
      if (horasDeBoleta !== null && horasDeBoleta !== undefined && Math.abs(horasDeBoleta - p.horasSinGoce) > 0.005) {
        dias.push({ ...quien, que: `h${p.horasSinGoce}/${horasDeBoleta}` });
      }
    }
    if (porRevisar.length) {
      try {
        const enBoleta = await this.erp.adicionalesEnBoleta(porRevisar.map((x) => x.documento));
        for (const x of porRevisar) if (!enBoleta.has(x.documento)) fuera.push(x);
      } catch (e) {
        this.log.warn(`No se pudo revisar las sanciones en las boletas de ${datos.mes}: ${(e as Error).message}`);
      }
    }
    let avisados = 0;
    avisados += await this.avisarGrupo(empresaId, 'descuentos_con_error', datos.mes, conError);
    avisados += await this.avisarGrupo(empresaId, 'sanciones_fuera', datos.mes, fuera);
    avisados += await this.avisarGrupo(empresaId, 'boleta_dias_distintos', datos.mes, dias);
    return avisados;
  }

  /** Un aviso por mes y por grupo de personas: si cambia quien esta, se vuelve a avisar. */
  private async avisarGrupo(empresaId: number, plantilla: string, mes: string, lista: Revisar[]): Promise<number> {
    if (!lista.length) return 0;
    const firma = lista
      .map((x) => `${x.empleadoId}:${x.que}`)
      .sort()
      .join(',');
    const nombres = [...new Set(lista.map((x) => x.nombre))];
    const payload = { mes, mesTexto: mesTexto(mes), cantidad: nombres.length, nombres: nombres.slice(0, 3), firma };
    return this.avisar(empresaId, plantilla, payload, (x) => (x as { mes?: string }).mes === mes && (x as { firma?: string }).firma === firma);
  }

  /** A quien maneja los descuentos (RRHH), sin repetir lo que ya tiene. */
  private async avisar(empresaId: number, plantilla: string, payload: Record<string, unknown>, mismo: (p: unknown) => boolean): Promise<number> {
    return this.avisos.avisar(empresaId, await this.avisos.conPermiso(empresaId, 'descuentos.gestionar'), plantilla, payload, mismo);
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
