import type { ReglasDia } from './tipos';

/**
 * Un dia o unos dias con tolerancia que pone RR.HH. (ADR-134): un paro, una marcha.
 * Va encima de la tolerancia de siempre (la de la app o la del ERP): llegar tarde,
 * salir temprano o volver tarde del almuerzo no cuenta hasta `minutos`; sin minutos,
 * nada de eso cuenta en todo el dia. Faltar sigue siendo falta.
 */
export interface ToleranciaDia {
  /** El numero de la app, o el del ERP ('TD-00001'). */
  id: number | string;
  /** Donde la puso RR.HH.: en la app (/tolerancias) o en el ERP. */
  origen?: 'app' | 'erp';
  /** YYYY-MM-DD */
  desde: string;
  hasta: string;
  motivo: string;
  /** null = todo el dia sin atrasos */
  minutos: number | null;
  /** Vacias las dos = toda la empresa; si no, la gente de esas sucursales y esas personas. */
  sucursalIds: number[];
  empleadoIds: number[];
}

/** Lo que se le perdona a quien tiene "todo el dia sin atrasos": el dia entero. */
export const TODO_EL_DIA_MIN = 24 * 60;

/** Si esa tolerancia alcanza a esa persona (sin mirar la fecha). */
export function alcanzaA(t: Pick<ToleranciaDia, 'sucursalIds' | 'empleadoIds'>, empleadoId: number, sucursalId: number | null): boolean {
  if (t.sucursalIds.length === 0 && t.empleadoIds.length === 0) return true;
  return t.empleadoIds.includes(empleadoId) || (sucursalId !== null && t.sucursalIds.includes(sucursalId));
}

/**
 * La tolerancia de ese dia para esa persona. Si hay varias, gana la que da mas:
 * la de todo el dia, si no la de mas minutos.
 */
export function toleranciaDelDia(
  lista: readonly ToleranciaDia[],
  fecha: string,
  empleadoId: number,
  sucursalId: number | null,
): ToleranciaDia | null {
  let mejor: ToleranciaDia | null = null;
  for (const t of lista) {
    if (t.desde > fecha || t.hasta < fecha || !alcanzaA(t, empleadoId, sucursalId)) continue;
    if (!mejor || (t.minutos ?? TODO_EL_DIA_MIN) > (mejor.minutos ?? TODO_EL_DIA_MIN)) mejor = t;
  }
  return mejor;
}

/** Las reglas del dia con esa tolerancia encima: nunca menos que la de siempre. */
export function conToleranciaDia(reglas: ReglasDia, t: Pick<ToleranciaDia, 'minutos'> | null): ReglasDia {
  if (!t) return reglas;
  const min = t.minutos ?? TODO_EL_DIA_MIN;
  return {
    ...reglas,
    toleranciaEntradaMin: Math.max(reglas.toleranciaEntradaMin, min),
    toleranciaAlmuerzoMin: Math.max(reglas.toleranciaAlmuerzoMin, min),
  };
}
