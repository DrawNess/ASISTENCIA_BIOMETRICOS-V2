/**
 * Sanciones del mes segun el reglamento interno, articulo 45 ("Faltas leves
 * con sancion economica por atrasos, inasistencias y ausencias en el puesto
 * de trabajo"), ADR-061:
 * - Atrasos: los minutos despues de los 5 de tolerancia en el horario de
 *   ingreso, acumulados en el mes, con una escala en dias de remuneracion.
 *   Solo la primera entrada del dia: el regreso del almuerzo no cuenta
 *   (decidido por el usuario el 2026-10-05).
 * - Inasistencia: no ir todo el dia sin justificar, o marcar pasados 30
 *   minutos de la hora fijada para el ingreso sin justificar (medio dia).
 *   Esos minutos no suman ademas como atraso: no se sanciona dos veces.
 * - Escala de inasistencia: medio dia = 1 dia de sancion; un dia = 2. La
 *   sancion ya incluye el dia no trabajado.
 * - Justifica un permiso aprobado por RRHH (la justificacion es "ante el Jefe
 *   del Departamento de Gestion del Talento Humano"). Un permiso de medio dia
 *   o por horas (ADR-096) justifica solo lo que cubre: el motor ya mueve la
 *   hora de ingreso, y no venir la otra mitad es inasistencia de medio dia.
 * - Un dia de sancion = remuneracion mensual / 30 (lo calcula quien manda el
 *   descuento, con el sueldo del ERP al momento).
 * La ausencia en el puesto (irse despues de marcar) no se detecta sola: los
 * dias con marcas incompletas van "para revisar" y RRHH ajusta.
 * Un dia con tolerancia que puso RR.HH. (ADR-134, un paro) corre tambien el medio dia: es
 * medio dia cuando el atraso, ya restada la tolerancia que rige, pasa de 30 - 5 = 25
 * minutos (como lo cuenta el ERP). Con 30 min de tolerancia, pasados 55 minutos brutos;
 * con «todo el dia», nunca.
 * Un dia en que nadie de la sucursal marco (el equipo no mando datos, o se
 * cayo) tampoco se sanciona solo: va "para revisar".
 */

export interface TramoAtraso {
  /** Minutos acumulados en el mes, hasta (inclusive). */
  hasta: number;
  dias: number;
}

/** La escala del articulo 45, I. */
export const ESCALA_ATRASOS: TramoAtraso[] = [
  { hasta: 30, dias: 0 },
  { hasta: 45, dias: 0.5 },
  { hasta: 60, dias: 1 },
  { hasta: 90, dias: 2 },
  { hasta: 120, dias: 3 },
  { hasta: Number.POSITIVE_INFINITY, dias: 4 },
];

export interface ReglasSancion {
  escalaAtrasos: TramoAtraso[];
  /** Pasados estos minutos de la hora fijada, es inasistencia de medio dia. */
  minutosInasistencia: number;
  /** Dias de sancion por medio dia de inasistencia. */
  sancionMedioDia: number;
  /** Dias de sancion por un dia de inasistencia. */
  sancionDia: number;
}

export const REGLAS_SANCION: ReglasSancion = {
  escalaAtrasos: ESCALA_ATRASOS,
  minutosInasistencia: 30,
  sancionMedioDia: 1,
  sancionDia: 2,
};

export interface DiaParaSancion {
  fecha: string;
  laborable: boolean;
  feriado: boolean;
  /** Lo cubre un permiso aprobado: esta justificado. */
  justificado: boolean;
  /** Medio dia de permiso aprobado (ADR-096): sin marcas, falto solo la otra mitad. */
  medioDiaConPermiso?: boolean;
  nMarcas: number;
  /** Minutos tarde de la primera entrada despues de la tolerancia (lo que cuenta el motor). */
  retrasoMin: number;
  /** Minutos tarde de la primera entrada contra la hora fijada; null si no marco la entrada. */
  tardeMin: number | null;
  /** Nadie de su sucursal marco ese dia: puede ser el equipo, no la persona. */
  sinDatosDelEquipo?: boolean;
  /**
   * La tolerancia de un dia que puso RR.HH. (ADR-134): sus minutos, null = todo el dia;
   * undefined = ese dia no hay.
   */
  toleranciaDiaMin?: number | null;
}

/** La tolerancia de ingreso del reglamento (articulo 45): la que ya cuentan los 30 minutos del medio dia. */
export const TOLERANCIA_REGLAMENTO_MIN = 5;

/**
 * Los minutos tarde que cuentan para el medio dia: los brutos, menos lo que la tolerancia
 * de un dia da por encima de la del reglamento. Con «todo el dia», ninguno.
 */
export function tardeParaInasistencia(d: Pick<DiaParaSancion, 'tardeMin' | 'toleranciaDiaMin'>): number | null {
  if (d.tardeMin === null || d.toleranciaDiaMin === undefined) return d.tardeMin;
  if (d.toleranciaDiaMin === null) return 0;
  return Math.max(0, d.tardeMin - Math.max(0, d.toleranciaDiaMin - TOLERANCIA_REGLAMENTO_MIN));
}

export type TipoSancionDia = 'atraso' | 'inasistencia_medio' | 'inasistencia_dia' | 'revisar' | 'sin_datos';

export interface SancionDia {
  fecha: string;
  tipo: TipoSancionDia;
  /** Atraso: los minutos que suma. Medio dia: los minutos tarde. */
  minutos?: number;
}

export interface SancionMes {
  minutosAtraso: number;
  diasConAtraso: number;
  /** Dias de remuneracion por los atrasos (escala). */
  sancionAtrasos: number;
  inasistenciasMedioDia: number;
  inasistenciasDia: number;
  /** Dias de remuneracion por las inasistencias. */
  sancionInasistencias: number;
  totalDias: number;
  /** Dias con marcas incompletas, o sin marcas de nadie en la sucursal: RRHH revisa. */
  paraRevisar: number;
  dias: SancionDia[];
}

/** Los dias de sancion por los minutos de atraso acumulados en el mes. */
export function sancionPorAtrasos(minutos: number, escala: TramoAtraso[] = ESCALA_ATRASOS): number {
  if (minutos <= 0) return 0;
  return [...escala].sort((a, b) => a.hasta - b.hasta).find((t) => minutos <= t.hasta)?.dias ?? 0;
}

export function sancionesDelMes(dias: DiaParaSancion[], reglas: Partial<ReglasSancion> = {}): SancionMes {
  const r = { ...REGLAS_SANCION, ...reglas };
  const detalle: SancionDia[] = [];
  let minutosAtraso = 0;
  let diasConAtraso = 0;
  let medio = 0;
  let entero = 0;
  let revisar = 0;
  for (const d of dias) {
    if (!d.laborable || d.feriado || d.justificado) continue;
    if (d.nMarcas === 0 && d.sinDatosDelEquipo) {
      revisar++;
      detalle.push({ fecha: d.fecha, tipo: 'sin_datos' });
    } else if (d.nMarcas === 0 && d.medioDiaConPermiso) {
      medio++;
      detalle.push({ fecha: d.fecha, tipo: 'inasistencia_medio' });
    } else if (d.nMarcas === 0) {
      entero++;
      detalle.push({ fecha: d.fecha, tipo: 'inasistencia_dia' });
    } else if (d.tardeMin === null) {
      revisar++;
      detalle.push({ fecha: d.fecha, tipo: 'revisar' });
    } else if (tardeParaInasistencia(d)! > r.minutosInasistencia) {
      medio++;
      detalle.push({ fecha: d.fecha, tipo: 'inasistencia_medio', minutos: d.tardeMin });
    } else if (d.retrasoMin > 0) {
      minutosAtraso += d.retrasoMin;
      diasConAtraso++;
      detalle.push({ fecha: d.fecha, tipo: 'atraso', minutos: d.retrasoMin });
    }
  }
  const sancionAtrasos = sancionPorAtrasos(minutosAtraso, r.escalaAtrasos);
  const sancionInasistencias = medio * r.sancionMedioDia + entero * r.sancionDia;
  return {
    minutosAtraso,
    diasConAtraso,
    sancionAtrasos,
    inasistenciasMedioDia: medio,
    inasistenciasDia: entero,
    sancionInasistencias,
    totalDias: sancionAtrasos + sancionInasistencias,
    paraRevisar: revisar,
    dias: detalle,
  };
}

/**
 * El monto de un descuento en dias de remuneracion: dias x (sueldo / 30), redondeado
 * solo al final, al centavo y el medio centavo para arriba, como los memorandums del
 * ERP (`rrhh/payroll/sanctions.py`, ADR-111). Se cuenta en centavos para que el
 * medio centavo no se pierda: 2.750 x 2 / 30 = 183,33 (no 91,67 x 2 = 183,34).
 */
export function montoPorDias(dias: number, sueldoMensual: number): number {
  return Math.round((dias * Math.round(sueldoMensual * 100)) / 30 + 1e-6) / 100;
}

/**
 * Lo mismo con el valor del dia de la boleta (ADR-068): dias x valor del dia,
 * al centavo y el medio centavo para arriba, como lo redondea el ERP. Se
 * cuenta en centavos para que 0,5 x 100,01 no quede en 50,00.
 */
export function montoPorValorDia(dias: number, valorDia: number): number {
  return Math.round(dias * Math.round(valorDia * 100) + 1e-6) / 100;
}

/** "HH:MM" o "HH:MM:SS" -> minutos del dia. */
export function minutosDeHora(h: string): number {
  const [hh, mm, ss] = h.split(':').map(Number);
  return (hh ?? 0) * 60 + (mm ?? 0) + Math.floor((ss ?? 0) / 60);
}

/**
 * Lo que va al ERP como propuesta (ADR-112, el contrato E8 del ERP): los dias finales
 * (con el ajuste de RR.HH.), los minutos del mes y el detalle por dia, para que RR.HH.
 * los acuerde en el ERP antes de la planilla. Los montos los pone el ERP (basico / 30).
 */
export interface PropuestaSanciones {
  late_days: number;
  late_minutes: number;
  absence_days: number;
  lines: {
    late: Array<{ date: string; minutes: number }>;
    absences: Array<{ date: string; days: number; kind: string; minutes?: number }>;
  };
  /** Lo que RR.HH. cambio a lo calculado (finales - calculados), con su motivo; solo si cambio. */
  adjustment?: { days: number; reason: string };
}

/** Como se llama cada inasistencia en el ERP. */
export const TIPO_INASISTENCIA_ERP = {
  dia: 'Falta injustificada',
  tarde: 'Más de 30 minutos tarde',
  medio: 'Media jornada sin marcas',
} as const;

export function propuestaSanciones(
  s: SancionMes,
  finales: { atrasos: number; inasistencias: number },
  motivoAjuste: string | null,
  reglas: Partial<ReglasSancion> = {},
): PropuestaSanciones {
  const r = { ...REGLAS_SANCION, ...reglas };
  const late: PropuestaSanciones['lines']['late'] = [];
  const absences: PropuestaSanciones['lines']['absences'] = [];
  for (const d of s.dias) {
    if (d.tipo === 'atraso') late.push({ date: d.fecha, minutes: d.minutos ?? 0 });
    else if (d.tipo === 'inasistencia_dia') absences.push({ date: d.fecha, days: r.sancionDia, kind: TIPO_INASISTENCIA_ERP.dia });
    else if (d.tipo === 'inasistencia_medio')
      absences.push(
        d.minutos !== undefined
          ? { date: d.fecha, days: r.sancionMedioDia, kind: TIPO_INASISTENCIA_ERP.tarde, minutes: d.minutos }
          : { date: d.fecha, days: r.sancionMedioDia, kind: TIPO_INASISTENCIA_ERP.medio },
      );
  }
  const diferencia = Math.round((finales.atrasos + finales.inasistencias - s.sancionAtrasos - s.sancionInasistencias) * 10) / 10;
  return {
    late_days: finales.atrasos,
    late_minutes: s.minutosAtraso,
    absence_days: finales.inasistencias,
    lines: { late, absences },
    ...(diferencia !== 0 ? { adjustment: { days: diferencia, reason: (motivoAjuste ?? '').trim().slice(0, 500) } } : {}),
  };
}
