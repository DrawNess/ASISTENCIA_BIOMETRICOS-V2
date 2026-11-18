/**
 * Omision de marca y reincidencia en atrasos (reglamento, Art. 45 III, 46 V y 47), como
 * ALERTA (decision del usuario del 2026-11-17: «no debe ser rigido, sino como alerta», con
 * la opcion de no descontar). Las escalas vienen del ERP (`omission_scale`, `late_repeat`)
 * o, sin el, las del reglamento que trae la app.
 *
 * - Omision: un dia laborable, sin permiso, en que la persona marco algo pero le falta al
 *   menos una de las marcas que su horario espera. Un dia sin ninguna marca es inasistencia.
 * - Reincidencia: los meses en que los atrasos acumulados llegan al ultimo tramo de la escala.
 */
import { ESCALA_ATRASOS, type DiaParaSancion, type TramoAtraso } from './sanciones';

export interface EscalonReincidencia {
  /** Desde cuantas veces (dias con omision, o meses) rige. */
  veces: number;
  /** Dias de remuneracion; 0 con destitucion. */
  dias: number;
  articulo: string | null;
  /** Causal de destitucion (con proceso interno). */
  destitucion: boolean;
}

export const ESCALA_OMISIONES: EscalonReincidencia[] = [
  { veces: 2, dias: 0.5, articulo: 'Art. 45 III', destitucion: false },
  { veces: 3, dias: 2, articulo: 'Art. 46 V', destitucion: false },
  { veces: 4, dias: 0, articulo: 'Art. 47', destitucion: true },
];

export const ESCALA_REINCIDENCIA: EscalonReincidencia[] = [
  { veces: 2, dias: 6, articulo: 'Art. 46 V', destitucion: false },
  { veces: 3, dias: 0, articulo: 'Art. 47', destitucion: true },
];

/** El escalon que corresponde a esa cantidad: el mas alto alcanzado, o null. */
export function escalonDe(veces: number, escala: EscalonReincidencia[]): EscalonReincidencia | null {
  return [...escala].sort((a, b) => b.veces - a.veces).find((e) => veces >= e.veces) ?? null;
}

/** Lee una escala del ERP (`[{times, days, article, dismissal}]`); null si no viene o esta mal. */
export function escalaDeErp(v: unknown): EscalonReincidencia[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const escala: EscalonReincidencia[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') return null;
    const o = x as Record<string, unknown>;
    const veces = Number(o.times);
    const dias = Number(o.days ?? 0);
    if (!Number.isFinite(veces) || veces < 1 || !Number.isFinite(dias) || dias < 0) return null;
    escala.push({
      veces,
      dias,
      articulo: typeof o.article === 'string' && o.article.trim() ? o.article.trim() : null,
      destitucion: o.dismissal === true || o.dismissal === 1 || o.dismissal === '1',
    });
  }
  return escala.sort((a, b) => a.veces - b.veces);
}

export interface DiaParaOmision extends DiaParaSancion {
  /** Cuantas de las marcas que espera su horario no estan. */
  marcasFaltantes: number;
}

/** Los dias del mes con omision de marca. */
export function diasConOmision(dias: DiaParaOmision[]): string[] {
  return dias
    .filter((d) => d.laborable && !d.feriado && !d.justificado && !d.sinDatosDelEquipo && d.nMarcas > 0 && d.marcasFaltantes > 0)
    .map((d) => d.fecha);
}

/** Si los atrasos de un mes llegan al ultimo tramo de la escala (mas de 120 minutos en la del reglamento). */
export function llegaAlUltimoTramo(minutos: number, escala: TramoAtraso[] = ESCALA_ATRASOS): boolean {
  const orden = [...escala].sort((a, b) => a.hasta - b.hasta);
  const anterior = orden.length > 1 ? orden[orden.length - 2]!.hasta : 0;
  return minutos > anterior;
}

export interface AlertaReincidencia {
  /** Dias (omision) o meses 'AAAA-MM' (reincidencia) que cuentan. */
  cuentan: string[];
  escalon: EscalonReincidencia | null;
}

export function alertaOmisiones(dias: DiaParaOmision[], escala: EscalonReincidencia[] = ESCALA_OMISIONES): AlertaReincidencia {
  const cuentan = diasConOmision(dias);
  return { cuentan, escalon: escalonDe(cuentan.length, escala) };
}

/** `minutosPorMes`: los atrasos acumulados de cada mes del año, hasta el mes que se mira. */
export function alertaReincidencia(
  minutosPorMes: Record<string, number>,
  escalaAtrasos: TramoAtraso[] = ESCALA_ATRASOS,
  escala: EscalonReincidencia[] = ESCALA_REINCIDENCIA,
): AlertaReincidencia {
  const cuentan = Object.entries(minutosPorMes)
    .filter(([, m]) => llegaAlUltimoTramo(m, escalaAtrasos))
    .map(([mes]) => mes)
    .sort();
  return { cuentan, escalon: escalonDe(cuentan.length, escala) };
}
