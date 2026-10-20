import { minAHora, horaAMin } from './eventos';
import type { DiaCalculado, EventoAsignado, EventoEsperado, MarcaDia, ReglasDia } from './tipos';

/** Bonus de proximidad cuando el status del equipo coincide con la direccion. */
const BONUS_STATUS_MIN = 15;

const round2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;

/**
 * Infraccion en minutos (semantica V1 exacta):
 * floor (los segundos parciales NO cuentan como minuto), tolerancia resta,
 * nunca negativo.
 */
export function diffMin(
  actualMin: number,
  esperadoMin: number,
  toleranciaMin: number,
  late: boolean,
): number {
  const delta = actualMin - esperadoMin;
  const raw = (late ? delta : -delta) - toleranciaMin;
  return Math.max(0, Math.floor(raw));
}

/**
 * Asignacion greedy por proximidad (V1 probado en produccion) + pista de
 * status opcional (mejora V2, doc 04 § 3): el status inclina, nunca descarta.
 */
export function asignarMarcas(
  eventos: EventoEsperado[],
  marcas: MarcaDia[],
  reglas: ReglasDia,
): { eventos: EventoAsignado[]; huerfanas: MarcaDia[] } {
  const asignados: EventoAsignado[] = eventos.map((e) => ({
    ...e,
    marcaMin: null,
    marcaHora: null,
  }));
  const huerfanas: MarcaDia[] = [];

  const ordenadas = [...marcas].sort(
    (a, b) =>
      horaAMin(a.hora) + (a.diaOffset ?? 0) * 1440 - (horaAMin(b.hora) + (b.diaOffset ?? 0) * 1440),
  );

  for (const marca of ordenadas) {
    const marcaMin = horaAMin(marca.hora) + (marca.diaOffset ?? 0) * 1440;
    let mejor: EventoAsignado | null = null;
    let mejorScore = Infinity;
    for (const evento of asignados) {
      if (evento.marcaMin !== null) continue;
      const diff = Math.abs(marcaMin - evento.esperadoMin);
      if (diff > evento.ventanaMin) continue;
      let score = diff;
      if (reglas.usarStatus && marca.status !== null && marca.status !== undefined) {
        const coincide =
          (marca.status === 0 && evento.dir === 'in') ||
          (marca.status === 1 && evento.dir === 'out');
        if (coincide) score -= BONUS_STATUS_MIN;
      }
      // empate exacto: gana el evento mas temprano (orden del array)
      if (score < mejorScore) {
        mejorScore = score;
        mejor = evento;
      }
    }
    if (mejor) {
      mejor.marcaMin = marcaMin;
      mejor.marcaHora = minAHora(marcaMin % 1440);
    } else {
      huerfanas.push(marca);
    }
  }

  return { eventos: asignados, huerfanas };
}

export interface CalcularDiaInput {
  eventos: EventoEsperado[];
  laborable: boolean;
  feriado: boolean;
  /** dia cubierto por permiso aprobado (V2): no laborable, no falta */
  permiso?: boolean;
  /** multiplicador de pago para las extras del dia (feriado trabajado). Default 1 */
  recargo?: number;
  marcas: MarcaDia[];
  reglas: ReglasDia;
}

/**
 * Calcula un dia/jornada completa. Semantica V1 exacta en compat
 * (docs/04 § 5): floor, horas = bruto - descansos con ambos bordes,
 * infracciones solo en dias laborables.
 */
export function calcularDia(input: CalcularDiaInput): DiaCalculado {
  const { feriado, marcas, reglas } = input;
  const laborable = input.laborable && !feriado && !input.permiso;
  // Semantica V1 (verificada con fixture): la asignacion depende SOLO de que
  // el horario defina eventos — en feriado trabajado las marcas SI se asignan
  // y las horas se muestran; lo que se suprime son infracciones y falta.
  const { eventos, huerfanas } = asignarMarcas(input.eventos, marcas, reglas);

  const entrada = eventos.find((e) => e.rol === 'entrada_jornada') ?? null;
  const salida = eventos.find((e) => e.rol === 'salida_jornada') ?? null;

  let retrasoMin = 0;
  let saleTempranoMin = 0;
  let saleTempranoAlmuerzoMin = 0;
  let regresoTardeAlmuerzoMin = 0;

  if (laborable) {
    if (entrada?.marcaMin != null) {
      retrasoMin = diffMin(
        entrada.marcaMin,
        entrada.esperadoMin,
        reglas.toleranciaEntradaMin,
        true,
      );
    }
    if (salida?.marcaMin != null) {
      saleTempranoMin = diffMin(
        salida.marcaMin,
        salida.esperadoMin,
        reglas.toleranciaEntradaMin,
        false,
      );
    }
    for (const e of eventos) {
      if (e.marcaMin == null) continue;
      if (e.rol === 'salida_descanso') {
        saleTempranoAlmuerzoMin += diffMin(
          e.marcaMin,
          e.esperadoMin,
          reglas.toleranciaAlmuerzoMin,
          false,
        );
      } else if (e.rol === 'entrada_descanso') {
        regresoTardeAlmuerzoMin += diffMin(
          e.marcaMin,
          e.esperadoMin,
          reglas.toleranciaAlmuerzoMin,
          true,
        );
      }
    }
  }

  // Horas: formula V1 — bruto entre entrada y salida de jornada, menos cada
  // descanso SOLO cuando ambos bordes fueron marcados.
  let horasTrabajadas = 0;
  if (entrada?.marcaMin != null && salida?.marcaMin != null) {
    let minutos = salida.marcaMin - entrada.marcaMin;
    const descansos = new Map<number, { out?: number; in?: number }>();
    for (const e of eventos) {
      if (e.descansoIdx === undefined || e.marcaMin == null) continue;
      const d = descansos.get(e.descansoIdx) ?? {};
      if (e.rol === 'salida_descanso') d.out = e.marcaMin;
      else d.in = e.marcaMin;
      descansos.set(e.descansoIdx, d);
    }
    for (const d of descansos.values()) {
      if (d.out != null && d.in != null) minutos -= d.in - d.out;
    }
    horasTrabajadas = round2(minutos / 60);
  }

  // Jornada esperada (del horario, no de las marcas)
  let horasEsperadas = 0;
  const entradaEsp = input.eventos.find((e) => e.rol === 'entrada_jornada');
  const salidaEsp = input.eventos.find((e) => e.rol === 'salida_jornada');
  if (entradaEsp && salidaEsp) {
    let minutos = salidaEsp.esperadoMin - entradaEsp.esperadoMin;
    const desc = new Map<number, { out?: number; in?: number }>();
    for (const e of input.eventos) {
      if (e.descansoIdx === undefined) continue;
      const d = desc.get(e.descansoIdx) ?? {};
      if (e.rol === 'salida_descanso') d.out = e.esperadoMin;
      else d.in = e.esperadoMin;
      desc.set(e.descansoIdx, d);
    }
    for (const d of desc.values()) {
      if (d.out != null && d.in != null) minutos -= d.in - d.out;
    }
    horasEsperadas = minutos / 60;
  }

  let horasFaltantes = 0;
  if (laborable && horasEsperadas > 0 && horasTrabajadas > 0) {
    horasFaltantes = round2(Math.max(0, horasEsperadas - horasTrabajadas));
  }

  let extrasHoras = 0;
  if (laborable && horasEsperadas > 0) {
    extrasHoras = round2(Math.max(0, horasTrabajadas - horasEsperadas));
  } else if (!laborable && horasTrabajadas > 0) {
    extrasHoras = horasTrabajadas;
  }

  // Solo despues de la salida del horario (2026-10-20): lo que la marca de salida real pasa de
  // la salida esperada. La manana temprano y el mediodia no cuentan como horas extra.
  let extrasSalidaHoras = 0;
  if (laborable && salida?.marcaMin != null && salidaEsp) {
    extrasSalidaHoras = round2(Math.max(0, salida.marcaMin - salidaEsp.esperadoMin) / 60);
  } else if (!laborable && horasTrabajadas > 0) {
    extrasSalidaHoras = horasTrabajadas;
  }

  const revisar =
    laborable && !feriado && marcas.length >= 1 && (entrada === null || entrada.marcaMin === null);

  // El recargo solo tiene sentido en dias no laborables trabajados (feriado)
  const recargo = !laborable && feriado ? (input.recargo ?? 1) : 1;

  return {
    laborable,
    feriado,
    eventos,
    huerfanas: huerfanas.map((m) => m.hora),
    nMarcas: marcas.length,
    retrasoMin,
    saleTempranoMin,
    saleTempranoAlmuerzoMin,
    regresoTardeAlmuerzoMin,
    horasTrabajadas,
    horasEsperadas: round2(horasEsperadas),
    horasFaltantes,
    extrasHoras,
    extrasSalidaHoras,
    recargo,
    revisar,
  };
}
