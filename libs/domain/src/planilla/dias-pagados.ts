/**
 * Los días sin goce de un mes, contados como la planilla del ERP: sobre un mes
 * de 30 (ADR-068, acordado con la app de RRHH del ERP).
 *
 * - Se juntan todos los días del mes que caen en algún permiso, sin contar dos
 *   veces los que se solapan.
 * - El día 31 no cuenta.
 * - Si lo sin goce llega al último día de un mes corto (febrero), se completa
 *   hasta el 30.
 * - Un mes entero sin goce son 30 días.
 * - Un permiso de medio día vale 0,5 (si el mismo día no está ya entero).
 */

export const DIAS_MES_COMERCIAL = 30;

export interface PeriodoSinGoce {
  /** YYYY-MM-DD */
  desde: string;
  /** YYYY-MM-DD */
  hasta: string;
  medioDia?: boolean;
}

/** Días sin goce del mes (YYYY-MM) en la cuenta del mes de 30. */
export function diasSinGoceMes30(periodos: readonly PeriodoSinGoce[], mes: string): number {
  const [y, m] = mes.split('-').map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const peso = new Map<number, number>();
  for (const p of periodos) {
    const desde = p.desde.slice(0, 7) < mes ? 1 : p.desde.slice(0, 7) > mes ? null : Number(p.desde.slice(8, 10));
    const hasta = p.hasta.slice(0, 7) > mes ? ultimo : p.hasta.slice(0, 7) < mes ? null : Number(p.hasta.slice(8, 10));
    if (desde === null || hasta === null || desde > hasta) continue;
    const valor = p.medioDia && desde === hasta ? 0.5 : 1;
    for (let d = desde; d <= hasta; d++) peso.set(d, Math.max(peso.get(d) ?? 0, valor));
  }
  let total = 0;
  for (const [d, v] of peso) if (d <= DIAS_MES_COMERCIAL) total += v;
  // Un mes corto que termina sin goce se completa hasta el 30.
  if (ultimo < DIAS_MES_COMERCIAL && peso.get(ultimo) === 1) total += DIAS_MES_COMERCIAL - ultimo;
  return Math.min(DIAS_MES_COMERCIAL, total);
}

/** Los días que paga la planilla del mes de 30, restados los sin goce. */
export function diasPagadosMes30(periodos: readonly PeriodoSinGoce[], mes: string): number {
  return DIAS_MES_COMERCIAL - diasSinGoceMes30(periodos, mes);
}
