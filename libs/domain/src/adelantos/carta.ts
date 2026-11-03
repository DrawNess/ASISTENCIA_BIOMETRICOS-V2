import { planDeCuotas } from './adelantos';

/**
 * La carta de un anticipo o prestamo (ADR-102): el trabajador autoriza por
 * escrito el descuento. Aca, lo que la carta calcula: las cuotas con su mes y
 * la ciudad desde la que escribe.
 */

/** Una cuota de la carta: su numero, la planilla ('AAAA-MM') y cuanto. */
export interface CuotaDeLaCarta {
  numero: number;
  mes: string;
  monto: number;
}

/** '2026-11' + 2 = '2027-01' */
export function sumarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  const total = a * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Las cuotas de un prestamo, una por mes desde `desde` (el mes del pedido): la
 * ultima se lleva el redondeo, como en Descuentos. Un anticipo es una sola.
 */
export function cuotasDeLaCarta(monto: number, cuotas: number, desde: string): CuotaDeLaCarta[] {
  const n = Math.max(1, Math.floor(cuotas));
  const { cuota, ultima } = planDeCuotas(monto, n);
  return Array.from({ length: n }, (_, i) => ({ numero: i + 1, mes: sumarMeses(desde, i), monto: i === n - 1 ? ultima : cuota }));
}

/** La ciudad de la carta segun la sucursal: el codigo o el nombre dicen donde esta. */
export function ciudadDeSucursal(codigo: string, nombre?: string | null): string {
  const t = `${codigo} ${nombre ?? ''}`.toUpperCase();
  if (/SANTA|SCZ|STCZ/.test(t)) return 'Santa Cruz';
  if (/COCHA|CBBA|CBA\b/.test(t)) return 'Cochabamba';
  if (/ALTO|CEIBO/.test(t)) return 'El Alto';
  return 'La Paz';
}
