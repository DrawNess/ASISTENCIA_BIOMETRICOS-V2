/** Color de respaldo cuando el area no tiene uno. */
export const COLOR_SIN_AREA = '#d8dee4';

/**
 * Un tono suave del color del area, para fondos: el mismo color mezclado con
 * blanco. Asi cada bloque se distingue por su area sin gritar.
 */
export function suave(color: string | null | undefined, porcentaje = 14): string {
  return `color-mix(in srgb, ${color ?? COLOR_SIN_AREA} ${porcentaje}%, white)`;
}

/** El color pleno del area (o el de respaldo), para bordes y textos. */
export function pleno(color: string | null | undefined): string {
  return color ?? COLOR_SIN_AREA;
}
