/**
 * Adelantos de sueldo (fase 7b, ADR-059): cuanto puede pedir una persona y
 * cuanto debe. Lo que debe nunca pasa del tope del finiquito (ADR-058): el
 * menor entre 3 sueldos y lo que la empresa le pagaria si renuncia hoy. Asi,
 * si se va, la deuda se descuenta del finiquito y la empresa no pierde.
 */

export interface ReglasAdelanto {
  /** Desde cuantos dias de trabajo puede pedir (los mismos de la indemnizacion). */
  diasMinimos: number;
  /** Cuantas boletas se promedian para el sueldo base. */
  boletasPromedio: number;
}

export const REGLAS_ADELANTO: ReglasAdelanto = { diasMinimos: 90, boletasPromedio: 3 };

export type EstadoAdelanto = 'solicitado' | 'aprobado' | 'pagado' | 'descontado' | 'rechazado' | 'cancelado' | 'anulado';

export const ESTADOS_ADELANTO: Record<EstadoAdelanto, string> = {
  solicitado: 'Pedido, espera a RRHH',
  aprobado: 'Aprobado, falta pagar',
  pagado: 'Pagado, falta descontar',
  descontado: 'Descontado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
  anulado: 'Anulado en el ERP',
};

/** Los que cuentan como deuda: ya aprobados y sin descontar del todo. */
export const ESTADOS_CON_DEUDA: readonly EstadoAdelanto[] = ['aprobado', 'pagado'];

const centavos = (n: number) => Math.round(n * 100 + Number.EPSILON * Math.sign(n)) / 100;
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
const sumarDias = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/**
 * El sueldo base del tope y del finiquito: el promedio de las ultimas 3
 * boletas (lo que usa la ley para el finiquito). Mientras el ERP no tenga 3
 * boletas, el sueldo actual. `boletas`: total ganado de cada una, de la mas
 * nueva a la mas vieja.
 */
export function sueldoBase(
  boletas: readonly number[],
  actual: number | null,
  n = REGLAS_ADELANTO.boletasPromedio,
): { sueldo: number | null; base: 'boletas' | 'actual' } {
  const ultimas = boletas.filter((b) => b > 0).slice(0, n);
  if (ultimas.length >= n) return { sueldo: centavos(ultimas.reduce((s, b) => s + b, 0) / n), base: 'boletas' };
  return { sueldo: actual && actual > 0 ? actual : null, base: 'actual' };
}

export interface AdelantoParaDeuda {
  estado: EstadoAdelanto;
  monto: number;
  /** Lo ya descontado del sueldo o devuelto. */
  devuelto: number;
}

/**
 * Lo que debe (aprobado o pagado, menos lo ya descontado) y lo que esta en
 * tramite (pedido, todavia sin aprobar). Las dos cosas cuentan para el tope:
 * si no, dos pedidos a la vez podrian pasarlo.
 */
export function deudaAdelantos(lista: readonly AdelantoParaDeuda[]): { debe: number; enTramite: number } {
  let debe = 0;
  let enTramite = 0;
  for (const a of lista) {
    if (ESTADOS_CON_DEUDA.includes(a.estado)) debe += Math.max(0, a.monto - a.devuelto);
    else if (a.estado === 'solicitado') enTramite += a.monto;
  }
  return { debe: centavos(debe), enTramite: centavos(enTramite) };
}

export type MotivoSinAdelanto = 'sin_ingreso' | 'antiguedad' | 'sin_sueldo' | 'sin_saldo';

export const MOTIVOS_SIN_ADELANTO: Record<MotivoSinAdelanto, string> = {
  sin_ingreso: 'Tu ficha no tiene fecha de ingreso: la tiene que cargar RRHH',
  antiguedad: 'Se puede pedir desde los 90 días de trabajo',
  sin_sueldo: 'No hay sueldo cargado en el ERP: lo tiene que cargar RRHH',
  sin_saldo: 'Ya llegaste al tope: lo que debes y lo que pediste suman lo máximo que se puede deber',
};

export interface EntradaLimite {
  fechaIngreso: string | null;
  hoy: string;
  sueldo: number;
  /** El tope del finiquito estimado (ADR-058). */
  tope: number;
  debe: number;
  enTramite: number;
  reglas?: Partial<ReglasAdelanto>;
}

export interface LimiteAdelanto {
  tope: number;
  debe: number;
  enTramite: number;
  /** Lo que todavia puede pedir: el tope menos lo que debe y lo que esta en tramite. */
  disponible: number;
  puede: boolean;
  motivo: MotivoSinAdelanto | null;
  /** Con poca antiguedad: desde que dia puede pedir. */
  desde: string | null;
}

export function limiteAdelanto(e: EntradaLimite): LimiteAdelanto {
  const r = { ...REGLAS_ADELANTO, ...e.reglas };
  const disponible = Math.max(0, centavos(e.tope - e.debe - e.enTramite));
  const base = { tope: e.tope, debe: e.debe, enTramite: e.enTramite, disponible, desde: null };
  if (!e.fechaIngreso) return { ...base, disponible: 0, puede: false, motivo: 'sin_ingreso' };
  if (diasEntre(e.fechaIngreso, e.hoy) < r.diasMinimos) {
    return { ...base, disponible: 0, puede: false, motivo: 'antiguedad', desde: sumarDias(e.fechaIngreso, r.diasMinimos) };
  }
  if (!(e.sueldo > 0)) return { ...base, disponible: 0, puede: false, motivo: 'sin_sueldo' };
  if (disponible <= 0) return { ...base, puede: false, motivo: 'sin_saldo' };
  return { ...base, puede: true, motivo: null };
}

/** Un pedido entra si no pasa lo disponible (al centavo). */
export function dentroDelLimite(monto: number, limite: Pick<LimiteAdelanto, 'puede' | 'disponible'>): boolean {
  return limite.puede && monto > 0 && centavos(monto) <= limite.disponible;
}
