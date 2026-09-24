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

/** Texto blanco o navy segun que tan claro es el color de fondo. */
export function contraste(color: string | null | undefined): string {
  const hex = pleno(color).replace('#', '');
  if (hex.length !== 6) return '#ffffff';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminancia > 0.62 ? '#00123c' : '#ffffff';
}
