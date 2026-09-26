/**
 * Formato unico de las tarjetas del tablon (ADR-034): todas en un marco 16:9.
 * Con foto, la foto llena el marco segun el encuadre que eligio quien
 * publico; sin foto, el texto ocupa ese mismo marco (primera linea grande y
 * el resto que se desvanece), como el tablon de Bizneo.
 */

export interface Encuadre {
  /** Punto de la foto que queda a la vista, en % (50/50 = centro). */
  x: number;
  y: number;
  /** Acercamiento: 1 = sin zoom, hasta 3. */
  zoom: number;
}

export const CENTRADO: Encuadre = { x: 50, y: 50, zoom: 1 };

/** Estilo de la <img> dentro del marco: llena el marco y respeta el encuadre. */
export function estiloEncuadre(e?: Encuadre | null): Record<string, string> {
  const v = e ?? CENTRADO;
  return {
    'object-fit': 'cover',
    'object-position': `${v.x}% ${v.y}%`,
    transform: `scale(${v.zoom})`,
    'transform-origin': `${v.x}% ${v.y}%`,
  };
}

/**
 * El texto de un anuncio sin foto, para el marco: la primera linea va grande
 * (si es corta) y el resto debajo. Un texto corto de una sola linea va todo
 * grande y centrado.
 */
export function partesTexto(cuerpo: string): { lead: string | null; resto: string; corto: boolean } {
  const limpio = cuerpo.trim();
  const salto = limpio.indexOf('\n');
  if (salto === -1) {
    const corto = limpio.length <= 140;
    return corto ? { lead: limpio, resto: '', corto: true } : { lead: null, resto: limpio, corto: false };
  }
  const primera = limpio.slice(0, salto).trim();
  const resto = limpio.slice(salto + 1).trim();
  return primera.length <= 90 ? { lead: primera, resto, corto: false } : { lead: null, resto: limpio, corto: false };
}
