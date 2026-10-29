/**
 * Lo que dura un permiso (ADR-096): dias enteros, medio dia (la manana o la
 * tarde) o unas horas dentro de un solo dia. Los textos son los mismos en la
 * API (agenda, calendario) y en la web.
 */

/** La mitad del dia de un medio dia. Los de antes de ADR-096 no la tienen. */
export type MitadPermiso = 'manana' | 'tarde';

export interface DuracionPermiso {
  medioDia: boolean;
  mitad?: string | null;
  horaDesde?: string | null;
  horaHasta?: string | null;
  /** Los minutos del horario que cubre un permiso por horas. */
  minutos?: number | null;
}

/** "2 h 30 min", "45 min", "3 h". */
export function textoHoras(minutos: number): string {
  const m = Math.round(minutos);
  const h = Math.floor(m / 60);
  const resto = m % 60;
  if (!h) return `${resto} min`;
  return resto ? `${h} h ${resto} min` : `${h} h`;
}

/** Si es un permiso por horas. */
export function esPorHoras(p: DuracionPermiso): boolean {
  return !!p.horaDesde && !!p.horaHasta;
}

/**
 * Lo que dura, para agregar a las fechas: "de 16:00 a 18:30", "medio día por
 * la tarde", "medio día", o vacío si son días enteros.
 */
export function textoDuracion(p: DuracionPermiso): string {
  if (esPorHoras(p)) return `de ${p.horaDesde} a ${p.horaHasta}`;
  if (!p.medioDia) return '';
  if (p.mitad === 'manana') return 'medio día por la mañana';
  if (p.mitad === 'tarde') return 'medio día por la tarde';
  return 'medio día';
}
