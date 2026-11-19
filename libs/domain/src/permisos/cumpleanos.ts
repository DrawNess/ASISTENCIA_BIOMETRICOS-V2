/**
 * Medio dia de cumpleanos (ADR-128, decision del usuario del 2026-11-19).
 *
 * - Se habilita el lunes de la semana del cumpleanos y vale hasta 30 dias
 *   despues del cumpleanos: dentro de esa ventana se pide para cualquier dia
 *   laborable, tambien despues del cumpleanos.
 * - Es medio dia (la manana o la tarde), con goce, uno por cumpleanos.
 * - Quien nacio un 29/02 lo cumple el 01/03 en los anos no bisiestos.
 *
 * Todo con fechas ISO (YYYY-MM-DD) en UTC, sin horas.
 */

/** Cuantos dias despues del cumpleanos sigue valiendo. */
export const DIAS_DESPUES_DEL_CUMPLEANOS = 30;

export interface VentanaCumpleanos {
  /** El cumpleanos de ese ano. */
  cumple: string;
  /** El lunes de la semana del cumpleanos: desde ahi se puede pedir. */
  desde: string;
  /** El ultimo dia que vale: 30 dias despues del cumpleanos. */
  hasta: string;
}

const DIA_MS = 86_400_000;

function aFecha(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

function aIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function sumarDias(iso: string, dias: number): string {
  return aIso(new Date(aFecha(iso).getTime() + dias * DIA_MS));
}

function bisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

/** El cumpleanos de un ano; el 29/02 pasa al 01/03 en un ano no bisiesto. */
export function cumpleanosDelAnio(nacimiento: string, anio: number): string {
  const mes = nacimiento.slice(5, 7);
  const dia = nacimiento.slice(8, 10);
  if (mes === '02' && dia === '29' && !bisiesto(anio)) return `${anio}-03-01`;
  return `${anio}-${mes}-${dia}`;
}

/** La ventana de un cumpleanos: del lunes de su semana a 30 dias despues. */
export function ventanaDelCumpleanos(cumple: string): VentanaCumpleanos {
  const diaSemana = aFecha(cumple).getUTCDay(); // 0 domingo … 6 sabado
  const alLunes = diaSemana === 0 ? 6 : diaSemana - 1;
  return { cumple, desde: sumarDias(cumple, -alLunes), hasta: sumarDias(cumple, DIAS_DESPUES_DEL_CUMPLEANOS) };
}

/**
 * La ventana que contiene `fecha`, o null si `fecha` no cae en ninguna. Mira
 * el cumpleanos de ese ano, del anterior (una ventana de diciembre llega a
 * enero) y del siguiente (una de enero empieza en diciembre).
 */
export function ventanaCumpleanosPara(nacimiento: string, fecha: string): VentanaCumpleanos | null {
  const anio = Number(fecha.slice(0, 4));
  for (const a of [anio - 1, anio, anio + 1]) {
    const v = ventanaDelCumpleanos(cumpleanosDelAnio(nacimiento, a));
    if (fecha >= v.desde && fecha <= v.hasta) return v;
  }
  return null;
}

/** La ventana abierta hoy o, si no hay, la proxima: para decir cuando se habilita. */
export function ventanaCumpleanosVigente(nacimiento: string, hoy: string): VentanaCumpleanos {
  const abierta = ventanaCumpleanosPara(nacimiento, hoy);
  if (abierta) return abierta;
  const anio = Number(hoy.slice(0, 4));
  for (const a of [anio, anio + 1]) {
    const v = ventanaDelCumpleanos(cumpleanosDelAnio(nacimiento, a));
    if (v.desde > hoy) return v;
  }
  return ventanaDelCumpleanos(cumpleanosDelAnio(nacimiento, anio + 1));
}

/** "lun 07/12": como se nombran los dias en los avisos. */
export function diaCortoCumpleanos(iso: string): string {
  const d = aFecha(iso);
  const nombre = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getUTCDay()];
  return `${nombre} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/**
 * Por que no se puede pedir el medio dia de cumpleanos para `fecha`, o null si
 * se puede. `persona`: quien lo pide para si (RR.HH. que lo registra por otra
 * persona no tiene la condicion de que la ventana este abierta hoy).
 */
export function frenoCumpleanos(input: {
  nacimiento: string | null;
  fecha: string;
  hoy: string;
  persona: boolean;
  /** La fecha del que ya pidio en esta ventana (sin contar rechazados ni cancelados). */
  yaPedido?: string | null;
}): string | null {
  if (!input.nacimiento) return 'Falta tu fecha de nacimiento en la ficha: RR.HH. tiene que cargarla antes.';
  const ventana = ventanaCumpleanosPara(input.nacimiento, input.fecha);
  if (!ventana) {
    const v = ventanaCumpleanosVigente(input.nacimiento, input.hoy);
    const cual = input.hoy >= v.desde ? 'el de este cumpleaños va' : 'el próximo va';
    return `El medio día de cumpleaños se toma desde el lunes de la semana del cumpleaños hasta ${DIAS_DESPUES_DEL_CUMPLEANOS} días después: ${cual} del ${diaCortoCumpleanos(v.desde)} al ${diaCortoCumpleanos(v.hasta)}.`;
  }
  if (input.persona && input.hoy < ventana.desde) {
    return `Tu medio día de cumpleaños se habilita el ${diaCortoCumpleanos(ventana.desde)}.`;
  }
  if (input.persona && input.hoy > ventana.hasta) {
    return `Tu medio día de cumpleaños valía hasta el ${diaCortoCumpleanos(ventana.hasta)}.`;
  }
  if (input.yaPedido) {
    return `Ya pediste el medio día de este cumpleaños: el ${diaCortoCumpleanos(input.yaPedido)}.`;
  }
  return null;
}
