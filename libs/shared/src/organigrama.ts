/**
 * Niveles organizacionales del organigrama (como el oficial de Gemmatex:
 * gobierno, estrategico, tactico, operativo). Cada cargo del catalogo puede
 * llevar uno; el organigrama lo muestra en la caja del cargo.
 */
export const NIVELES_ORGANIZACIONALES = [
  { clave: 'gobierno', nivel: 1, label: 'Gobierno y alta direccion' },
  { clave: 'estrategico', nivel: 2, label: 'Estrategico' },
  { clave: 'tactico_gestion', nivel: 3, label: 'Tactico de gestion' },
  { clave: 'tactico_coordinacion', nivel: 3, label: 'Tactico de coordinacion' },
  { clave: 'operativo_supervision', nivel: 4, label: 'Operativo de supervision' },
  { clave: 'operativo_ejecucion', nivel: 4, label: 'Operativo de ejecucion' },
] as const;

export type NivelOrganizacional = (typeof NIVELES_ORGANIZACIONALES)[number]['clave'];

export function esNivelOrganizacional(x: unknown): x is NivelOrganizacional {
  return typeof x === 'string' && NIVELES_ORGANIZACIONALES.some((n) => n.clave === x);
}

export function etiquetaNivel(clave: string | null | undefined): string | null {
  const n = NIVELES_ORGANIZACIONALES.find((x) => x.clave === clave);
  return n ? `Nivel ${n.nivel} · ${n.label}` : null;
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
