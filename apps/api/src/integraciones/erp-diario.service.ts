import { createHash } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ALERTAS_MARCA_MOVIL,
  diaDiarioErp,
  fueraDelErp,
  horaParaErp,
  SITIO_CELULAR,
  type AlertaMarcaMovil,
  type DiaCalculadoDiario,
  type DiaDiarioErp,
  type MarcaDelDia,
} from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService, type DiaReporte } from '../reportes/reportes.service';
import { config } from '../config';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp } from './erpnext.cliente';

const CADA_MS = 10 * 60_000;
/** Dias por envio: el contrato acepta hasta 200. */
const TANDA = 200;
const ESPERAS_MIN = [1, 5, 15, 60];
const TZ_DEFAULT = 'America/La_Paz';
const SIN_METODO =
  'Este ERP todavía no recibe el control diario: le falta esa parte de gemmatex_inventory (rrhh.attendance_days)';

export interface PlanDiario {
  calculado: Date;
  desde: string;
  hasta: string;
  /** Dia de la ultima marca recibida en la empresa: el calculo llega hasta el dia anterior. */
  ultimaMarca: string | null;
  recortado: boolean;
  /** Dias (persona del ERP y fecha) que tienen que estar en el control diario. */
  dias: number;
  porMandar: number;
  porCambiar: number;
  porQuitar: number;
}

interface Deseado {
  erpEmpleado: string;
  fecha: string;
  dia: DiaDiarioErp;
  huella: string;
}

interface Fila {
  erpEmpleado: string;
  fecha: string;
  huella: string;
  estado: string;
}

const clave = (erpEmpleado: string, fecha: string) => `${erpEmpleado}|${fecha}`;

/**
 * El control diario al ERP (contrato E8, ADR-107). Cada 10 minutos corre el
 * motor (el mismo de los reportes) para las fichas vinculadas y activas,
 * desde el primer dia del mes anterior hasta ayer (o hasta el dia anterior a
 * la ultima marca recibida), y lo compara con `erp_dia`:
 * - dia nuevo o que cambio (otra marca, un permiso, una revision del celular)
 *   → se manda, en tandas de 200; reenviar lo mismo no cambia nada en el ERP;
 * - dia que ya no va (se deshizo el vinculo, la persona salio del ERP) → `removed`.
 * Van todos los dias, tambien descanso, feriado y permiso. Lo de antes del mes
 * anterior queda como se mando. Hoy no va: el dia no termino.
 */
@Injectable()
export class ErpDiarioService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;
  private fallos = 0;
  private readonly estado: {
    pausaHasta: Date | null;
    ultimoError: string | null;
    ultimaVuelta: Date | null;
    total: number;
    hechas: number;
    plan: PlanDiario | null;
  } = { pausaHasta: null, ultimoError: null, ultimaVuelta: null, total: 0, hechas: 0, plan: null };

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly reportes: ReportesService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 150_000);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<void> {
    if (this.enCurso || (this.estado.pausaHasta && this.estado.pausaHasta > new Date())) return;
    this.enCurso = true;
    try {
      const ajustes = await this.prisma.client.ajuste.findMany({
        where: { clave: CLAVE_AJUSTE_ERP },
        select: { empresaId: true },
      });
      for (const { empresaId } of ajustes) {
        const a = await leerAjusteErp(this.prisma, empresaId);
        if (!a.activa || !a.diario) continue;
        const compania = a.compania || config.erp.compania;
        if (!compania) continue;
        await this.sincronizar(empresaId, compania);
      }
      this.fallos = 0;
      this.estado.pausaHasta = null;
      this.estado.ultimoError = null;
    } catch (e) {
      this.fallos++;
      const espera = ESPERAS_MIN[Math.min(this.fallos, ESPERAS_MIN.length) - 1]!;
      this.estado.pausaHasta = new Date(Date.now() + espera * 60_000);
      this.estado.ultimoError = (e as Error).message.slice(0, 300);
      this.log.warn(`Control diario al ERP en pausa ${espera} min: ${(e as Error).message}`);
    } finally {
      this.estado.ultimaVuelta = new Date();
      this.estado.total = 0;
      this.estado.hechas = 0;
      this.enCurso = false;
    }
  }

  private async sincronizar(empresaId: number, compania: string): Promise<void> {
    const { plan, enviar, quitar } = await this.planificar(empresaId, compania);
    this.estado.plan = plan;
    if (!enviar.length && !quitar.length) return;
    this.estado.total = enviar.length + quitar.length;
    this.estado.hechas = 0;

    for (let i = 0; i < quitar.length; i += TANDA) {
      const tanda = quitar.slice(i, i + TANDA);
      await this.mandar([], tanda);
      await this.prisma.client.erpDia.deleteMany({
        where: { empresaId, OR: tanda.map((f) => this.donde(f)) },
      });
      this.estado.hechas += tanda.length;
    }
    for (let i = 0; i < enviar.length; i += TANDA) {
      const tanda = enviar.slice(i, i + TANDA);
      let errores: Map<string, string>;
      try {
        const r = await this.mandar(
          tanda.map((d) => d.dia),
          [],
        );
        errores = new Map(
          r.errors.map((x) => [clave(x.employee, x.attendance_date), limpiar(x.error)]),
        );
      } catch (e) {
        // El ERP rechazo el envio entero: la tanda queda con error hasta que cambie o se reintente.
        if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
        errores = new Map(tanda.map((d) => [clave(d.erpEmpleado, d.fecha), limpiar(e.message)]));
      }
      await this.prisma.client.$transaction([
        this.prisma.client.erpDia.deleteMany({
          where: { empresaId, OR: tanda.map((d) => this.donde(d)) },
        }),
        this.prisma.client.erpDia.createMany({
          data: tanda.map((d) => {
            const error = errores.get(clave(d.erpEmpleado, d.fecha));
            return {
              empresaId,
              erpEmpleado: d.erpEmpleado,
              fecha: new Date(`${d.fecha}T00:00:00Z`),
              huella: d.huella,
              estado: error ? 'error' : 'enviado',
              ultimoError: error ?? null,
            };
          }),
        }),
      ]);
      this.estado.hechas += tanda.length;
    }
    this.log.log(
      `Control diario al ERP: ${enviar.length} días mandados, ${quitar.length} quitados`,
    );
    this.estado.plan = (await this.planificar(empresaId, compania)).plan;
  }

  private async mandar(dias: DiaDiarioErp[], quitar: Fila[]) {
    const r = await this.erp.mandarDiario(
      dias,
      quitar.map((f) => ({ employee: f.erpEmpleado, attendance_date: f.fecha })),
    );
    if (!r) throw new Error(SIN_METODO);
    return r;
  }

  private donde(f: { erpEmpleado: string; fecha: string }) {
    return { erpEmpleado: f.erpEmpleado, fecha: new Date(`${f.fecha}T00:00:00Z`) };
  }

  /** Corre el motor y dice que dias van, cuales cambiaron y cuales ya no van. */
  async planificar(empresaId: number, compania: string) {
    const empresa = await this.prisma.client.empresa.findUnique({
      where: { id: empresaId },
      select: { timezone: true },
    });
    const zona = empresa?.timezone ?? TZ_DEFAULT;
    const hoy = horaParaErp(new Date(), zona).slice(0, 10);
    // Hasta ayer, y nunca despues del dia anterior a la ultima marca recibida (como la fase 3).
    const ultima = await this.prisma.client.marcacion.aggregate({
      where: { empresaId },
      _max: { punchLocal: true },
    });
    const ultimaMarca = ultima._max.punchLocal?.toISOString().slice(0, 10) ?? null;
    const hasta = [
      sumarDias(hoy, -1),
      ultimaMarca ? sumarDias(ultimaMarca, -1) : sumarDias(hoy, -1),
    ].sort()[0]!;
    const desde = primerDiaDelMesAnterior(hoy);

    const [vinculos, personasErp, filasDb] = await Promise.all([
      this.prisma.client.erpVinculo.findMany({
        where: { empresaId, erpEmpleado: { not: null } },
        select: {
          empleadoId: true,
          erpEmpleado: true,
          empleado: { select: { activo: true, sucursal: { select: { timezone: true } } } },
        },
      }),
      this.erp.empleados(compania),
      this.prisma.client.erpDia.findMany({
        where: {
          empresaId,
          fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) },
        },
        select: { erpEmpleado: true, fecha: true, huella: true, estado: true },
      }),
    ]);
    const vinculadas = new Set(vinculos.map((v) => v.erpEmpleado!));
    if (!personasErp.length && vinculadas.size) {
      throw new Error(
        `El ERP no devolvió ningún empleado de «${compania}» y hay ${vinculadas.size} personas emparejadas: no se quita nada hasta revisarlo`,
      );
    }
    const activas = vinculos.filter((v) => v.empleado.activo);
    const personaDe = new Map(activas.map((v) => [v.empleadoId, v.erpEmpleado!]));
    const zonaDe = new Map(
      activas.map((v) => [v.empleadoId, v.empleado.sucursal.timezone ?? zona]),
    );
    const calculadas = new Set(activas.map((v) => v.erpEmpleado!));
    const erpPor = new Map(personasErp.map((e) => [e.name, e]));

    // Cada ficha desde su primera marca: antes, el sistema no la registraba.
    const ids = [...personaDe.keys()];
    const primeras = ids.length
      ? await this.prisma.client.marcacion.groupBy({
          by: ['empleadoId'],
          where: { empresaId, empleadoId: { in: ids } },
          _min: { punchLocal: true },
        })
      : [];
    const desdeFicha = new Map(
      primeras.map((p) => [p.empleadoId!, p._min.punchLocal!.toISOString().slice(0, 10)]),
    );

    const deseados = new Map<string, Deseado>();
    const conMarcas = [...desdeFicha.keys()];
    if (conMarcas.length && desde <= hasta) {
      const [reporte, marcas] = await Promise.all([
        this.reportes.construir(empresaId, desde, hasta, { empleadoIds: conMarcas }),
        this.marcasDelPeriodo(empresaId, conMarcas, desde, hasta, zonaDe),
      ]);
      const grupos = new Map<
        string,
        { erpEmpleado: string; fecha: string; dias: DiaCalculadoDiario[] }
      >();
      for (const emp of reporte) {
        const erpEmpleado = personaDe.get(emp.empleadoId);
        const primera = desdeFicha.get(emp.empleadoId);
        if (!erpEmpleado || !primera) continue;
        for (const d of emp.dias) {
          if (d.fecha < primera || fueraDelErp(erpPor.get(erpEmpleado), d.fecha)) continue;
          const k = clave(erpEmpleado, d.fecha);
          const g = grupos.get(k) ?? { erpEmpleado, fecha: d.fecha, dias: [] };
          g.dias.push(calculado(d, marcas.delDia(emp.empleadoId, d)));
          grupos.set(k, g);
        }
      }
      for (const [k, g] of grupos) {
        const dia = diaDiarioErp(g.erpEmpleado, g.dias);
        deseados.set(k, {
          erpEmpleado: g.erpEmpleado,
          fecha: g.fecha,
          dia,
          huella: createHash('sha1').update(JSON.stringify(dia)).digest('hex'),
        });
      }
    }

    const filas: Fila[] = filasDb.map((f) => ({ ...f, fecha: f.fecha.toISOString().slice(0, 10) }));
    const filaPor = new Map(filas.map((f) => [clave(f.erpEmpleado, f.fecha), f]));
    const enviar: Deseado[] = [];
    const quitar: Fila[] = [];
    let porCambiar = 0;
    for (const f of filas) {
      const d = deseados.get(clave(f.erpEmpleado, f.fecha));
      // Una ficha dada de baja no se calcula: lo que se mando de ella queda.
      if (!d && (!vinculadas.has(f.erpEmpleado) || calculadas.has(f.erpEmpleado))) quitar.push(f);
      else if (d && d.huella !== f.huella) {
        enviar.push(d);
        porCambiar++;
      }
      // Misma huella con error: espera a que el dia cambie o a "Reintentar".
    }
    for (const [k, d] of deseados) if (!filaPor.has(k)) enviar.push(d);

    const plan: PlanDiario = {
      calculado: new Date(),
      desde,
      hasta,
      ultimaMarca,
      recortado: hasta < sumarDias(hoy, -1),
      dias: deseados.size,
      porMandar: enviar.length - porCambiar,
      porCambiar,
      porQuitar: quitar.length,
    };
    return { plan, enviar, quitar };
  }

  /**
   * Las marcas del periodo con sus datos, para buscarlas por la hora que dio el
   * motor, y las del celular que se rechazaron (esas no tienen marca: el motor
   * no las ve, pero el ERP las muestra tachadas).
   */
  private async marcasDelPeriodo(
    empresaId: number,
    ids: number[],
    desde: string,
    hasta: string,
    zonaDe: Map<number, string>,
  ) {
    const nombre = (u: { nombreCompleto: string | null; email: string } | null) =>
      u ? u.nombreCompleto?.trim() || u.email : null;
    const movilDe = (
      m: {
        estado: 'por_revisar' | 'aceptada' | 'rechazada';
        latitud: number;
        longitud: number;
        precisionM: number;
        alertas: string[];
        comentario: string | null;
        revisadoEn: Date | null;
        motivoRechazo: string | null;
        revisadoPor: { nombreCompleto: string | null; email: string } | null;
      },
      zona: string,
    ): NonNullable<MarcaDelDia['movil']> => ({
      estado: m.estado,
      latitud: m.latitud,
      longitud: m.longitud,
      precisionM: m.precisionM,
      alertas: m.alertas.map((c) => ALERTAS_MARCA_MOVIL[c as AlertaMarcaMovil] ?? c),
      comentario: m.comentario,
      revisadoPor: nombre(m.revisadoPor),
      revisadoEn: m.revisadoEn ? horaParaErp(m.revisadoEn, zona) : null,
      motivoRechazo: m.motivoRechazo,
    });
    const selMovil = {
      estado: true,
      latitud: true,
      longitud: true,
      precisionM: true,
      alertas: true,
      comentario: true,
      revisadoEn: true,
      motivoRechazo: true,
      revisadoPor: { select: { nombreCompleto: true, email: true } },
      celular: { select: { nombre: true } },
    } as const;
    // Un dia mas a cada lado: el turno que pasa la medianoche usa marcas del dia siguiente.
    const [marcas, rechazadas] = await Promise.all([
      this.prisma.client.marcacion.findMany({
        where: {
          empresaId,
          empleadoId: { in: ids },
          punchLocal: {
            gte: new Date(`${sumarDias(desde, -1)}T00:00:00Z`),
            lt: new Date(`${sumarDias(hasta, 2)}T00:00:00Z`),
          },
        },
        select: {
          empleadoId: true,
          punchLocal: true,
          origen: true,
          motivo: true,
          dispositivo: {
            select: { sn: true, alias: true, sucursal: { select: { nombre: true } } },
          },
          creadoPor: { select: { nombreCompleto: true, email: true } },
          movil: { select: selMovil },
        },
      }),
      this.prisma.client.marcaMovil.findMany({
        where: {
          empresaId,
          empleadoId: { in: ids },
          estado: 'rechazada',
          hora: {
            gte: new Date(`${sumarDias(desde, -1)}T00:00:00Z`),
            lt: new Date(`${sumarDias(hasta, 2)}T00:00:00Z`),
          },
        },
        select: { empleadoId: true, hora: true, ...selMovil },
      }),
    ]);
    const porHora = new Map<string, MarcaDelDia>();
    for (const m of marcas) {
      const local = m.punchLocal.toISOString();
      const zona = zonaDe.get(m.empleadoId!) ?? TZ_DEFAULT;
      porHora.set(`${m.empleadoId}|${local.slice(0, 10)}|${local.slice(11, 19)}`, {
        hora: local.slice(11, 19),
        sitio:
          m.movil || m.origen === 'movil'
            ? SITIO_CELULAR
            : (m.dispositivo?.sucursal.nombre ?? null),
        equipo: m.movil
          ? (m.movil.celular?.nombre ?? 'Celular')
          : m.origen === 'movil'
            ? 'Celular'
            : m.dispositivo
              ? m.dispositivo.alias || m.dispositivo.sn
              : null,
        origen: m.origen,
        motivo: m.motivo,
        creadoPor: nombre(m.creadoPor),
        movil: m.movil ? movilDe(m.movil, zona) : null,
      });
    }
    const rechazadasDe = new Map<string, MarcaDelDia[]>();
    for (const r of rechazadas) {
      const zona = zonaDe.get(r.empleadoId) ?? TZ_DEFAULT;
      const local = horaParaErp(r.hora, zona);
      const k = `${r.empleadoId}|${local.slice(0, 10)}`;
      const lista = rechazadasDe.get(k) ?? [];
      lista.push({
        hora: local.slice(11, 19),
        sitio: SITIO_CELULAR,
        equipo: r.celular?.nombre ?? 'Celular',
        origen: 'movil',
        motivo: null,
        creadoPor: null,
        movil: movilDe(r, zona),
      });
      rechazadasDe.set(k, lista);
    }
    return {
      /** Las marcas que uso el motor ese dia (asignadas y sueltas), con sus datos, y las rechazadas. */
      delDia: (empleadoId: number, d: DiaReporte): MarcaDelDia[] => {
        const horas = [
          ...d.asignaciones.map((a) => a.marca).filter((x): x is string => !!x),
          ...d.huerfanas,
        ];
        const lista = horas.map(
          (h) =>
            porHora.get(`${empleadoId}|${d.fecha}|${h}`) ??
            porHora.get(`${empleadoId}|${sumarDias(d.fecha, 1)}|${h}`) ?? {
              hora: h,
              sitio: null,
              equipo: null,
              origen: 'biometrico' as const,
              motivo: null,
              creadoPor: null,
              movil: null,
            },
        );
        return [...lista, ...(rechazadasDe.get(`${empleadoId}|${d.fecha}`) ?? [])];
      },
    };
  }

  /** Para la pantalla: lo que esta en el ERP, los errores por motivo, el ultimo calculo y el avance. */
  async resumen(empresaId: number, calcular = false) {
    if (calcular && !this.enCurso && erpConfigurado()) {
      const a = await leerAjusteErp(this.prisma, empresaId);
      const compania = a.compania || config.erp.compania;
      if (compania) this.estado.plan = (await this.planificar(empresaId, compania)).plan;
    }
    const [porEstado, motivos] = await Promise.all([
      this.prisma.client.erpDia.groupBy({
        by: ['estado'],
        where: { empresaId },
        _count: { _all: true },
      }),
      this.prisma.client.erpDia.groupBy({
        by: ['ultimoError'],
        where: { empresaId, estado: 'error' },
        _count: { _all: true },
        orderBy: { _count: { erpEmpleado: 'desc' } },
        take: 20,
      }),
    ]);
    const cuenta = (e: string) => porEstado.find((x) => x.estado === e)?._count._all ?? 0;
    return {
      enErp: cuenta('enviado'),
      errores: cuenta('error'),
      motivos: motivos.map((m) => ({ motivo: m.ultimoError, cantidad: m._count._all })),
      plan: this.estado.plan,
      trabajador: {
        enCurso: this.enCurso,
        pausaHasta: this.estado.pausaHasta,
        ultimoError: this.estado.ultimoError,
        ultimaVuelta: this.estado.ultimaVuelta,
        total: this.estado.total,
        hechas: this.estado.hechas,
      },
    };
  }

  /** Vuelve a intentar los dias rechazados: sin su fila, la proxima vuelta los manda de nuevo. */
  async reintentar(empresaId: number): Promise<number> {
    const r = await this.prisma.client.erpDia.deleteMany({ where: { empresaId, estado: 'error' } });
    this.estado.pausaHasta = null;
    void this.tick();
    return r.count;
  }
}

/** Lo que el control diario usa de un dia del reporte. */
function calculado(d: DiaReporte, marcas: MarcaDelDia[]): DiaCalculadoDiario {
  return {
    fecha: d.fecha,
    turnoNombre: d.turnoNombre,
    laborable: d.laborable,
    feriadoNombre: d.feriadoNombre,
    permiso: d.permiso,
    permisoTipo: d.permisoTipo,
    permisoParcial: d.permisoParcial
      ? {
          desde: d.permisoParcial.desde,
          hasta: d.permisoParcial.hasta,
          mitad: d.permisoParcial.mitad,
        }
      : null,
    asignaciones: d.asignaciones,
    huerfanas: d.huerfanas,
    retrasoMin: d.retrasoMin,
    saleTempranoMin: d.saleTempranoMin,
    saleTempranoAlmuerzoMin: d.saleTempranoAlmuerzoMin,
    regresoTardeAlmuerzoMin: d.regresoTardeAlmuerzoMin,
    horasTrabajadas: d.horasTrabajadas,
    horasEsperadas: d.horasEsperadas,
    horasFaltantes: d.horasFaltantes,
    extrasHoras: d.extrasHoras,
    revisar: d.revisar,
    marcas,
  };
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** '2026-11-07' → '2026-10-01'. */
function primerDiaDelMesAnterior(hoy: string): string {
  const [a, m] = hoy.split('-').map(Number) as [number, number];
  return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`;
}

function limpiar(mensaje: string): string {
  return mensaje
    .replace(/^Error:\s*/, '')
    .replace(/<[^>]+>/g, '')
    .slice(0, 500);
}
