/** Roles del sistema (doc 02 § 3). El orden es de menor a mayor privilegio. */
export const ROLES = ['trabajador', 'jefe_area', 'rrhh', 'admin'] as const;
export type Rol = (typeof ROLES)[number];

export const ROL_LABEL: Record<Rol, string> = {
  trabajador: 'Trabajador',
  jefe_area: 'Jefe de area',
  rrhh: 'RR.HH.',
  admin: 'Administrador',
};

/** true si `rol` tiene al menos el nivel de `minimo` */
export function rolAlMenos(rol: Rol, minimo: Rol): boolean {
  return ROLES.indexOf(rol) >= ROLES.indexOf(minimo);
}
