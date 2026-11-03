/**
 * El estado de cuenta de un anticipo o prestamo (ADR-064): los movimientos de
 * plata en orden, con el saldo despues de cada uno. Lo que "debe" sale de aca y
 * tiene que cuadrar con lo que dice el adelanto; si no cuadra, se avisa.
 */

export type TipoMovimiento = 'pago' | 'cuota_mandada' | 'cuota_descontada' | 'devolucion' | 'cuota_fuera';

export interface Movimiento {
  tipo: TipoMovimiento;
  /** ISO: cuando paso. */
  fecha: string;
  monto: number;
  mes?: string | null;
  documento?: string | null;
  /** El asiento del ERP (ADR-101): CE o CI del pago o la devolución, CT de la planilla. */
  comprobante?: string | null;
  /** El pago: la caja o el banco, y el Nº de la transferencia (ADR-101). */
  desde?: string | null;
  referencia?: string | null;
  detalle?: string | null;
}

export interface FilaCuenta extends Movimiento {
  /** Lo que mueve el saldo: + al pagar, − al descontar o devolver, 0 lo que solo informa. */
  efecto: number;
  /** Lo que se debe despues de este movimiento. */
  saldo: number;
}

export interface EstadoDeCuenta {
  filas: FilaCuenta[];
  pagado: number;
  descontado: number;
  devueltoEnCaja: number;
  /** Cuotas mandadas a una planilla que todavia no se confirmo. */
  programado: number;
  debe: number;
}

const centavos = (n: number) => Math.round(n * 100 + Number.EPSILON * Math.sign(n)) / 100;

/** Que hace cada movimiento con lo que se debe. */
const SIGNO: Record<TipoMovimiento, number> = { pago: 1, cuota_descontada: -1, devolucion: -1, cuota_mandada: 0, cuota_fuera: 0 };

export function estadoDeCuenta(movimientos: readonly Movimiento[], zona = 'America/La_Paz'): EstadoDeCuenta {
  // Por dia de la empresa: el pago del ERP llega sin hora (se anota a mediodia) y una cuota mandada esa
  // misma mañana no puede ir antes que el pago.
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' });
  const diaDe = (iso: string) => dia.format(new Date(iso));
  const orden = [...movimientos].sort(
    (a, b) => diaDe(a.fecha).localeCompare(diaDe(b.fecha)) || ORDEN[a.tipo] - ORDEN[b.tipo] || a.fecha.localeCompare(b.fecha),
  );
  let saldo = 0;
  const filas: FilaCuenta[] = orden.map((m) => {
    const efecto = centavos(SIGNO[m.tipo] * m.monto);
    saldo = centavos(saldo + efecto);
    return { ...m, efecto, saldo };
  });
  const suma = (t: TipoMovimiento) => centavos(orden.filter((m) => m.tipo === t).reduce((s, m) => s + m.monto, 0));
  const descontado = suma('cuota_descontada');
  // Lo mandado que todavia no aparece descontado ni quedo fuera de su boleta.
  const resueltas = new Set(orden.filter((m) => m.tipo === 'cuota_descontada' || m.tipo === 'cuota_fuera').map((m) => m.mes ?? ''));
  const programado = centavos(orden.filter((m) => m.tipo === 'cuota_mandada' && !resueltas.has(m.mes ?? '')).reduce((s, m) => s + m.monto, 0));
  return { filas, pagado: suma('pago'), descontado, devueltoEnCaja: suma('devolucion'), programado, debe: saldo };
}

/** Si el mismo dia, primero el pago, despues lo mandado, lo descontado y lo devuelto. */
const ORDEN: Record<TipoMovimiento, number> = { pago: 0, cuota_mandada: 1, cuota_descontada: 2, cuota_fuera: 3, devolucion: 4 };

/** Si el estado de cuenta cuadra con lo que dice el adelanto (monto pagado − devuelto), al centavo. */
export function cuadra(cuenta: Pick<EstadoDeCuenta, 'debe' | 'pagado'>, adelanto: { monto: number; devuelto: number; pagado: boolean }): boolean {
  if (!adelanto.pagado) return cuenta.pagado === 0;
  return Math.abs(cuenta.debe - centavos(adelanto.monto - adelanto.devuelto)) < 0.01;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** '2026-10' -> 'octubre 2026', para los textos del estado de cuenta y los avisos. */
export function mesTexto(mes: string): string {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return `${MESES[m - 1] ?? mes} ${a}`;
}
