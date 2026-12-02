/**
 * Horarios especiales por fechas (ADR-138): RR.HH. pone a unas personas, del dia tal al
 * dia tal, otro horario (una feria: la entrada y la salida que dijo el encargado). Esos
 * dias el atraso se mide contra ese horario y lo de despues de su salida son horas extra.
 * Despues vuelve solo el horario de cada uno. Puede variar por dia (`porDia`); un dia con
 * la lista vacia es un dia que no se trabaja.
 */
export interface BloqueEspecial {
  /** 'HH:MM' */
  inicio: string;
  fin: string;
}

export interface HorarioEspecial {
  /** El numero de la app, o el del ERP. */
  id: number | string;
  origen?: 'app' | 'erp';
  /** YYYY-MM-DD, los dos incluidos. */
  desde: string;
  hasta: string;
  motivo: string;
  /** El horario de todos los dias del rango (uno o dos bloques: con almuerzo). */
  bloques: BloqueEspecial[];
  /** El de un dia que es distinto; [] = ese dia no se trabaja. */
  porDia: Record<string, BloqueEspecial[]>;
  empleadoIds: number[];
}

/**
 * El horario especial de esa persona ese dia, si tiene: el que se puso despues gana (el de
 * id mayor; los del ERP despues de los de la app). Devuelve los bloques de ese dia.
 */
export function horarioEspecialDelDia(
  lista: readonly HorarioEspecial[],
  fecha: string,
  empleadoId: number,
): { especial: HorarioEspecial; bloques: BloqueEspecial[] } | null {
  let mejor: HorarioEspecial | null = null;
  const orden = (h: HorarioEspecial) => (h.origen === 'erp' ? 1 : 0);
  for (const h of lista) {
    if (h.desde > fecha || h.hasta < fecha || !h.empleadoIds.includes(empleadoId)) continue;
    if (!mejor || orden(h) > orden(mejor) || (orden(h) === orden(mejor) && String(h.id).localeCompare(String(mejor.id), undefined, { numeric: true }) > 0)) mejor = h;
  }
  if (!mejor) return null;
  return { especial: mejor, bloques: fecha in mejor.porDia ? mejor.porDia[fecha]! : mejor.bloques };
}

/** Uno o dos bloques en orden, cada uno de inicio a fin, sin pisarse. Devuelve el error o null. */
export function revisarBloques(bloques: readonly BloqueEspecial[]): string | null {
  const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (bloques.length > 2) return 'Hasta dos tramos por día (con el almuerzo en medio)';
  for (const b of bloques) {
    if (!HORA.test(b.inicio) || !HORA.test(b.fin)) return 'Las horas van como HH:MM';
    if (b.fin <= b.inicio) return `De ${b.inicio} a ${b.fin}: la salida va después de la entrada`;
  }
  if (bloques.length === 2 && bloques[1]!.inicio < bloques[0]!.fin) return 'La vuelta del almuerzo va después de la salida al almuerzo';
  return null;
}
