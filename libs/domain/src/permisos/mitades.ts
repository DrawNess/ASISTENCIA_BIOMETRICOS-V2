/**
 * Dos medios dias el mismo dia (decision del usuario del 2026-11-20): la manana
 * de una cosa y la tarde de otra, por ejemplo el medio dia de cumpleanos por la
 * manana y un permiso por la tarde (con o sin goce, lo decide RR.HH.). Cada uno
 * sigue su camino y entre los dos cubren el dia entero.
 *
 * Fechas ISO (YYYY-MM-DD).
 */

export type MitadDelDia = 'manana' | 'tarde';

/** Lo que hace falta de un permiso para ver si choca con otro el mismo dia. */
export interface PermisoDelDiaLite {
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  mitad: string | null;
  horaDesde?: string | null;
}

const NOMBRE_MITAD: Record<MitadDelDia, string> = { manana: 'la mañana', tarde: 'la tarde' };

function esMitad(m: string | null): m is MitadDelDia {
  return m === 'manana' || m === 'tarde';
}

/** Un medio dia de un solo dia, con su mitad dicha. */
function medioDiaConMitad(p: PermisoDelDiaLite): boolean {
  return p.medioDia && !p.horaDesde && p.fechaDesde === p.fechaHasta && esMitad(p.mitad);
}

/** Si `a` y `b` son la manana y la tarde del mismo dia. */
export function sonLasDosMitades(a: PermisoDelDiaLite, b: PermisoDelDiaLite): boolean {
  return medioDiaConMitad(a) && medioDiaConMitad(b) && a.fechaDesde === b.fechaDesde && a.mitad !== b.mitad;
}

/**
 * Por que `nuevo` no puede ir con los permisos vigentes o en tramite que ya
 * tocan sus fechas (`otros`), o null si puede: solo la otra mitad del mismo
 * dia, y no en un dia corto (el sabado ya es medio dia, ADR-129).
 * `persona`: quien lo pide para si ("tienes"); RR.HH. por otra persona ("tiene").
 */
export function frenoMismoDia(input: {
  nuevo: PermisoDelDiaLite;
  otros: readonly PermisoDelDiaLite[];
  diaCorto: boolean;
  persona: boolean;
}): string | null {
  const { nuevo, otros, diaCorto, persona } = input;
  if (otros.length === 0) return null;
  const generico = 'Ya existe un permiso vigente o en trámite para esas fechas.';
  const otro = otros[0]!;
  const tienes = persona ? 'tienes' : 'tiene';
  if (otros.length === 2 && sonLasDosMitades(otros[0]!, otros[1]!)) {
    return `Ese día ya ${tienes} medio día por la mañana y otro por la tarde.`;
  }
  if (otros.length > 1 || !otro.medioDia || otro.horaDesde || otro.fechaDesde !== otro.fechaHasta) return generico;
  if (diaCorto) return `Ese día ya ${tienes} un permiso y su horario ya es de medio día: no queda otra mitad.`;
  if (!esMitad(otro.mitad)) {
    return `Ese día ya ${tienes} medio día sin decir si es la mañana o la tarde: RR.HH. tiene que corregirlo antes de pedir la otra mitad.`;
  }
  const falta: MitadDelDia = otro.mitad === 'manana' ? 'tarde' : 'manana';
  if (!medioDiaConMitad(nuevo) || nuevo.fechaDesde !== otro.fechaDesde || nuevo.mitad === otro.mitad) {
    return `Ese día ya ${tienes} medio día por ${NOMBRE_MITAD[otro.mitad]}: se puede pedir medio día por ${NOMBRE_MITAD[falta]}.`;
  }
  return null;
}
