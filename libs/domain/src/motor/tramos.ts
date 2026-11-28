import { horaAMin, minAHora } from './eventos';
import type { HoraLocal } from './tipos';

/**
 * Desde este dia (2026-11-28, ADR-132) ninguna marca se pierde y lo trabajado
 * fuera del horario se lee en tramos: el dia toma todas las marcas de su fecha
 * (no solo las de la ventana del horario), la ultima salida tardia cuenta como
 * salida si nadie marco la del horario, y lo que pasa de la salida del horario
 * son tramos extra que deciden el jefe directo o RR.HH. Lo anterior no cambia.
 */
export const MARCAS_EXTRA_DESDE = '2026-11-28';

/** Dos marcas a menos de esto son la misma (el dedo dos veces, el reloj y el celular juntos). */
export const MARCAS_IGUALES_MIN = 5;

/** Un tramo trabajado fuera del horario: de que hora a que hora y cuantas horas. */
export interface TramoExtra {
  desde: HoraLocal;
  hasta: HoraLocal;
  horas: number;
}

export interface TramosDelDia {
  /** Los tramos trabajados despues de la salida del horario (o todo el dia, sin horario). */
  tramos: TramoExtra[];
  /** La suma de los tramos, antes del minimo, el redondeo y el tope de las reglas. */
  horas: number;
  /** Quedo una entrada sin su salida: el ultimo tramo no se puede contar. */
  abierta: boolean;
}

/**
 * Las marcas de un dia en orden, sin las repetidas: dos marcas a menos de
 * `MARCAS_IGUALES_MIN` minutos cuentan como una (la primera).
 */
export function marcasSinRepetir(minutos: number[]): number[] {
  const orden = [...minutos].sort((a, b) => a - b);
  const out: number[] = [];
  for (const m of orden) {
    const ultima = out[out.length - 1];
    if (ultima !== undefined && m - ultima < MARCAS_IGUALES_MIN) continue;
    out.push(m);
  }
  return out;
}

/**
 * Lo trabajado fuera del horario de un dia, por tramos (ADR-132). Las marcas se
 * leen en orden y de a pares: entrada y salida, entrada y salida. El hueco entre
 * un par y el siguiente es el almuerzo o la pausa, dure lo que dure.
 *
 * - Con horario (`salidaMin`, la salida del horario en minutos de la fecha): cuenta
 *   solo lo que cae despues de esa salida. El sabado de 08:40 a 13:00 con
 *   08:40 · 15:00 · 16:00 · 22:00 da 13:00–15:00 y 16:00–22:00: 8 h.
 * - Sin horario (`salidaMin` null: domingo, dia libre, feriado o permiso del dia
 *   entero): todo lo trabajado.
 *
 * `marcas` en minutos desde las 00:00 de la fecha (una de madrugada del dia
 * siguiente, +1440). Una entrada sin su salida no cuenta (`abierta`).
 */
export function tramosExtra(marcas: number[], salidaMin: number | null): TramosDelDia {
  const orden = marcasSinRepetir(marcas);
  const tramos: TramoExtra[] = [];
  let total = 0;
  for (let i = 0; i + 1 < orden.length; i += 2) {
    const entra = orden[i]!;
    const sale = orden[i + 1]!;
    const desde = salidaMin === null ? entra : Math.max(entra, salidaMin);
    // Unos minutos de mas (salir al almuerzo a las 13:02) no son un tramo.
    if (sale - desde < MARCAS_IGUALES_MIN) continue;
    const minutos = sale - desde;
    total += minutos;
    tramos.push({ desde: minAHora(desde % 1440), hasta: minAHora(sale % 1440), horas: round2(minutos / 60) });
  }
  return { tramos, horas: round2(total / 60), abierta: orden.length % 2 === 1 };
}

/** `tramosExtra` con horas 'HH:MM:SS' (y el dia de cada una, para la madrugada siguiente). */
export function tramosExtraDeHoras(
  marcas: Array<{ hora: HoraLocal; diaOffset?: number }>,
  salida: HoraLocal | null,
): TramosDelDia {
  return tramosExtra(
    marcas.map((m) => horaAMin(m.hora) + (m.diaOffset ?? 0) * 1440),
    salida === null ? null : horaAMin(salida),
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
