import { eventosDeTramos, horaAMin, tramosDeBloques, type Tramo } from './eventos';
import type { Bloque, EventoEsperado, ReglasDia } from './tipos';

/**
 * Un permiso que cubre solo parte del dia (ADR-096): medio dia (la manana o
 * la tarde) o unas horas. El dia sigue siendo laborable; lo que cae dentro
 * del permiso no se espera y lo demas cuenta como siempre.
 */

/** La mitad del dia de un permiso de medio dia. */
export type MitadDia = 'manana' | 'tarde';

/** Lo que cubre el permiso, en minutos desde las 00:00 de la fecha operativa. */
export interface VentanaPermiso {
  desdeMin: number;
  hastaMin: number;
}

/**
 * Un dia de hasta 5 horas (el sabado, 08:40 a 13:00) ya es medio dia: el
 * medio dia lo cubre entero y no se parte en manana y tarde (decision del
 * usuario del 2026-11-20). Los dias normales tienen 8 horas o mas.
 */
export const MEDIO_DIA_DIA_CORTO_MIN = 300;

/** Si el dia es corto (hasta 5 horas de horario): su medio dia es el dia entero. */
export function diaCortoEsMedioDia(bloques: Bloque[]): boolean {
  const tramos = tramosDeBloques(bloques);
  if (!tramos.length) return false;
  return tramos.reduce((s, t) => s + (t.fin - t.inicio), 0) <= MEDIO_DIA_DIA_CORTO_MIN;
}

/**
 * La ventana de un medio dia segun los bloques de ese dia: la manana es el
 * primer bloque y la tarde, del segundo al final. Con un solo bloque, su mitad.
 * En un dia corto (el sabado), el dia entero, sea la manana o la tarde.
 */
export function ventanaMedioDia(bloques: Bloque[], mitad: MitadDia): VentanaPermiso | null {
  const tramos = tramosDeBloques(bloques);
  const primero = tramos[0];
  const ultimo = tramos[tramos.length - 1];
  if (!primero || !ultimo) return null;
  if (diaCortoEsMedioDia(bloques)) return { desdeMin: primero.inicio, hastaMin: ultimo.fin };
  if (tramos.length === 1) {
    const medio = Math.round((primero.inicio + primero.fin) / 2);
    return mitad === 'manana'
      ? { desdeMin: primero.inicio, hastaMin: medio }
      : { desdeMin: medio, hastaMin: primero.fin };
  }
  return mitad === 'manana'
    ? { desdeMin: primero.inicio, hastaMin: primero.fin }
    : { desdeMin: tramos[1]!.inicio, hastaMin: ultimo.fin };
}

/**
 * Las horas pedidas ('HH:MM', desde < hasta) en la fecha operativa del turno:
 * en un nocturno, lo de la madrugada es del dia siguiente.
 */
export function ventanaDeHoras(bloques: Bloque[], desde: string, hasta: string): VentanaPermiso {
  const tramos = tramosDeBloques(bloques);
  let desdeMin = horaAMin(desde);
  let hastaMin = horaAMin(hasta);
  const primero = tramos[0];
  const ultimo = tramos[tramos.length - 1];
  if (primero && ultimo && ultimo.fin > 1440 && hastaMin <= primero.inicio) {
    desdeMin += 1440;
    hastaMin += 1440;
  }
  return { desdeMin, hastaMin };
}

/** Los minutos del horario que caen dentro de la ventana, sin los descansos. */
export function minutosCubiertos(bloques: Bloque[], v: VentanaPermiso): number {
  return tramosDeBloques(bloques).reduce(
    (s, t) => s + Math.max(0, Math.min(t.fin, v.hastaMin) - Math.max(t.inicio, v.desdeMin)),
    0,
  );
}

/**
 * Los eventos esperados de un dia con un permiso que cubre parte de la jornada:
 * - un bloque entero dentro del permiso no se espera (ni su entrada ni su salida);
 * - si el permiso toma el comienzo de un bloque, la entrada se espera al terminar el permiso;
 * - si toma el final, la salida se espera al empezar el permiso;
 * - si cae en medio de un bloque, se esperan la salida y el regreso del permiso.
 * La entrada y la salida de la jornada son las del primer y el ultimo bloque
 * que quedan. Si el permiso tapa todo el horario, no queda ningun evento.
 */
export function eventosConPermiso(
  bloques: Bloque[],
  v: VentanaPermiso,
  reglas: ReglasDia,
): EventoEsperado[] {
  const tramos = tramosDeBloques(bloques);
  const quedan: Tramo[] = [];
  let hueco: Tramo | undefined;
  // Cuanto se movio la entrada del primer bloque o la salida del ultimo al recortarlos.
  let entradaMovida = 0;
  let salidaMovida = 0;
  tramos.forEach((t, i) => {
    if (v.hastaMin <= t.inicio || v.desdeMin >= t.fin) quedan.push(t);
    else if (v.desdeMin <= t.inicio && v.hastaMin >= t.fin) return;
    else if (v.desdeMin <= t.inicio) {
      quedan.push({ inicio: v.hastaMin, fin: t.fin });
      if (i === 0) entradaMovida = v.hastaMin - t.inicio;
    } else if (v.hastaMin >= t.fin) {
      quedan.push({ inicio: t.inicio, fin: v.desdeMin });
      if (i === tramos.length - 1) salidaMovida = t.fin - v.desdeMin;
    } else {
      quedan.push({ inicio: t.inicio, fin: v.desdeMin }, { inicio: v.hastaMin, fin: t.fin });
      hueco = { inicio: v.desdeMin, fin: v.hastaMin };
    }
  });
  // La entrada o la salida que el permiso recorto busca su marca tambien hasta
  // la hora de siempre: quien no uso el permiso marca a esa hora. Si el permiso
  // saco el bloque entero (medio dia), no: esas marcas serian de otro bloque.
  return eventosDeTramos(quedan, reglas, hueco).map((e) =>
    e.rol === 'entrada_jornada' && entradaMovida > 0
      ? { ...e, ventanaMin: e.ventanaMin + entradaMovida }
      : e.rol === 'salida_jornada' && salidaMovida > 0
        ? { ...e, ventanaMin: e.ventanaMin + salidaMovida }
        : e,
  );
}
