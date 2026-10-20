/**
 * Horas extra (ADR-070): lo que el motor calculo de mas en un dia se pide,
 * RRHH lo aprueba, y lo aprobado del mes viaja a la planilla del ERP.
 *
 * Las reglas son de la empresa (Configuracion -> Horas extra) y siguen la Ley
 * General del Trabajo: 8 horas por dia (art. 46), hasta 2 horas extra por dia
 * (art. 50), 100 % de recargo para las extras y para domingos y feriados
 * (art. 55). El recargo nocturno (25 a 50 %) no se modela.
 */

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
export function factorPago(tipo: TipoDiaExtra, reglas: ReglasHorasExtra, recargoFeriado?: number | null): number {
  if (tipo === 'feriado' && recargoFeriado && recargoFeriado > 0) return round2(recargoFeriado);
  const pct = tipo === 'laborable' ? reglas.recargoExtra : reglas.recargoDescanso;
  return round2(1 + Math.max(0, pct) / 100);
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
): { horas: number; motivo: string | null } {
  let minutos = Math.round(Math.max(0, horasMarcadas) * 60);
  if (minutos <= 0) return { horas: 0, motivo: 'Ese día no tiene horas de más' };
  if (reglas.minimoMin > 0 && minutos < reglas.minimoMin) {
    return { horas: 0, motivo: `Menos de ${reglas.minimoMin} minutos no cuentan` };
  }
  if (reglas.redondeoMin > 0) minutos = Math.floor(minutos / reglas.redondeoMin) * reglas.redondeoMin;
  let horas = minutos / 60;
  const conTope = reglas.topeDiaHoras > 0 && (tipo === 'laborable' || reglas.topeAplicaFestivos);
  if (conTope) horas = Math.min(horas, reglas.topeDiaHoras);
  horas = round2(horas);
  return horas > 0 ? { horas, motivo: null } : { horas: 0, motivo: 'Ese día no tiene horas de más' };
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
    minimoMin: num(x?.minimoMin, d.minimoMin, 0, 240),
    redondeoMin: num(x?.redondeoMin, d.redondeoMin, 0, 60),
    plazoDias: num(x?.plazoDias, d.plazoDias, 0, 365),
    soloDespuesSalida: typeof x?.soloDespuesSalida === 'boolean' ? x.soloDespuesSalida : d.soloDespuesSalida,
    aprobacionJefe: typeof x?.aprobacionJefe === 'boolean' ? x.aprobacionJefe : d.aprobacionJefe,
  };
}
