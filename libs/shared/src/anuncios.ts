/**
 * "Texto con fondo" (plan de Anuncios, fase 3): un mensaje corto sobre un
 * fondo de la marca, o sobre un color elegido. `fondo` guarda el nombre del
 * fondo de la marca o un color `#rrggbb`; `colorTexto`, el color del texto.
 * La web y la app pintan el mismo degradado por nombre.
 */
export const FONDOS_ANUNCIO = {
  azul: { nombre: 'Azul', colores: ['#0b4db5', '#2f6fdb'] },
  mar: { nombre: 'Azul y verde', colores: ['#0b4db5', '#1d8a9c', '#3fa34d'] },
  verde: { nombre: 'Verde', colores: ['#2e8b3e', '#3fa34d'] },
  noche: { nombre: 'Noche', colores: ['#101a2e', '#14285a'] },
  morado: { nombre: 'Morado', colores: ['#4a3796', '#6a4fc9'] },
  calido: { nombre: 'Cálido', colores: ['#e08a12', '#e5252a'] },
} as const;

export type FondoAnuncio = keyof typeof FONDOS_ANUNCIO;

export const NOMBRES_FONDO = Object.keys(FONDOS_ANUNCIO) as FondoAnuncio[];

/** Un fondo de la marca o un color #rrggbb. */
export const FONDO_RE = /^(#[0-9a-fA-F]{6}|azul|mar|verde|noche|morado|calido)$/;
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * El aviso del amigo invisible (ADR-142): dice donde mirar y nunca el nombre,
 * porque se ve con el celular bloqueado. El titulo es el del anuncio.
 */
export const AVISO_AMIGO_INVISIBLE = 'Mira a quién le regalas: está fijado arriba en Anuncios. Nadie más lo ve.';

/** Hasta cuanto texto cabe en el fondo: se lee de un vistazo. */
export const MAX_TEXTO_FONDO = 280;

/** El CSS del fondo: el degradado de la marca, o el color tal cual. */
export function cssFondoAnuncio(fondo: string): string {
  const f = (FONDOS_ANUNCIO as Record<string, { colores: readonly string[] }>)[fondo];
  return f ? `linear-gradient(135deg, ${f.colores.join(', ')})` : fondo;
}
