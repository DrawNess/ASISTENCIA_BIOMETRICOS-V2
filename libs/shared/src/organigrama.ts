/**
 * Niveles organizacionales del organigrama, como el oficial de Gemmatex (v13,
 * 2026-10-29): Gobierno (accionistas y directorio, sin numero) y del 1 al 5.
 * Cada cargo del catalogo puede llevar uno; el organigrama lo muestra en la
 * caja del cargo.
 */
export const NIVELES_ORGANIZACIONALES = [
  { clave: 'gobierno', nivel: null, label: 'Gobierno' },
  { clave: 'gerencia', nivel: 1, label: 'Gerencia General' },
  { clave: 'estrategico', nivel: 2, label: 'Jefaturas de área' },
  { clave: 'tactico', nivel: 3, label: 'Jefes y encargados de unidad' },
  { clave: 'coordinacion', nivel: 4, label: 'Coordinadores y especialistas' },
  { clave: 'operativo_ejecucion', nivel: 5, label: 'Ejecución y atención' },
] as const;

export type NivelOrganizacional = (typeof NIVELES_ORGANIZACIONALES)[number]['clave'];

/** Los niveles del organigrama v12, guardados en catalogos viejos: su lugar en el v13. */
const NIVELES_ANTERIORES: Record<string, NivelOrganizacional> = {
  tactico_gestion: 'tactico',
  tactico_coordinacion: 'tactico',
  operativo_supervision: 'tactico',
};

export function esNivelOrganizacional(x: unknown): x is NivelOrganizacional {
  return typeof x === 'string' && NIVELES_ORGANIZACIONALES.some((n) => n.clave === x);
}

/** El nivel de un cargo guardado, con los del v12 pasados al v13; null si no es ninguno. */
export function nivelOrganizacional(x: unknown): NivelOrganizacional | null {
  if (esNivelOrganizacional(x)) return x;
  return typeof x === 'string' ? (NIVELES_ANTERIORES[x] ?? null) : null;
}

export function etiquetaNivel(clave: string | null | undefined): string | null {
  const n = NIVELES_ORGANIZACIONALES.find((x) => x.clave === nivelOrganizacional(clave));
  if (!n) return null;
  return n.nivel === null ? n.label : `Nivel ${n.nivel} · ${n.label}`;
}

/**
 * Como se relaciona un cargo con el que tiene arriba: linea jerarquica
 * (dependencia), staff por proyecto o asesoria externa. Las dos ultimas se
 * dibujan punteadas y no entran en la cadena de jefes directos.
 */
export const RELACIONES_CARGO = [
  { clave: 'jerarquica', label: 'Dependencia jerarquica' },
  { clave: 'staff', label: 'Staff por proyecto' },
  { clave: 'externa', label: 'Asesoria externa' },
] as const;

export type RelacionCargo = (typeof RELACIONES_CARGO)[number]['clave'];

export function esRelacionCargo(x: unknown): x is RelacionCargo {
  return typeof x === 'string' && RELACIONES_CARGO.some((r) => r.clave === x);
}
