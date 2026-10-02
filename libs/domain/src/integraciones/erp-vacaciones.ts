/**
 * Saldo de vacaciones al ERP como cuenta corriente (fase 4b, ADR-056).
 *
 * El saldo lo calcula la app (ley boliviana, ADR-022). El ERP solo lo
 * refleja: cada persona del ERP tiene UNA asignacion de "Vacación" (Leave
 * Allocation) desde su fecha de ingreso, con los dias ganados mas los ajustes
 * de RRHH. Las licencias que ya manda la fase 4a la consumen, asi el saldo
 * del ERP (asignado - tomado) es el de la app. El ERP no calcula nada: sin
 * politicas de licencia ni acumulacion propia.
 *
 * El ERP no deja dos asignaciones del mismo tipo que se pisen ni mas de un
 * ajuste por asignacion, pero si cambiar los dias de una asignacion ya
 * confirmada: por eso es una sola, y se actualiza.
 */

/** Hasta cuando vale la asignacion: la cuenta corriente no se corta por gestion. */
export const HASTA_ASIGNACION_ERP = '2099-12-31';

/** El tipo de licencia de las vacaciones en el ERP (lo crea la fase 4a). */
export const TIPO_VACACION_ERP = 'Vacación';

/** Lo que la app calcula de una ficha vinculada a la persona del ERP. */
export interface FichaVacacionErp {
  empleadoId: number;
  fechaIngreso: string | null;
  /** Dias ganados en gestiones cerradas. */
  ganados: number;
  /** Suma con signo de los ajustes de RRHH de esta ficha. */
  ajustes: number;
  /** Dias consumidos por permisos de esta ficha (vacacion y a cuenta). */
  tomados: number;
}

export type ProblemaVacacionErp = 'sin_fecha_ingreso' | 'fechas_distintas' | 'negativa';

export const PROBLEMAS_VACACION_ERP: Record<ProblemaVacacionErp, string> = {
  sin_fecha_ingreso: 'La ficha no tiene fecha de ingreso: no se puede calcular el saldo',
  fechas_distintas: 'Sus fichas tienen distinta fecha de ingreso: hay que dejar una sola',
  negativa: 'Los ajustes restan más de lo ganado: el ERP no acepta una asignación negativa',
};

export interface AsignacionVacacionErp {
  /** Fecha de ingreso: desde cuando vale la asignacion. */
  desde: string;
  /** Dias de la asignacion: ganados + ajustes. */
  dias: number;
  ganados: number;
  ajustes: number;
  /** Lo que la app descuenta por permisos (la fase 4a lo manda como licencias). */
  tomados: number;
  /** Saldo de la persona en la app: dias - tomados. Es el que tiene que mostrar el ERP. */
  saldo: number;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/**
 * La asignacion que tiene que tener una persona del ERP, a partir de sus
 * fichas en la app. Varias fichas de la misma persona (una por sucursal)
 * comparten la fecha de ingreso, asi que lo ganado se cuenta una vez; los
 * ajustes y lo tomado se suman.
 *
 * - `asignacion: null, problema: null`: todavia no hay nada que mandar
 *   (no cumplio su primer anio y no tiene ajustes).
 * - con `problema`: no se manda; RRHH tiene que mirarlo.
 */
export function asignacionVacacionErp(fichas: FichaVacacionErp[]): {
  asignacion: AsignacionVacacionErp | null;
  problema: ProblemaVacacionErp | null;
} {
  const fechas = [...new Set(fichas.map((f) => f.fechaIngreso).filter((f): f is string => !!f))];
  if (fechas.length === 0) return { asignacion: null, problema: 'sin_fecha_ingreso' };
  if (fechas.length > 1) return { asignacion: null, problema: 'fechas_distintas' };
  const conFecha = fichas.filter((f) => f.fechaIngreso === fechas[0]);
  const ganados = Math.max(...conFecha.map((f) => f.ganados));
  const ajustes = redondear(fichas.reduce((s, f) => s + f.ajustes, 0));
  const tomados = redondear(fichas.reduce((s, f) => s + f.tomados, 0));
  const dias = redondear(ganados + ajustes);
  if (dias < 0) return { asignacion: null, problema: 'negativa' };
  if (dias === 0) return { asignacion: null, problema: null };
  return {
    asignacion: { desde: fechas[0]!, dias, ganados, ajustes, tomados, saldo: redondear(dias - tomados) },
    problema: null,
  };
}

/** Lo que define a la asignacion mandada: si cambia, se actualiza en el ERP. */
export function huellaAsignacion(a: Pick<AsignacionVacacionErp, 'desde' | 'dias'>): string {
  return `${a.desde}|${a.dias}`;
}

/**
 * Una persona dada de baja en el ERP (Left o Inactive): su asignacion ya no
 * se toca. Queda el saldo a la fecha de salida; un aniversario posterior no
 * suma dias.
 */
export function deBajaEnErp(status: string | null | undefined): boolean {
  return status === 'Left' || status === 'Inactive';
}
