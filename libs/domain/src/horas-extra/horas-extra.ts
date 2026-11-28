/**
 * Horas extra (ADR-070): lo que el motor calculo de mas en un dia se pide,
 * RRHH lo aprueba, y lo aprobado del mes viaja a la planilla del ERP.
 *
 * Las reglas son de la empresa (Configuracion -> Horas extra) y siguen la Ley
 * General del Trabajo: 8 horas por dia (art. 46), hasta 2 horas extra por dia
 * (art. 50), 100 % de recargo para las extras y para domingos y feriados
 * (art. 55). El recargo nocturno (25 a 50 %) no se modela.
 */

import { MARCAS_EXTRA_DESDE } from '../motor/tramos';

export type TipoDiaExtra = 'laborable' | 'descanso' | 'feriado';

export interface ReglasHorasExtra {
  /** Divisor de dias del valor hora: sueldo / diasMes / horasDia. */
  diasMes: number;
  horasDia: number;
  /** Recargo en porcentaje sobre el valor hora, en dia laborable (100 = se paga al doble). */
  recargoExtra: number;
  /** Recargo en porcentaje para el trabajo en dia de descanso (domingo o dia libre del horario). */
  recargoDescanso: number;
  /** Maximo de horas extra que se pueden pedir por dia (art. 50). 0 = sin tope. */
  topeDiaHoras: number;
  /** Si el tope tambien corta las horas de domingos y feriados. */
  topeAplicaFestivos: boolean;
  /**
   * Si el tope corta el sabado (ADR-132): las ferias trabajan la tarde entera. Vale
   * desde MARCAS_EXTRA_DESDE; antes, el sabado llevaba el tope como cualquier laborable.
   */
  topeAplicaSabado: boolean;
  /** Menos de esto no cuenta (minutos). */
  minimoMin: number;
  /** Las horas se redondean hacia abajo a este paso (minutos). 0 = minuto a minuto. */
  redondeoMin: number;
  /** Hasta cuantos dias despues del dia trabajado se puede pedir. */
  plazoDias: number;
  /**
   * Solo cuenta lo trabajado despues de la salida del horario (2026-10-20): llegar temprano o
   * acortar el almuerzo no son horas extra. Apagado, cuenta todo lo que pase de la jornada.
   */
  soloDespuesSalida: boolean;
  /** El jefe de area autoriza antes de que RR.HH. apruebe (2026-10-20). Sin jefe en la cadena, va directo a RR.HH. */
  aprobacionJefe: boolean;
}

export const REGLAS_HORAS_EXTRA_DEFAULT: ReglasHorasExtra = {
  diasMes: 30,
  horasDia: 8,
  recargoExtra: 100,
  // El domingo al triple, como el acta de RR.HH. (valor hora x 3)
  recargoDescanso: 200,
  topeDiaHoras: 2,
  topeAplicaFestivos: false,
  // El sabado sin tope (2026-11-28): "Sin tope el sabado"
  topeAplicaSabado: false,
  minimoMin: 30,
  // Minuto a minuto (2026-10-20): "seria bueno que no se redondee"
  redondeoMin: 0,
  plazoDias: 30,
  soloDespuesSalida: true,
  aprobacionJefe: true,
};

export type EstadoHoraExtra = 'solicitada' | 'aprobada_jefe' | 'aprobada' | 'rechazada' | 'cancelada';

export const ESTADOS_HORA_EXTRA: Record<EstadoHoraExtra, string> = {
  solicitada: 'Pedida, espera autorización',
  aprobada_jefe: 'Autorizada por el jefe, espera a RR.HH.',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
  cancelada: 'Cancelada',
};

export const TIPOS_DIA_EXTRA: Record<TipoDiaExtra, string> = {
  laborable: 'Día laborable',
  descanso: 'Día de descanso',
  feriado: 'Feriado',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Como cuenta el dia para el recargo: feriado manda sobre descanso. */
export function tipoDiaExtra(dia: { laborable: boolean; feriado: boolean }): TipoDiaExtra {
  if (dia.feriado) return 'feriado';
  return dia.laborable ? 'laborable' : 'descanso';
}

/**
 * Por cuanto se multiplica el valor hora. En laborable y descanso lo dicen las
 * reglas; en feriado, el recargo propio del feriado (2,0 de fabrica), que ya es
 * un multiplicador y no un porcentaje.
 */
export function factorPago(
  tipo: TipoDiaExtra,
  reglas: ReglasHorasExtra,
  recargoFeriado?: number | null,
  fecha?: string,
): number {
  const descanso = round2(1 + Math.max(0, reglas.recargoDescanso) / 100);
  if (tipo === 'feriado') {
    const propio = recargoFeriado && recargoFeriado > 0 ? round2(recargoFeriado) : descanso;
    // El feriado trabajado al triple, como el domingo (2026-11-28): manda el mayor.
    return fecha && fecha >= MARCAS_EXTRA_DESDE ? Math.max(propio, descanso) : propio;
  }
  return tipo === 'laborable' ? round2(1 + Math.max(0, reglas.recargoExtra) / 100) : descanso;
}

/** El sabado de una fecha 'YYYY-MM-DD'. */
export function esSabado(fecha: string): boolean {
  return new Date(`${fecha}T00:00:00Z`).getUTCDay() === 6;
}

/**
 * El tope de horas extra de un dia, o null si no lleva (art. 50). El domingo y el
 * feriado solo si la regla lo pide; el sabado, desde MARCAS_EXTRA_DESDE, solo si
 * `topeAplicaSabado` (de fabrica no: las ferias trabajan la tarde entera).
 */
export function topeDelDia(tipo: TipoDiaExtra, reglas: ReglasHorasExtra, fecha?: string): number | null {
  if (!(reglas.topeDiaHoras > 0)) return null;
  if (tipo !== 'laborable') return reglas.topeAplicaFestivos ? reglas.topeDiaHoras : null;
  if (fecha && fecha >= MARCAS_EXTRA_DESDE && esSabado(fecha) && !reglas.topeAplicaSabado) return null;
  return reglas.topeDiaHoras;
}

/**
 * Las horas que se pueden pedir de un dia: lo que marco el reloj, con el
 * minimo, el redondeo hacia abajo y el tope del dia. `motivo` explica por que
 * quedo en cero.
 */
export function horasPedibles(
  horasMarcadas: number,
  tipo: TipoDiaExtra,
  reglas: ReglasHorasExtra,
  fecha?: string,
): { horas: number; motivo: string | null } {
  let minutos = Math.round(Math.max(0, horasMarcadas) * 60);
  if (minutos <= 0) return { horas: 0, motivo: 'Ese día no tiene horas de más' };
  if (reglas.minimoMin > 0 && minutos < reglas.minimoMin) {
    return { horas: 0, motivo: `Menos de ${reglas.minimoMin} minutos no cuentan` };
  }
  if (reglas.redondeoMin > 0) minutos = Math.floor(minutos / reglas.redondeoMin) * reglas.redondeoMin;
  let horas = minutos / 60;
  const tope = topeDelDia(tipo, reglas, fecha);
  if (tope !== null) horas = Math.min(horas, tope);
  horas = round2(horas);
  return horas > 0 ? { horas, motivo: null } : { horas: 0, motivo: 'Ese día no tiene horas de más' };
}

/**
 * Las marcas del celular que caen fuera del horario del dia (ADR-107): todas en
 * un dia sin turno, feriado o con permiso de dia entero; si no, las que quedan
 * antes de la entrada o despues de la salida por mas del minimo de las reglas
 * (unos minutos de mas no son horas extra). `horas` en 'HH:MM:SS'.
 */
export function fueraDelHorario(
  dia: { laborable: boolean; feriado: boolean; permiso: boolean; asignaciones: Array<{ rol: string; esperado: string }> },
  horas: string[],
  minimoMin: number,
): string[] {
  const entrada = dia.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
  const salida = [...dia.asignaciones].reverse().find((a) => a.rol === 'salida_jornada')?.esperado;
  if (!dia.laborable || dia.feriado || dia.permiso || !entrada || !salida) return [...horas];
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const desde = min(entrada);
  // Un turno que pasa la medianoche: la salida y lo marcado despues de las 00:00 van al dia siguiente.
  const hasta = min(salida) <= desde ? min(salida) + 1440 : min(salida);
  const margen = Math.max(0, minimoMin);
  return horas.filter((h) => {
    let m = min(h);
    if (hasta > 1440 && m < desde - margen) m += 1440;
    return m < desde - margen || m > hasta + margen;
  });
}

/**
 * Las horas de mas que dan las marcas del celular fuera del horario (ADR-107),
 * antes de las reglas. El motor no las cuenta cuando quedan sueltas (una marca a
 * las 20:45 despues de salir por el reloj, o las de un domingo sin turno), asi
 * que se cuentan aparte: en un dia sin turno, feriado o con permiso, lo que hay
 * entre las marcas del dia de a pares; en un dia con turno, desde la salida del
 * horario hasta la ultima marca de despues y, si cuenta llegar temprano, desde la
 * primera marca de antes hasta la entrada. `marcas`: todas las del dia; `fuera`:
 * las del celular fuera del horario (de fueraDelHorario). Horas en 'HH:MM:SS'.
 */
export function horasFueraDelHorario(
  dia: { laborable: boolean; feriado: boolean; permiso: boolean; asignaciones: Array<{ rol: string; esperado: string }> },
  marcas: string[],
  fuera: string[],
  soloDespuesSalida: boolean,
): number {
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5)) + Number(h.slice(6, 8) || 0) / 60;
  const entrada = dia.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
  const salida = [...dia.asignaciones].reverse().find((a) => a.rol === 'salida_jornada')?.esperado;
  if (!dia.laborable || dia.feriado || dia.permiso || !entrada || !salida) {
    const orden = [...new Set(marcas)].map(min).sort((a, b) => a - b);
    let total = 0;
    for (let i = 0; i + 1 < orden.length; i += 2) total += orden[i + 1]! - orden[i]!;
    return round2(total / 60);
  }
  const desde = min(entrada);
  const nocturno = min(salida) <= desde;
  const hasta = nocturno ? min(salida) + 1440 : min(salida);
  const enTurno = (h: string) => (nocturno && min(h) < desde ? min(h) + 1440 : min(h));
  const despues = fuera.map(enTurno).filter((m) => m > hasta);
  const antes = fuera.map(enTurno).filter((m) => m < desde);
  const tarde = despues.length ? Math.max(...despues) - hasta : 0;
  const temprano = !soloDespuesSalida && antes.length ? desde - Math.min(...antes) : 0;
  return round2((tarde + temprano) / 60);
}

/** Valor de una hora normal: sueldo / 30 / 8 de fabrica (en Bs, sin redondear). */
export function valorHora(sueldo: number, reglas: ReglasHorasExtra): number {
  if (!(sueldo > 0) || !(reglas.diasMes > 0) || !(reglas.horasDia > 0)) return 0;
  return sueldo / reglas.diasMes / reglas.horasDia;
}

/** Lo que se paga por `horas` de un dia con su factor: valor hora x factor x horas. */
export function montoHorasExtra(sueldo: number, horas: number, factor: number, reglas: ReglasHorasExtra): number {
  return round2(valorHora(sueldo, reglas) * factor * horas);
}

/**
 * Las horas como las entiende la planilla del ERP, que paga cada hora extra al
 * doble (LGT art. 55): horas x factor / 2. Asi un feriado con recargo 2,0 va
 * tal cual y uno con 3,0 va multiplicado por 1,5.
 */
export function horasPonderadasErp(horas: number, factor: number): number {
  return round2((horas * factor) / 2);
}

/** Dias entre dos fechas ISO (YYYY-MM-DD), `hasta` menos `desde`. */
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** Si un dia todavia se puede pedir: ya paso y no venció el plazo. */
export function dentroDelPlazo(fecha: string, hoy: string, reglas: ReglasHorasExtra): { ok: boolean; motivo: string | null } {
  if (fecha > hoy) return { ok: false, motivo: 'Ese día todavía no llega' };
  if (reglas.plazoDias > 0 && diasEntre(fecha, hoy) > reglas.plazoDias) {
    return { ok: false, motivo: `Venció el plazo de ${reglas.plazoDias} días para pedirlo` };
  }
  return { ok: true, motivo: null };
}

/** Deja un numero de horas en el paso de redondeo de las reglas, hacia abajo. */
export function redondearHoras(horas: number, reglas: ReglasHorasExtra): number {
  if (!(horas > 0)) return 0;
  if (reglas.redondeoMin <= 0) return round2(horas);
  const minutos = Math.floor(Math.round(horas * 60) / reglas.redondeoMin) * reglas.redondeoMin;
  return round2(minutos / 60);
}

/** Las reglas que llegan de afuera, limpias: numeros dentro de rango, lo demas de fabrica. */
export function limpiarReglasHorasExtra(x: Partial<ReglasHorasExtra> | null | undefined): ReglasHorasExtra {
  const d = REGLAS_HORAS_EXTRA_DEFAULT;
  const num = (v: unknown, def: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
  return {
    diasMes: num(x?.diasMes, d.diasMes, 1, 31),
    horasDia: num(x?.horasDia, d.horasDia, 1, 24),
    recargoExtra: num(x?.recargoExtra, d.recargoExtra, 0, 300),
    recargoDescanso: num(x?.recargoDescanso, d.recargoDescanso, 0, 300),
    topeDiaHoras: num(x?.topeDiaHoras, d.topeDiaHoras, 0, 16),
    topeAplicaFestivos: typeof x?.topeAplicaFestivos === 'boolean' ? x.topeAplicaFestivos : d.topeAplicaFestivos,
    topeAplicaSabado: typeof x?.topeAplicaSabado === 'boolean' ? x.topeAplicaSabado : d.topeAplicaSabado,
    minimoMin: num(x?.minimoMin, d.minimoMin, 0, 240),
    redondeoMin: num(x?.redondeoMin, d.redondeoMin, 0, 60),
    plazoDias: num(x?.plazoDias, d.plazoDias, 0, 365),
    soloDespuesSalida: typeof x?.soloDespuesSalida === 'boolean' ? x.soloDespuesSalida : d.soloDespuesSalida,
    aprobacionJefe: typeof x?.aprobacionJefe === 'boolean' ? x.aprobacionJefe : d.aprobacionJefe,
  };
}
