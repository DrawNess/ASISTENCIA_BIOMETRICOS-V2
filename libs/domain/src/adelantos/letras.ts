/**
 * Un monto en letras, como va en un recibo: "DOS MIL 00/100 BOLIVIANOS"
 * (ADR-068, el recibo del anticipo que firma el trabajador). Hasta 999 millones.
 */

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const DIEZ_A_VEINTINUEVE = [
  'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** 0 a 999. */
function hastaMil(n: number): string {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CENTENAS[c]!);
  if (resto >= 30) partes.push(DECENAS[Math.floor(resto / 10)]! + (resto % 10 ? ` y ${UNIDADES[resto % 10]}` : ''));
  else if (resto >= 10) partes.push(DIEZ_A_VEINTINUEVE[resto - 10]!);
  else if (resto || !c) partes.push(UNIDADES[resto]!);
  return partes.join(' ');
}

/** "uno" y "veintiuno" se acortan delante de "mil" y "millones": "veintiún mil". */
const corto = (s: string) => s.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');

/** Un entero en palabras, en minuscula: 21000 -> "veintiún mil". */
export function enteroEnLetras(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError('Fuera de rango');
  if (n === 0) return 'cero';
  const millones = Math.floor(n / 1_000_000);
  const miles = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (millones === 1) partes.push('un millón');
  else if (millones) partes.push(`${corto(hastaMil(millones))} millones`);
  if (miles === 1) partes.push('mil');
  else if (miles) partes.push(`${corto(hastaMil(miles))} mil`);
  if (resto) partes.push(hastaMil(resto));
  return partes.join(' ');
}

/** 2000 -> "DOS MIL 00/100 BOLIVIANOS"; 1234.5 -> "MIL DOSCIENTOS TREINTA Y CUATRO 50/100 BOLIVIANOS". */
export function montoEnLetras(monto: number): string {
  const centavos = Math.round(monto * 100);
  const entero = Math.floor(centavos / 100);
  const resto = String(centavos % 100).padStart(2, '0');
  return `${enteroEnLetras(entero)} ${resto}/100 bolivianos`.toUpperCase();
}
