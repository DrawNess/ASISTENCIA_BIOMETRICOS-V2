import { Injectable } from '@nestjs/common';
import {
  calcularDia,
  conToleranciaDia,
  toleranciaDelDia,
  eventosConPermiso,
  horaAMin,
  eventosDeBloques,
  minutosCubiertos,
  resumirPeriodo,
  tramosExtraDeHoras,
  MARCAS_EXTRA_DESDE,
  sonLasDosMitades,
  ventanaDeHoras,
  ventanaMedioDia,
  type AsuetoErp,
  type Bloque,
  type DiaCalculado,
  type IndiceAjustesErp,
  type MarcaDia,
  type PermisoDelDia,
  type ReglasDia,
  type ResumenPeriodo,
  type ToleranciaDia,
  type HorarioEspecial,
  horarioEspecialDelDia,
  type CorreccionErp,
  ROL_DE_LUGAR,
  type RolEvento,
  type TramoExtra,
  type VentanaPermiso,
  MOTOR_VERSION,
} from '@asistencia/domain';
import type { HorarioSemanal, HorarioSemanalDia, Prisma, Turno, TurnoBloque } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PERMISO_VALE } from '../permisos/permiso-vale';
import { ajustesVigentes, leerAjusteMotor } from '../integraciones/ajustes-copia';
import { asuetosVigentes, type AsuetosVigentes } from '../integraciones/asuetos-copia';
import { toleranciasDiaDelErp } from '../integraciones/tolerancias-copia';
import { correccionesVigentes } from '../integraciones/correcciones-copia';

type TurnoConBloques = Turno & { bloques: TurnoBloque[] };
type HorarioCompleto = HorarioSemanal & {
  dias: Array<HorarioSemanalDia & { turno: TurnoConBloques | null }>;
};

/** Marca mutable con flag de consumida (asignacion por ventana de jornada). */
interface MarcaMut {
  id: number;
  origen: OrigenMarca;
  punchLocal: Date;
  status: number | null;
  consumida: boolean;
  /** Lo que eligio RR.HH. que sea esta marca (ADR-132). */
  eleccion: { rol: RolEvento | 'extra'; porId: number; por: string | null; en: Date } | null;
  /** Si vino de la app del celular (ADR-066): su respaldo y si falta revisarla. */
  movil: { id: number; estado: EstadoCelularMarca } | null;
  /** La marca manual: su motivo, quien la puso y cuando (ADR-136, para `origenes`). */
  motivo: string | null;
  por: string | null;
  recibida: Date;
  /** La hora que puso RR.HH. en el ERP en ese lugar (ADR-136): una marca que no existe en el reloj. */
  erp?: CorreccionErp;
}

type EstadoCelularMarca = 'por_revisar' | 'aceptada' | 'rechazada';
type OrigenMarca = 'biometrico' | 'manual' | 'movil' | 'erp';

/** Una marca del dia con lo que es (ADR-132). */
export interface MarcaDelDia {
  marcacionId: number;
  /** HH:MM:SS */
  hora: string;
  /** 1: de la madrugada del dia siguiente (la salida de una feria pasada la medianoche). */
  diaOffset: number;
  origen: OrigenMarca;
  /** El evento del horario que ocupa; null: marca extra (fuera del horario o de mas). */
  rol: string | null;
  /** RR.HH. eligio que sea esa marca. */
  elegida: boolean;
}

export interface DiaReporte {
  fecha: string;
  turnoNombre: string | null;
  laborable: boolean;
  feriadoNombre: string | null;
  permiso: boolean;
  nMarcas: number;
  /** Tipo del permiso aprobado que cubre el dia, para etiquetarlo en la ficha. */
  permisoTipo: string | null;
  /** Para abrir la solicitud que lo respalda desde la ficha. */
  permisoId: number | null;
  /**
   * La otra mitad del dia (2026-11-20): la manana de una cosa y la tarde de
   * otra cubren el dia entero. `permisoTipo` es el de la manana y esto, el de la tarde.
   */
  permisoOtro?: { tipo: string; id: number } | null;
  /**
   * Un permiso de medio dia o por horas (ADR-096): el dia sigue laborable
   * (`permiso` en false) y esto es lo que cubre, para mostrarlo: de que hora a
   * que hora ('HH:MM'), la mitad si es medio dia y las horas del horario.
   * `cubreLaEntrada`: empieza con la jornada, asi que no haber llegado todavia no es faltar.
   */
  permisoParcial: {
    desde: string;
    hasta: string;
    mitad: 'manana' | 'tarde' | null;
    horas: number;
    cubreLaEntrada: boolean;
  } | null;
  asignaciones: Array<{ rol: string; esperado: string; marca: string | null }>;
  huerfanas: string[];
  /**
   * Las marcas del dia hechas desde el celular (ADR-066), por su hora
   * (HH:MM:SS, como `marca` y `huerfanas`): la ficha las pinta de celeste y
   * con borde las que falta revisar.
   */
  delCelular: Array<{ hora: string; id: number; estado: EstadoCelularMarca }>;
  /** Todas las marcas del dia en orden de hora, con lo que es cada una (ADR-132). */
  marcasDelDia: MarcaDelDia[];
  /** Las que no ocupan ningun evento del horario: lo de mas, en orden (ADR-132). */
  marcasExtra: Array<{ marcacionId: number; hora: string; origen: OrigenMarca }>;
  /** La salida que eligio RR.HH., o null si es la del motor (ADR-132). */
  salidaElegida: { marcacionId: number; hora: string; porId: number; por: string | null; en: string } | null;
  /**
   * Lo trabajado despues de la salida del horario, por tramos (ADR-132, desde
   * MARCAS_EXTRA_DESDE; antes, vacio). Sin horario (domingo, dia libre, feriado o
   * permiso del dia entero), todo lo trabajado. Lo deciden el jefe directo o RR.HH.
   */
  tramosExtra: TramoExtra[];
  horasTramosExtra: number;
  /** Quedo una entrada sin su salida: ese ultimo tramo no se cuenta. */
  tramoAbierto: boolean;
  retrasoMin: number;
  saleTempranoMin: number;
  saleTempranoAlmuerzoMin: number;
  regresoTardeAlmuerzoMin: number;
  horasTrabajadas: number;
  horasEsperadas: number;
  horasFaltantes: number;
  extrasHoras: number;
  /** Solo lo trabajado despues de la salida del horario (2026-10-20). */
  extrasSalidaHoras: number;
  revisar: boolean;
  /** La entrada salio de la regla de la primera marca: llego fuera de la ventana de entrada (ADR-115). */
  entradaTardia: boolean;
  /** Personal de confianza ese dia (ADR-116): sin atrasos, faltas ni descuentos. */
  exento: boolean;
  /**
   * Un asueto aprobado en el Calendario del ERP (ADR-123). De dia completo el dia no
   * es laborable (no es falta ni gasta vacacion); por horas se espera lo que queda del
   * horario. Si ese dia es feriado, manda el feriado y aca no viene.
   */
  asueto: AsuetoDelDia | null;
  /**
   * La tolerancia de ese dia que puso RR.HH. (ADR-134): un paro, una marcha. `minutos`
   * null = todo el dia sin atrasos. Faltar sigue siendo falta.
   */
  tolerancia: { id: number | string; origen: 'app' | 'erp'; motivo: string; minutos: number | null } | null;
  /** El horario especial de RR.HH. que rigio ese dia (ADR-138): una feria. */
  horarioEspecial: { id: number | string; origen: 'app' | 'erp'; motivo: string } | null;
  /**
   * De donde sale cada lugar del horario (ADR-136): el reloj, el celular, una marca manual,
   * lo que acomodo RR.HH. en la app o lo que corrigio en el ERP. `extra`: las horas extra
   * aprobadas del dia y de donde salieron. El ERP lo muestra en su Control diario.
   */
  origenes: Record<string, OrigenLugar | null>;
  /** La version de las correcciones del ERP que la app ya aplico: el ERP no las vuelve a poner encima. */
  ajustesErp: string | null;
  /** La persona pidio que le arreglen el dia y RR.HH. todavia no lo resolvio. */
  rectificacionPendiente: boolean;
}

export interface OrigenLugar {
  origen: 'reloj' | 'celular' | 'manual' | 'acomodada' | 'erp' | 'rrhh' | 'pedido' | 'fuera_horario';
  hora?: string | null;
  horas?: number;
  motivo: string | null;
  por: string | null;
  en: string | null;
  erpId?: string;
}

export interface AsuetoDelDia {
  id: string;
  nombre: string;
  detalle: string | null;
  diaCompleto: boolean;
  horaDesde: string | null;
  horaHasta: string | null;
}

export interface EmpleadoReporte {
  empleadoId: number;
  pin: string;
  nombre: string;
  sucursal: string;
  sucursalColor: string | null;
  area: string | null;
  areaColor: string | null;
  /** Foto de la ficha del empleado, si RRHH la cargo. */
  fotoUrl: string | null;
  /** El cargo de la ficha, para la linea "Area · Cargo · Sucursal" del Timesheet (ADR-087). */
  cargo: string | null;
  observaciones: string | null;
  dias: DiaReporte[];
  resumen: ResumenPeriodo;
}

export interface FiltrosReporte {
  sucursalId?: number;
  areaId?: number;
  empleadoId?: number;
  /** Varias fichas a la vez (la integracion con el ERP, ADR-050; el alcance de un jefe, ADR-086). Vacio = nadie. */
  empleadoIds?: number[];
  /** Tambien fichas dadas de baja (el kardex de alguien que ya no esta, ADR-054). */
  incluirInactivos?: boolean;
  dispositivoId?: number;
  /** Busqueda por nombre o PIN (como el buscador de V1). */
  q?: string;
  /** Deja solo a quienes acumularon minutos de retraso en el periodo. */
  soloRetrasos?: boolean;
}

@Injectable()
export class ReportesService {
  constructor(private readonly prisma: PrismaService) {}

  readonly motorVersion = MOTOR_VERSION;

  /**
   * Dias habiles de varias personas en varios rangos: los dias que cada una
   * debia trabajar segun su horario (cadena ADR-013), sin feriados. Es lo que
   * consume una vacacion. `lunes_viernes` ignora el horario y cuenta L-V.
   * Devuelve un numero por item, en el mismo orden.
   */
  async diasHabilesLote(
    empresaId: number,
    items: Array<{ empleadoId: number; desde: string; hasta: string }>,
    modo: 'horario' | 'lunes_viernes' = 'horario',
  ): Promise<number[]> {
    if (items.length === 0) return [];
    const min = items.reduce((m, r) => (r.desde < m ? r.desde : m), items[0]!.desde);
    const max = items.reduce((m, r) => (r.hasta > m ? r.hasta : m), items[0]!.hasta);
    const laborable = await this.calendario(empresaId, [...new Set(items.map((i) => i.empleadoId))], min, max, modo);
    return items.map((it) => {
      if (it.desde > it.hasta) return 0;
      return rangoFechas(it.desde, it.hasta).filter((f) => laborable(it.empleadoId, f)).length;
    });
  }

  /**
   * Los dias de un rango que una persona no trabaja: los libres de su horario
   * (el domingo, o el sabado si su turno no lo tiene) y los feriados. Es lo que
   * la web y la app pintan en gris al elegir fechas (ADR-085); lo que queda son
   * los dias habiles que cuenta una solicitud.
   */
  async noLaborables(
    empresaId: number,
    empleadoId: number,
    desde: string,
    hasta: string,
    modo: 'horario' | 'lunes_viernes' = 'horario',
  ): Promise<string[]> {
    if (desde > hasta) return [];
    const laborable = await this.calendario(empresaId, [empleadoId], desde, hasta, modo);
    return rangoFechas(desde, hasta).filter((f) => !laborable(empleadoId, f));
  }

  /**
   * Fecha de reincorporacion de varias vacaciones (ADR-060): el primer dia que
   * cada persona debia trabajar despues de `despuesDe`, segun su horario y sin
   * feriados. null si no hay ninguno en los 45 dias siguientes.
   */
  async reincorporacionLote(
    empresaId: number,
    items: Array<{ empleadoId: number; despuesDe: string }>,
    modo: 'horario' | 'lunes_viernes' = 'horario',
  ): Promise<Array<string | null>> {
    if (items.length === 0) return [];
    const VENTANA = 45;
    const desdes = items.map((i) => sumarDiasIso(i.despuesDe, 1));
    const min = desdes.reduce((m, d) => (d < m ? d : m), desdes[0]!);
    const max = sumarDiasIso(desdes.reduce((m, d) => (d > m ? d : m), desdes[0]!), VENTANA);
    const laborable = await this.calendario(empresaId, [...new Set(items.map((i) => i.empleadoId))], min, max, modo);
    return items.map((it, i) => rangoFechas(desdes[i]!, sumarDiasIso(desdes[i]!, VENTANA)).find((f) => laborable(it.empleadoId, f)) ?? null);
  }

  /**
   * El dia habil numero `n` de una persona despues de `despuesDe` (sin contarlo),
   * segun su horario y sin feriados: lo mas pronto que puede salir de vacacion
   * con `n` dias habiles de anticipacion (ADR-063). null si no hay en 60 dias.
   */
  async diaHabilNumero(
    empresaId: number,
    empleadoId: number,
    despuesDe: string,
    n: number,
    modo: 'horario' | 'lunes_viernes' = 'horario',
  ): Promise<string | null> {
    const desde = sumarDiasIso(despuesDe, 1);
    const hasta = sumarDiasIso(desde, 60);
    const laborable = await this.calendario(empresaId, [empleadoId], desde, hasta, modo);
    return rangoFechas(desde, hasta).filter((f) => laborable(empleadoId, f))[n - 1] ?? null;
  }

  /** Si una persona debia trabajar un dia: su horario (cadena ADR-013) y los feriados, entre `min` y `max`. */
  private async calendario(
    empresaId: number,
    ids: number[],
    min: string,
    max: string,
    modo: 'horario' | 'lunes_viernes',
  ): Promise<(empleadoId: number, fecha: string) => boolean> {
    const { porId, ctx, feriadoDe, asuetoDe } = await this.horarios(empresaId, ids, min, max);
    return (empleadoId, f) => {
      const emp = porId.get(empleadoId);
      // Un asueto de dia completo no es dia habil: no gasta vacacion (ADR-123).
      if (!emp || feriadoDe(emp, f) !== null || asuetoDe(emp, f)?.diaCompleto) return false;
      if (modo === 'lunes_viernes') return diaSemanaLunes0(f) < 5;
      return turnoDelDia(emp, f, ctx) !== null;
    };
  }

  /**
   * El horario de una persona un dia (ADR-096): el turno y sus bloques, o
   * ninguno si ese dia no trabaja o es feriado. Con esto se cuentan las horas
   * de un permiso por horas y la web y la app muestran el horario al pedirlo.
   */
  async horarioDelDia(
    empresaId: number,
    empleadoId: number,
    fecha: string,
  ): Promise<{ turno: string | null; bloques: Bloque[]; feriado: string | null }> {
    const { porId, ctx, feriadoDe, asuetoDe } = await this.horarios(empresaId, [empleadoId], fecha, fecha);
    const emp = porId.get(empleadoId);
    const asueto = emp ? asuetoDe(emp, fecha) : null;
    const feriado = emp ? (feriadoDe(emp, fecha)?.nombre ?? (asueto?.diaCompleto ? `Asueto: ${asueto.nombre}` : null)) : null;
    const turno = emp && feriado === null ? turnoDelDia(emp, fecha, ctx) : null;
    return {
      turno: turno?.nombre ?? null,
      bloques: turno ? turno.bloques.map((b) => ({ inicio: b.horaInicio, fin: b.horaFin })) : [],
      feriado,
    };
  }

  /** Los horarios especiales por fechas (ADR-138) que tocan el periodo, sin los anulados. */
  private async especiales(empresaId: number, min: string, max: string): Promise<HorarioEspecial[]> {
    const filas = await this.prisma.client.horarioEspecial.findMany({
      where: { empresaId, anulada: null, desde: { lte: new Date(`${max}T00:00:00Z`) }, hasta: { gte: new Date(`${min}T00:00:00Z`) } },
    });
    return filas.map((h) => ({
      id: h.id,
      origen: 'app' as const,
      desde: isoFecha(h.desde),
      hasta: isoFecha(h.hasta),
      motivo: h.motivo,
      bloques: (h.bloques ?? []) as unknown as HorarioEspecial['bloques'],
      porDia: (h.porDia ?? {}) as unknown as HorarioEspecial['porDia'],
      empleadoIds: h.empleadoIds,
    }));
  }

  /** Los horarios de unas personas y los feriados entre `min` y `max`. */
  private async horarios(empresaId: number, ids: number[], min: string, max: string) {
    const db = this.prisma.client;
    const [empleados, horarios, patrones, defaultHorario, feriados, erp, asuetos] = await Promise.all([
      db.empleado.findMany({
        where: { id: { in: ids }, empresaId },
        include: {
          sucursal: true,
          dispositivoHabitual: { select: { horarioSemanalId: true } },
          erpVinculo: { select: { erpEmpleado: true } },
          horarios: { where: { desde: { lte: new Date(`${max}T00:00:00Z`) } } },
        },
      }),
      db.horarioSemanal.findMany({
        where: { empresaId },
        include: {
          dias: { include: { turno: { include: { bloques: { orderBy: { orden: 'asc' } } } } } },
        },
      }),
      db.patronRotativo.findMany({
        where: { empresaId },
        include: {
          dias: { include: { turno: { include: { bloques: { orderBy: { orden: 'asc' } } } } } },
        },
      }),
      db.horarioSemanal.findFirst({ where: { empresaId, esDefault: true } }),
      db.feriado.findMany({
        where: {
          empresaId,
          fecha: { gte: new Date(`${min}T00:00:00Z`), lte: new Date(`${max}T00:00:00Z`) },
        },
      }),
      ajustesVigentes(this.prisma, empresaId),
      asuetosVigentes(this.prisma, empresaId),
    ]);
    const ctx: ContextoHorarios = {
      horarioPorId: new Map<number, HorarioCompleto>(horarios.map((h) => [h.id, h])),
      patronPorId: new Map(patrones.map((p) => [p.id, p])),
      defaultHorario,
      erp,
      especiales: await this.especiales(empresaId, min, max),
    };
    const feriadoDe = feriadoPara(erp, new Map(feriados.map((f) => [isoFecha(f.fecha), { nombre: f.nombre, recargo: Number(f.recargo) }])));
    return {
      porId: new Map(empleados.map((e) => [e.id, e])),
      ctx,
      feriadoDe,
      asuetoDe: asuetoPara(asuetos, feriadoDe),
    };
  }

  /**
   * Reporte del periodo: resuelve horario (cadena ADR-013), tolerancias,
   * feriados y permisos, y corre el motor puro por empleado x dia.
   */
  async construir(
    empresaId: number,
    desde: string,
    hasta: string,
    filtros: FiltrosReporte = {},
  ): Promise<EmpleadoReporte[]> {
    const db = this.prisma.client;

    const [empleados, horarios, patrones, defaultHorario, reglas, feriados, permisos, erp, motor, asuetos, toleranciasApp, toleranciasErp, correcciones, extrasAprobadas] =
      await Promise.all([
        db.empleado.findMany({
          where: {
            empresaId,
            ...(filtros.incluirInactivos ? {} : { activo: true }),
            ...(filtros.sucursalId ? { sucursalId: filtros.sucursalId } : {}),
            ...(filtros.areaId ? { areaId: filtros.areaId } : {}),
            // Un id y una lista a la vez (la ficha de alguien vista por un jefe, ADR-086): el id
            // tiene que estar en la lista; si no, nadie. Dos claves `id` se pisarian.
            ...(filtros.empleadoId !== undefined && filtros.empleadoIds
              ? { id: { in: filtros.empleadoIds.includes(filtros.empleadoId) ? [filtros.empleadoId] : [] } }
              : filtros.empleadoId
                ? { id: filtros.empleadoId }
                : filtros.empleadoIds
                  ? { id: { in: filtros.empleadoIds } }
                  : {}),
            ...(filtros.dispositivoId ? { dispositivoHabitualId: filtros.dispositivoId } : {}),
            ...(filtros.q?.trim()
              ? {
                  OR: [
                    { nombre: { contains: filtros.q.trim(), mode: 'insensitive' as const } },
                    { pin: { contains: filtros.q.trim(), mode: 'insensitive' as const } },
                  ],
                }
              : {}),
          },
          include: {
            sucursal: true,
            area: true,
            dispositivoHabitual: { select: { horarioSemanalId: true } },
            erpVinculo: { select: { erpEmpleado: true } },
            ficha: { select: { fotoUrl: true, cargo: true } },
            horarios: { where: { desde: { lte: new Date(`${hasta}T00:00:00Z`) } } },
          },
          orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
        }),
        db.horarioSemanal.findMany({
          where: { empresaId },
          include: {
            dias: { include: { turno: { include: { bloques: { orderBy: { orden: 'asc' } } } } } },
          },
        }),
        db.patronRotativo.findMany({
          where: { empresaId },
          include: {
            dias: { include: { turno: { include: { bloques: { orderBy: { orden: 'asc' } } } } } },
          },
        }),
        db.horarioSemanal.findFirst({ where: { empresaId, esDefault: true } }),
        db.reglaTolerancia.findMany({ where: { empresaId } }),
        db.feriado.findMany({
          where: {
            empresaId,
            fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) },
          },
        }),
        db.permiso.findMany({
          where: {
            empresaId,
            // Vale desde que lo aprueba el jefe (ADR-099).
            estado: { in: PERMISO_VALE },
            fechaDesde: { lte: new Date(`${hasta}T00:00:00Z`) },
            fechaHasta: { gte: new Date(`${desde}T00:00:00Z`) },
          },
        }),
        // Los ajustes que se configuran en el ERP (ADR-116), si esta empresa los toma de ahi.
        ajustesVigentes(this.prisma, empresaId),
        leerAjusteMotor(this.prisma, empresaId),
        asuetosVigentes(this.prisma, empresaId),
        // Los dias con tolerancia que puso RR.HH. (ADR-134), encima de la tolerancia de siempre.
        db.toleranciaDia
          .findMany({
            where: {
              empresaId,
              anulada: null,
              desde: { lte: new Date(`${hasta}T00:00:00Z`) },
              hasta: { gte: new Date(`${desde}T00:00:00Z`) },
            },
          })
          .then((l) => l.map((t) => ({ ...t, origen: 'app' as const, desde: isoFecha(t.desde), hasta: isoFecha(t.hasta) }))),
        toleranciasDiaDelErp(this.prisma, empresaId),
        // Las correcciones de marca de RR.HH. en el ERP (ADR-136).
        correccionesVigentes(this.prisma, empresaId),
        // Las horas extra aprobadas, para decir de donde salieron (`origenes.extra`).
        db.horaExtra.findMany({
          where: { empresaId, estado: 'aprobada', fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } },
          select: { empleadoId: true, fecha: true, origen: true, horasAprobadas: true, horasPedidas: true, motivo: true, resueltoEn: true, resueltoPor: { select: { nombreCompleto: true, email: true } } },
          orderBy: { id: 'desc' },
        }),
      ]);
    // Las correcciones del ERP por persona y dia (las de marca; las horas extra ya son `hora_extra`).
    const correccionesDe = new Map<string, CorreccionErp[]>();
    for (const c of correcciones?.lista ?? []) {
      if (c.lugar === 'extra') continue;
      const k = `${c.empleado ?? `app-${c.empleadoApp}`}|${c.fecha}`;
      correccionesDe.set(k, [...(correccionesDe.get(k) ?? []), c]);
    }
    const extraDe = new Map<string, (typeof extrasAprobadas)[number]>();
    for (const h of extrasAprobadas) {
      const k = `${h.empleadoId}|${isoFecha(h.fecha)}`;
      if (!extraDe.has(k)) extraDe.set(k, h);
    }
    let virtualId = 0;

    // Las del ERP (ADR-134) vienen con los codigos de las personas: a la ficha de la app. Sin
    // personas, unidades ni areas es toda la empresa; con unidades o areas y sin personas, nadie.
    const idPorCodigo = new Map(empleados.flatMap((e) => (e.erpVinculo?.erpEmpleado ? [[e.erpVinculo.erpEmpleado, e.id] as const] : [])));
    const toleranciasDia: ToleranciaDia[] = [
      ...toleranciasApp,
      ...toleranciasErp
        .filter((t) => t.hasta >= desde && t.desde <= hasta && (t.empleados.length > 0 || (t.unidades.length === 0 && t.areas.length === 0)))
        .map((t) => ({
          id: t.id,
          origen: 'erp' as const,
          desde: t.desde,
          hasta: t.hasta,
          motivo: t.motivo,
          minutos: t.minutos,
          sucursalIds: [],
          empleadoIds: t.empleados.flatMap((c) => (idPorCodigo.has(c) ? [idPorCodigo.get(c)!] : [-1])),
        })),
    ];

    const horarioPorId = new Map<number, HorarioCompleto>(horarios.map((h) => [h.id, h]));
    const patronPorId = new Map(patrones.map((p) => [p.id, p]));
    const especiales = await this.especiales(empresaId, desde, hasta);
    const feriadoDe = feriadoPara(
      erp,
      new Map(feriados.map((f) => [isoFecha(f.fecha), { nombre: f.nombre, recargo: Number(f.recargo) }])),
    );
    const asuetoDe = asuetoPara(asuetos, feriadoDe);
    const fechas = rangoFechas(desde, hasta);

    // Marcas por empleado, ordenadas. Se asignan por VENTANA de jornada (no por
    // fecha de calendario) para que un turno nocturno agarre la salida de la
    // madrugada siguiente (doc 04 § 2). Se extiende +1 dia para capturar la cola
    // del nocturno del ultimo dia del rango.
    const hastaMas1 = sumarDiasIso(hasta, 2);
    const marcasRaw = await db.marcacion.findMany({
      where: {
        empresaId,
        empleadoId: { in: empleados.map((e) => e.id) },
        punchLocal: { gte: new Date(`${desde}T00:00:00Z`), lt: new Date(`${hastaMas1}T00:00:00Z`) },
      },
      select: {
        id: true,
        origen: true,
        empleadoId: true,
        punchLocal: true,
        status: true,
        movil: { select: { id: true, estado: true } },
        eleccion: { select: { rol: true, porId: true, en: true, por: { select: { nombreCompleto: true, email: true } } } },
        motivo: true,
        recibida: true,
        creadoPor: { select: { nombreCompleto: true, email: true } },
      },
      orderBy: { punchLocal: 'asc' },
    });
    const marcasEmp = new Map<number, MarcaMut[]>();
    for (const m of marcasRaw) {
      if (m.empleadoId === null) continue;
      const lista = marcasEmp.get(m.empleadoId) ?? [];
      lista.push({
        id: m.id,
        origen: m.origen as OrigenMarca,
        punchLocal: m.punchLocal,
        status: m.status,
        consumida: false,
        movil: m.movil,
        motivo: m.motivo,
        por: m.creadoPor ? m.creadoPor.nombreCompleto || m.creadoPor.email : null,
        recibida: m.recibida,
        eleccion: m.eleccion
          ? { rol: m.eleccion.rol as RolEvento | 'extra', porId: m.eleccion.porId, por: m.eleccion.por.nombreCompleto || m.eleccion.por.email, en: m.eleccion.en }
          : null,
      });
      marcasEmp.set(m.empleadoId, lista);
    }

    const reporte = empleados.map((emp) => {
      const dias: DiaReporte[] = [];
      const diasCalc: Array<DiaCalculado & PermisoDelDia> = [];

      const marcasDelEmp = marcasEmp.get(emp.id) ?? [];

      for (const fecha of fechas) {
        const turno = turnoDelDia(emp, fecha, { horarioPorId, patronPorId, defaultHorario, erp, especiales });
        const especialDia = horarioEspecialDelDia(especiales, fecha, emp.id);
        const exento = erp?.exento(emp.erpVinculo?.erpEmpleado ?? null, fecha) ?? false;

        const toleranciaDia = toleranciaDelDia(toleranciasDia, fecha, emp.id, emp.sucursalId);
        const reglasDia = conToleranciaDia(
          this.reglasDelDia(reglas, fecha, emp.id, emp.sucursalId, erp, motor.entradaTardiaDesde),
          toleranciaDia,
        );
        const bloques = turno ? turno.bloques.map((b) => ({ inicio: b.horaInicio, fin: b.horaFin })) : [];
        const eventosTurno = turno ? eventosDeBloques(bloques, reglasDia) : [];
        const feriadoInfo = feriadoDe(emp, fecha);
        const feriadoNombre = feriadoInfo?.nombre ?? null;
        // El asueto del ERP (ADR-123): de dia completo el dia no se trabaja; por horas, como un permiso por horas.
        const asueto = asuetoDe(emp, fecha);
        const asuetoCompleto = asueto?.diaCompleto === true;
        // Se guarda el permiso entero (no solo el booleano) para poder
        // etiquetar el dia en la ficha y linkear a la solicitud que lo respalda.
        const delDia = permisos.filter(
          (p) => p.empleadoId === emp.id && isoFecha(p.fechaDesde) <= fecha && isoFecha(p.fechaHasta) >= fecha,
        );
        // La manana de una cosa y la tarde de otra (2026-11-20): entre las dos cubren el dia entero.
        const lite = (p: (typeof delDia)[number]) => ({ fechaDesde: isoFecha(p.fechaDesde), fechaHasta: isoFecha(p.fechaHasta), medioDia: p.medioDia, mitad: p.mitad, horaDesde: p.horaDesde });
        const dosMitades = delDia.length === 2 && sonLasDosMitades(lite(delDia[0]!), lite(delDia[1]!));
        const mitades = dosMitades ? [...delDia].sort((a, b) => (a.mitad === 'manana' ? -1 : b.mitad === 'manana' ? 1 : 0)) : null;
        const permisoDelDia = mitades ? mitades[0]! : (delDia[0] ?? null);
        const otraMitad = mitades && !asuetoCompleto ? mitades[1]! : null;
        // Un medio dia (con su mitad) o un permiso por horas cubre solo parte del
        // dia (ADR-096): se espera lo que queda del horario. Si tapa todo el
        // horario, cuenta como un permiso del dia entero.
        // Un asueto de dia completo pasa por encima del permiso: ese dia de vacacion no se gasta.
        const permisoQueVale = asuetoCompleto ? null : permisoDelDia;
        const ventana = permisoQueVale && bloques.length && !otraMitad ? ventanaDelPermiso(permisoQueVale, bloques) : null;
        const eventosParcial = ventana ? eventosConPermiso(bloques, ventana, reglasDia) : [];
        const parcial = ventana !== null && eventosParcial.length > 0;
        const conPermiso = permisoQueVale !== null && !parcial;
        // Un asueto por horas se espera como un permiso por horas, si ese dia no hay ya un permiso.
        const ventanaAsueto =
          asueto && !asuetoCompleto && !permisoQueVale && bloques.length && asueto.horaDesde && asueto.horaHasta
            ? ventanaDeHoras(bloques, asueto.horaDesde, asueto.horaHasta)
            : null;
        const eventosAsueto = ventanaAsueto ? eventosConPermiso(bloques, ventanaAsueto, reglasDia) : [];
        const asuetoParcial = ventanaAsueto !== null && eventosAsueto.length > 0;
        const eventos = parcial ? eventosParcial : asuetoParcial ? eventosAsueto : eventosTurno;
        // Asignar marcas a esta jornada por su ventana (soporta cruce de medianoche).
        // La ventana es la del horario entero: las marcas de lo que cubre el
        // permiso tambien son de este dia.
        const base = Date.parse(`${fecha}T00:00:00Z`);
        // El dia toma todas las marcas de su fecha, no solo las de la ventana del horario: la salida
        // de una feria a las 23:34 ya no se pierde. Rige para todas las fechas (2026-12-01): antes del
        // 28/11 la marca de mas se ve en «otras marcas» y el calculo del dia no cambia; la salida
        // tardia, la madrugada siguiente y los tramos extra rigen desde MARCAS_EXTRA_DESDE (ADR-132).
        const nuevas = fecha >= MARCAS_EXTRA_DESDE;
        const marcasDia: MarcaDia[] = [];
        const tomadas: Array<{ m: MarcaMut; diaOffset: number }> = [];
        const delCelular: DiaReporte['delCelular'] = [];
        const tomar = (m: MarcaMut, diaOffset: number) => {
          m.consumida = true;
          if (m.movil) delCelular.push({ hora: m.punchLocal.toISOString().slice(11, 19), ...m.movil });
          tomadas.push({ m, diaOffset });
          marcasDia.push({
            hora: m.punchLocal.toISOString().slice(11, 19),
            ...(diaOffset ? { diaOffset } : {}),
            status: m.status,
            // Lo que elige RR.HH. vale en cualquier fecha: asi se arregla un dia de antes del 28/11.
            ...(m.eleccion ? { rol: m.eleccion.rol } : {}),
          });
        };
        if (turno && eventosTurno.length > 0) {
          const ventanaMax = Math.max(...eventosTurno.map((e) => e.ventanaMin));
          let inicio =
            base + (Math.min(...eventosTurno.map((e) => e.esperadoMin)) - ventanaMax) * 60_000;
          let finV =
            base + (Math.max(...eventosTurno.map((e) => e.esperadoMin)) + ventanaMax) * 60_000;
          inicio = Math.min(inicio, base);
          finV = Math.max(finV, base + 86_400_000 - 1);
          for (const m of marcasDelEmp) {
            if (m.consumida) continue;
            const t = m.punchLocal.getTime();
            if (t < inicio || t > finV) continue;
            tomar(m, Math.round((Date.parse(`${isoFecha(m.punchLocal)}T00:00:00Z`) - base) / 86_400_000));
          }
        } else {
          // dia de descanso: marcas de esa misma fecha (trabajo en dia libre)
          for (const m of marcasDelEmp) {
            if (m.consumida || isoFecha(m.punchLocal) !== fecha) continue;
            tomar(m, 0);
          }
        }
        // Pasada la medianoche (ADR-132): si el dia quedo con una entrada sin su salida, la primera
        // marca de la madrugada siguiente (antes de las 05:00) es su salida.
        if (nuevas && tomadas.length % 2 === 1) {
          const ultima = tomadas[tomadas.length - 1]!;
          const manana = sumarDiasIso(fecha, 1);
          if (ultima.diaOffset === 0) {
            const madrugada = marcasDelEmp.find(
              (m) => !m.consumida && isoFecha(m.punchLocal) === manana && m.punchLocal.toISOString().slice(11, 16) < '05:00',
            );
            if (madrugada) tomar(madrugada, 1);
          }
        }
        if (nuevas) reglasDia.salidaTardia = true;

        const entradaCalculo = {
          eventos,
          ...(parcial || asuetoParcial ? { eventosSinPermiso: eventosTurno } : {}),
          laborable: turno !== null && !asuetoCompleto && !(ventanaAsueto && !asuetoParcial),
          feriado: feriadoNombre !== null,
          permiso: conPermiso,
          recargo: feriadoInfo?.recargo ?? 1,
          exento,
          reglas: reglasDia,
        };
        // Las correcciones de RR.HH. en el ERP (ADR-136): la hora que pusieron alla reemplaza la
        // marca de ese lugar, salvo que en la app se haya acomodado ese lugar despues.
        let marcasCalculo = marcasDia;
        let tomadasCalculo = tomadas;
        const delErp = [
          ...(emp.erpVinculo?.erpEmpleado ? (correccionesDe.get(`${emp.erpVinculo.erpEmpleado}|${fecha}`) ?? []) : []),
          ...(correccionesDe.get(`app-${emp.id}|${fecha}`) ?? []),
        ];
        if (delErp.length && eventos.length) {
          const previo = calcularDia({ ...entradaCalculo, marcas: marcasDia });
          const minDe = (t: { m: MarcaMut; diaOffset: number }) => horaAMin(t.m.punchLocal.toISOString().slice(11, 19)) + t.diaOffset * 1440;
          const fuera = new Set<number>();
          const virtuales: Array<{ m: MarcaMut; diaOffset: number }> = [];
          for (const c of delErp) {
            const rol = ROL_DE_LUGAR[c.lugar as Exclude<typeof c.lugar, 'extra'>];
            const evs = previo.eventos.filter((e) => e.rol === rol);
            const ocupa = rol === 'salida_jornada' ? evs[evs.length - 1] : evs[0];
            const idx = ocupa?.marcaMin != null ? tomadas.findIndex((t, i) => !fuera.has(i) && minDe(t) === ocupa.marcaMin) : -1;
            const app = idx >= 0 ? tomadas[idx]!.m : null;
            const enApp = app?.eleccion && app.eleccion.rol === rol ? app.eleccion.en.getTime() : app?.origen === 'manual' ? app.recibida.getTime() : null;
            if (enApp !== null && enApp > Date.parse(c.en)) continue;
            if (idx >= 0) fuera.add(idx);
            virtuales.push({
              m: {
                id: -++virtualId,
                origen: 'erp',
                punchLocal: new Date(`${fecha}T${c.hora}:00Z`),
                status: null,
                consumida: true,
                eleccion: { rol, porId: 0, por: c.por, en: new Date(Date.parse(c.en)) },
                movil: null,
                motivo: [c.motivo, c.nota].filter(Boolean).join(' · ') || null,
                por: c.por,
                recibida: new Date(Date.parse(c.en)),
                erp: c,
              },
              diaOffset: 0,
            });
          }
          if (virtuales.length) {
            tomadasCalculo = [...tomadas.filter((_, i) => !fuera.has(i)), ...virtuales];
            marcasCalculo = [...marcasDia.filter((_, i) => !fuera.has(i)), ...virtuales.map((v) => ({ hora: v.m.punchLocal.toISOString().slice(11, 19), rol: v.m.eleccion!.rol }))];
          }
        }
        const calc = calcularDia({ ...entradaCalculo, marcas: marcasCalculo });
        const enOrden = marcasDelDia(calc.eventos, tomadasCalculo);
        const salidaHorario = [...eventosTurno].reverse().find((e) => e.rol === 'salida_jornada');
        // Sin horario ese dia (descanso, feriado, permiso o asueto del dia entero), todo lo trabajado es extra.
        // Los tramos se leen en cualquier fecha (ADR-136): asi RR.HH. registra las horas extra de
        // dias de antes del 28/11. Que se avise y se decida por marca sigue rigiendo desde el 28/11.
        // Con horario, las marcas del almuerzo (y de la salida y el regreso de un permiso) no cuentan
        // para lo de despues de la salida: si falta la vuelta del almuerzo, las marcas quedaban impares
        // y la salida de la noche no se leia (Romel el 26/11: 08:51 · 12:59 · 21:34 = 3 h 04 min).
        const conHorario = calc.laborable && salidaHorario;
        const DEL_MEDIO = new Set(['salida_descanso', 'entrada_descanso', 'salida_permiso', 'entrada_permiso']);
        const tramos = tramosExtraDeHoras(
          conHorario ? enOrden.filter((x) => !x.rol || !DEL_MEDIO.has(x.rol)) : enOrden,
          conHorario ? minutosAHora(salidaHorario.esperadoMin) : null,
        );
        const salidaElegida = tomadasCalculo.find(
          (t) => t.m.eleccion?.rol === 'salida_jornada' && enOrden.some((x) => x.marcacionId === t.m.id && x.rol === 'salida_jornada'),
        );
        const horasPermiso = parcial && ventana ? minutosCubiertos(bloques, ventana) / 60 : 0;
        const porHoras = parcial && permisoQueVale?.horaDesde != null;
        diasCalc.push({
          ...calc,
          permiso: conPermiso,
          ...(otraMitad
            ? { permisoDias: 1 }
            : aportePermiso(permisoQueVale, parcial, porHoras ? (permisoQueVale?.minutos ?? horasPermiso * 60) / 60 : 0)),
        });
        dias.push({
          fecha,
          turnoNombre: turno?.nombre ?? null,
          laborable: calc.laborable,
          feriadoNombre,
          permiso: conPermiso,
          permisoTipo: permisoQueVale?.tipo ?? null,
          permisoId: permisoQueVale?.id ?? null,
          ...(otraMitad ? { permisoOtro: { tipo: otraMitad.tipo, id: otraMitad.id } } : {}),
          permisoParcial:
            parcial && ventana
              ? {
                  desde: minutosAHora(ventana.desdeMin),
                  hasta: minutosAHora(ventana.hastaMin),
                  mitad: porHoras ? null : (permisoQueVale?.mitad as 'manana' | 'tarde'),
                  horas: Math.round(horasPermiso * 100) / 100,
                  cubreLaEntrada: ventana.desdeMin <= (eventosTurno[0]?.esperadoMin ?? 0),
                }
              : null,
          nMarcas: calc.nMarcas,
          asignaciones: calc.eventos.map((e) => ({
            rol: e.rol,
            esperado: minutosAHora(e.esperadoMin),
            marca: e.marcaHora,
          })),
          huerfanas: calc.huerfanas,
          delCelular,
          marcasDelDia: enOrden,
          marcasExtra: enOrden.filter((x) => x.rol === null).map((x) => ({ marcacionId: x.marcacionId, hora: x.hora, origen: x.origen })),
          salidaElegida: salidaElegida?.m.eleccion
            ? {
                marcacionId: salidaElegida.m.id,
                hora: salidaElegida.m.punchLocal.toISOString().slice(11, 19),
                porId: salidaElegida.m.eleccion.porId,
                por: salidaElegida.m.eleccion.por,
                en: salidaElegida.m.eleccion.en.toISOString(),
              }
            : null,
          tramosExtra: tramos.tramos,
          horasTramosExtra: tramos.horas,
          tramoAbierto: tramos.abierta,
          retrasoMin: calc.retrasoMin,
          saleTempranoMin: calc.saleTempranoMin,
          saleTempranoAlmuerzoMin: calc.saleTempranoAlmuerzoMin,
          regresoTardeAlmuerzoMin: calc.regresoTardeAlmuerzoMin,
          horasTrabajadas: calc.horasTrabajadas,
          horasEsperadas: calc.horasEsperadas,
          horasFaltantes: calc.horasFaltantes,
          extrasHoras: calc.extrasHoras,
          extrasSalidaHoras: calc.extrasSalidaHoras,
          revisar: calc.revisar,
          entradaTardia: calc.entradaTardia,
          exento: calc.exento,
          asueto: asueto
            ? { id: asueto.id, nombre: asueto.nombre, detalle: asueto.detalle, diaCompleto: asueto.diaCompleto, horaDesde: asueto.horaDesde, horaHasta: asueto.horaHasta }
            : null,
          horarioEspecial: especialDia
            ? { id: especialDia.especial.id, origen: especialDia.especial.origen ?? 'app', motivo: especialDia.especial.motivo }
            : null,
          origenes: origenesDelDia(enOrden, tomadasCalculo, extraDe.get(`${emp.id}|${fecha}`) ?? null),
          ajustesErp: correcciones?.version ?? null,
          rectificacionPendiente: false,
          tolerancia: toleranciaDia
            ? { id: toleranciaDia.id, origen: toleranciaDia.origen ?? 'app', motivo: toleranciaDia.motivo, minutos: toleranciaDia.minutos }
            : null,
        });
      }

      return {
        empleadoId: emp.id,
        pin: emp.pin,
        nombre: emp.nombre,
        sucursal: emp.sucursal.codigo,
        sucursalColor: emp.sucursal.color,
        area: emp.area?.nombre ?? null,
        areaColor: emp.area?.color ?? null,
        fotoUrl: emp.ficha?.fotoUrl ?? null,
        cargo: emp.ficha?.cargo ?? null,
        observaciones: emp.observaciones,
        dias,
        resumen: resumirPeriodo(diasCalc),
      };
    });

    return filtros.soloRetrasos ? reporte.filter((e) => e.resumen.retrasoMinutos > 0) : reporte;
  }

  /** Tolerancias: empleado > sucursal > empresa; con vigencia gana a sin vigencia. */
  private reglasDelDia(
    reglas: Array<{
      ambito: string;
      sucursalId: number | null;
      empleadoId: number | null;
      vigenteDesde: Date | null;
      vigenteHasta: Date | null;
      entradaMin: number;
      almuerzoMin: number;
      ventanaEntradaMin: number;
      ventanaAlmuerzoMin: number;
      ventanaSalidaMin: number;
    }>,
    fecha: string,
    empleadoId: number,
    sucursalId: number,
    erp: IndiceAjustesErp | null,
    entradaTardiaDesde: string | null,
  ): ReglasDia {
    // La regla de la primera marca rige desde su fecha (ADR-115): lo anterior se calcula como antes.
    const primeraMarcaEsEntrada = entradaTardiaDesde !== null && fecha >= entradaTardiaDesde;
    // Con los ajustes en el ERP (ADR-116), la tolerancia es la suya, con su vigencia.
    const delErp = erp?.tolerancia(fecha);
    if (delErp) {
      return {
        toleranciaEntradaMin: delErp.entradaMin,
        toleranciaAlmuerzoMin: delErp.almuerzoMin,
        ventanaEntradaMin: delErp.ventanaEntradaMin,
        ventanaAlmuerzoMin: delErp.ventanaAlmuerzoMin,
        ventanaSalidaMin: delErp.ventanaSalidaMin,
        usarStatus: false,
        primeraMarcaEsEntrada,
      };
    }
    const aplica = (r: (typeof reglas)[number]): boolean => {
      if (r.vigenteDesde && isoFecha(r.vigenteDesde) > fecha) return false;
      if (r.vigenteHasta && isoFecha(r.vigenteHasta) < fecha) return false;
      if (r.ambito === 'empleado') return r.empleadoId === empleadoId;
      if (r.ambito === 'sucursal') return r.sucursalId === sucursalId;
      return true;
    };
    const prioridad = (r: (typeof reglas)[number]): number =>
      (r.ambito === 'empleado' ? 40 : r.ambito === 'sucursal' ? 20 : 0) + (r.vigenteDesde ? 10 : 0);
    const regla = reglas.filter(aplica).sort((a, b) => prioridad(b) - prioridad(a))[0];
    return {
      toleranciaEntradaMin: regla?.entradaMin ?? 5,
      toleranciaAlmuerzoMin: regla?.almuerzoMin ?? 0,
      ventanaEntradaMin: regla?.ventanaEntradaMin ?? 180,
      ventanaAlmuerzoMin: regla?.ventanaAlmuerzoMin ?? 90,
      ventanaSalidaMin: regla?.ventanaSalidaMin ?? 180,
      usarStatus: false, // se activa cuando RRHH lo valide en paralelo (F1 tardia)
      primeraMarcaEsEntrada,
    };
  }
}

/** Lo minimo que hace falta de un empleado para saber su turno de un dia. */
interface EmpleadoConHorario {
  id: number;
  horarios: Array<{
    desde: Date;
    hasta: Date | null;
    patronId: number | null;
    patronAncla: Date | null;
    horarioId: number | null;
  }>;
  dispositivoHabitual: { horarioSemanalId: number | null } | null;
  sucursal: { horarioSemanalId: number | null };
  erpVinculo: { erpEmpleado: string | null } | null;
}

/** Lo que el calculo necesita del turno de un dia, venga de las tablas de la app o del ERP. */
interface TurnoDia {
  nombre: string;
  bloques: Array<{ horaInicio: string; horaFin: string }>;
}

type FeriadoDia = { nombre: string; recargo: number };

/**
 * El feriado de un dia para una persona. Con los ajustes en el ERP (ADR-116)
 * son los suyos, que pueden ser de una sola unidad (El Alto y La Paz no tienen
 * los mismos); si no, la tabla de la app, que es de toda la empresa.
 */
function feriadoPara(
  erp: IndiceAjustesErp | null,
  deLaApp: Map<string, FeriadoDia>,
): (emp: { erpVinculo: { erpEmpleado: string | null } | null }, fecha: string) => FeriadoDia | null {
  if (!erp) return (_emp, fecha) => deLaApp.get(fecha) ?? null;
  return (emp, fecha) => {
    const f = erp.feriado(emp.erpVinculo?.erpEmpleado ?? null, fecha);
    return f ? { nombre: f.nombre, recargo: f.recargo } : null;
  };
}

/**
 * El asueto de un dia para una persona (ADR-123), con las reglas del ERP: si ese
 * dia es feriado y el feriado manda, no hay asueto (quien trabaje cobra el recargo).
 */
function asuetoPara(
  asuetos: AsuetosVigentes | null,
  feriadoDe: (emp: { erpVinculo: { erpEmpleado: string | null } | null }, fecha: string) => FeriadoDia | null,
): (emp: { erpVinculo: { erpEmpleado: string | null } | null }, fecha: string) => AsuetoErp | null {
  if (!asuetos) return () => null;
  return (emp, fecha) => {
    const a = asuetos.de(emp.erpVinculo?.erpEmpleado ?? null, fecha);
    if (!a) return null;
    if (asuetos.reglas.feriadoSobreAsueto && feriadoDe(emp, fecha) !== null) return null;
    return a;
  };
}

interface ContextoHorarios {
  horarioPorId: Map<number, HorarioCompleto>;
  patronPorId: Map<
    number,
    { largoDias: number; dias: Array<{ indice: number; turno: TurnoConBloques | null }> }
  >;
  defaultHorario: { id: number } | null;
  /** Los ajustes del ERP, si esta empresa los toma de ahi (ADR-116). */
  erp: IndiceAjustesErp | null;
  /** Los horarios especiales por fechas que puso RR.HH. (ADR-138): pasan por encima de todo lo demas. */
  especiales: HorarioEspecial[];
}

/**
 * Turno que le toca a una persona un dia dado. Cadena ADR-013: asignacion
 * personal (semanal o patron rotativo) > equipo habitual > sucursal > empresa.
 * La usan el reporte y el calculo de vacaciones, para que "dia habil"
 * signifique lo mismo en los dos.
 *
 * Con los ajustes en el ERP (ADR-116), desde el primer tramo que el ERP le dio
 * a la persona manda el ERP sobre toda la cadena; los dias anteriores siguen
 * con la cadena, para que lo ya calculado no cambie.
 */
function turnoDelDia(
  emp: EmpleadoConHorario,
  fecha: string,
  ctx: ContextoHorarios,
): TurnoDia | null {
  // Un horario especial de RR.HH. esos dias (una feria, ADR-138) manda sobre su horario de siempre.
  const especial = horarioEspecialDelDia(ctx.especiales, fecha, emp.id);
  if (especial) {
    if (especial.bloques.length === 0) return null;
    return { nombre: `Especial: ${especial.especial.motivo}`, bloques: especial.bloques.map((b) => ({ horaInicio: b.inicio, horaFin: b.fin })) };
  }
  const delErp = ctx.erp?.horario(emp.erpVinculo?.erpEmpleado ?? null, fecha);
  if (delErp) {
    if (delErp.bloques.length === 0) return null;
    return { nombre: delErp.nombre, bloques: delErp.bloques.map((b) => ({ horaInicio: b.inicio, horaFin: b.fin })) };
  }
  const vigente = emp.horarios
    .filter((h) => isoFecha(h.desde) <= fecha && (!h.hasta || isoFecha(h.hasta) >= fecha))
    .sort((a, b) => isoFecha(b.desde).localeCompare(isoFecha(a.desde)))[0];

  const patronId = vigente?.patronId ?? null;
  const patronAncla = vigente?.patronAncla ?? null;
  if (patronId !== null && patronAncla !== null) {
    const patron = ctx.patronPorId.get(patronId);
    if (!patron || patron.largoDias <= 0) return null;
    const diff = Math.floor((Date.parse(`${fecha}T00:00:00Z`) - patronAncla.getTime()) / 86_400_000);
    const idx = ((diff % patron.largoDias) + patron.largoDias) % patron.largoDias;
    return patron.dias.find((d) => d.indice === idx)?.turno ?? null;
  }
  const horarioId =
    vigente?.horarioId ??
    emp.dispositivoHabitual?.horarioSemanalId ??
    emp.sucursal.horarioSemanalId ??
    ctx.defaultHorario?.id ??
    null;
  const horario = horarioId ? ctx.horarioPorId.get(horarioId) : undefined;
  const diaSemana = diaSemanaLunes0(fecha);
  return horario?.dias.find((d) => d.diaSemana === diaSemana)?.turno ?? null;
}

function isoFecha(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function sumarDiasIso(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return isoFecha(d);
}

function rangoFechas(desde: string, hasta: string): string[] {
  const out: string[] = [];
  const fin = new Date(`${hasta}T00:00:00Z`);
  for (let d = new Date(`${desde}T00:00:00Z`); d <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(isoFecha(d));
  }
  return out;
}

/** 0=lunes .. 6=domingo (convencion del schema) */
function diaSemanaLunes0(fecha: string): number {
  const js = new Date(`${fecha}T00:00:00Z`).getUTCDay(); // 0=domingo
  return (js + 6) % 7;
}

function minutosAHora(min: number): string {
  const m = Math.round(min) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Lo que cubre un medio dia con su mitad o un permiso por horas (ADR-096); null si cubre el dia entero. */
function ventanaDelPermiso(
  p: { fechaDesde: Date; fechaHasta: Date; medioDia: boolean; mitad: string | null; horaDesde: string | null; horaHasta: string | null },
  bloques: Bloque[],
): VentanaPermiso | null {
  if (p.horaDesde && p.horaHasta) return ventanaDeHoras(bloques, p.horaDesde, p.horaHasta);
  const unDia = isoFecha(p.fechaDesde) === isoFecha(p.fechaHasta);
  if (p.medioDia && unDia && (p.mitad === 'manana' || p.mitad === 'tarde')) return ventanaMedioDia(bloques, p.mitad);
  return null;
}

/** Lo que suma un permiso al resumen del dia: dias (el medio dia vale 0,5) u horas (ADR-096). */
function aportePermiso(
  p: { fechaDesde: Date; fechaHasta: Date; medioDia: boolean; horaDesde: string | null } | null,
  parcial: boolean,
  horas: number,
): PermisoDelDia {
  if (!p) return {};
  if (p.horaDesde) return parcial ? { permisoDias: 0, permisoHoras: horas } : { permisoDias: 1 };
  const medio = p.medioDia && isoFecha(p.fechaDesde) === isoFecha(p.fechaHasta);
  return { permisoDias: medio ? 0.5 : 1 };
}

/**
 * Las marcas que tomo un dia, en orden, con el evento que ocupa cada una (ADR-132):
 * la que el motor puso en la entrada, el almuerzo o la salida; las demas, extra.
 */
/** El nombre de cada lugar del horario en `origenes` (ADR-136); el segundo almuerzo, con _2. */
const LUGAR_DE_ROL: Record<string, string> = {
  entrada_jornada: 'entrada',
  salida_descanso: 'salida_almuerzo',
  entrada_descanso: 'entrada_almuerzo',
  salida_jornada: 'salida',
};

/** De donde sale cada lugar del horario y las horas extra del dia (ADR-136). */
function origenesDelDia(
  enOrden: MarcaDelDia[],
  tomadas: Array<{ m: MarcaMut; diaOffset: number }>,
  extra: {
    origen: string;
    horasAprobadas: Prisma.Decimal | null;
    horasPedidas: Prisma.Decimal;
    motivo: string;
    resueltoEn: Date | null;
    resueltoPor: { nombreCompleto: string | null; email: string } | null;
  } | null,
): Record<string, OrigenLugar | null> {
  const out: Record<string, OrigenLugar | null> = { entrada: null, salida_almuerzo: null, entrada_almuerzo: null, salida: null };
  const cuenta: Record<string, number> = {};
  const porId = new Map(tomadas.map((t) => [t.m.id, t.m]));
  for (const x of enOrden) {
    const base = x.rol ? LUGAR_DE_ROL[x.rol] : undefined;
    if (!base) continue;
    const k = (cuenta[base] = (cuenta[base] ?? 0) + 1);
    const m = porId.get(x.marcacionId);
    if (!m) continue;
    const hora = x.hora;
    let o: OrigenLugar;
    if (m.erp) o = { origen: 'erp', hora, motivo: m.motivo, por: m.por, en: m.erp.en, erpId: m.erp.id };
    else if (m.eleccion && m.eleccion.rol === x.rol) o = { origen: 'acomodada', hora, motivo: null, por: m.eleccion.por, en: m.eleccion.en.toISOString() };
    else if (m.origen === 'manual') o = { origen: 'manual', hora, motivo: m.motivo, por: m.por, en: m.recibida.toISOString() };
    else o = { origen: m.origen === 'movil' ? 'celular' : 'reloj', hora, motivo: null, por: null, en: null };
    out[k === 1 ? base : `${base}_${k}`] = o;
  }
  out['extra'] = extra
    ? {
        origen: (['erp', 'rrhh', 'pedido', 'fuera_horario'].includes(extra.origen) ? extra.origen : 'pedido') as OrigenLugar['origen'],
        horas: Number(extra.horasAprobadas ?? extra.horasPedidas),
        motivo: extra.motivo,
        por: extra.resueltoPor ? extra.resueltoPor.nombreCompleto || extra.resueltoPor.email : null,
        en: extra.resueltoEn?.toISOString() ?? null,
      }
    : null;
  return out;
}

function marcasDelDia(
  eventos: Array<{ rol: string; marcaMin: number | null }>,
  tomadas: Array<{ m: MarcaMut; diaOffset: number }>,
): MarcaDelDia[] {
  const minDe = (t: { m: MarcaMut; diaOffset: number }) => horaAMin(t.m.punchLocal.toISOString().slice(11, 19)) + t.diaOffset * 1440;
  const libres = [...eventos];
  return [...tomadas]
    .sort((a, b) => minDe(a) - minDe(b))
    .map((t) => {
      const min = minDe(t);
      const i = libres.findIndex((e) => e.marcaMin !== null && Math.abs(e.marcaMin - min) < 1e-6);
      const ev = i >= 0 ? libres.splice(i, 1)[0]! : null;
      return {
        marcacionId: t.m.id,
        hora: t.m.punchLocal.toISOString().slice(11, 19),
        diaOffset: t.diaOffset,
        origen: t.m.origen,
        rol: ev?.rol ?? null,
        elegida: !!t.m.eleccion && (ev?.rol === t.m.eleccion.rol || (t.m.eleccion.rol === 'extra' && !ev)),
      };
    });
}
