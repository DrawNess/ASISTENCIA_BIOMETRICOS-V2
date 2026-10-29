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
  /**
   * Un permiso que cubre solo parte del dia (ADR-096): `eventos` ya viene sin
   * lo que cubre el permiso (eventosConPermiso) y estos son los del horario
   * entero. Las horas extra se miden contra el horario entero: quien tenia
   * permiso y trabajo igual no hizo horas de mas.
   */
  eventosSinPermiso?: EventoEsperado[];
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
    // La salida y el regreso de un permiso en medio de un bloque cuentan como
    // los del almuerzo: salir antes o volver tarde tambien es tiempo fuera.
    for (const e of eventos) {
      if (e.marcaMin == null) continue;
      if (e.rol === 'salida_descanso' || e.rol === 'salida_permiso') {
        saleTempranoAlmuerzoMin += diffMin(
          e.marcaMin,
          e.esperadoMin,
          reglas.toleranciaAlmuerzoMin,
          false,
        );
      } else if (e.rol === 'entrada_descanso' || e.rol === 'entrada_permiso') {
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
  // descanso SOLO cuando ambos bordes fueron marcados. El hueco de un permiso
  // (ADR-096) se resta siempre: si no se marco, se resta lo que cubria.
  let horasTrabajadas = 0;
  if (entrada?.marcaMin != null && salida?.marcaMin != null) {
    let minutos = salida.marcaMin - entrada.marcaMin;
    const descansos = new Map<number, { out?: number; in?: number; permiso?: number }>();
    for (const e of eventos) {
      if (e.descansoIdx === undefined) continue;
      const d = descansos.get(e.descansoIdx) ?? {};
      if (e.rol === 'salida_permiso') d.permiso = (d.permiso ?? 0) - e.esperadoMin;
      if (e.rol === 'entrada_permiso') d.permiso = (d.permiso ?? 0) + e.esperadoMin;
      if (e.marcaMin != null) {
        if (e.dir === 'out') d.out = e.marcaMin;
        else d.in = e.marcaMin;
      }
      descansos.set(e.descansoIdx, d);
    }
    for (const d of descansos.values()) {
      if (d.out != null && d.in != null) minutos -= d.in - d.out;
      else if (d.permiso != null) minutos -= d.permiso;
    }
    horasTrabajadas = round2(minutos / 60);
  }

  // Jornada esperada (del horario, no de las marcas)
  const horasEsperadas = esperadasDe(input.eventos);
  // Las extras se miden contra el horario entero, aunque un permiso cubra parte del dia.
  const eventosHorario = input.eventosSinPermiso ?? input.eventos;
  const horasEsperadasHorario = input.eventosSinPermiso
    ? esperadasDe(eventosHorario)
    : horasEsperadas;
  const salidaEsp = eventosHorario.find((e) => e.rol === 'salida_jornada');

  let horasFaltantes = 0;
  if (laborable && horasEsperadas > 0 && horasTrabajadas > 0) {
    horasFaltantes = round2(Math.max(0, horasEsperadas - horasTrabajadas));
  }

  let extrasHoras = 0;
  if (laborable && horasEsperadasHorario > 0) {
    extrasHoras = round2(Math.max(0, horasTrabajadas - horasEsperadasHorario));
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

/** Las horas que pide el horario: de la entrada a la salida de la jornada, menos los descansos y los permisos. */
function esperadasDe(eventos: EventoEsperado[]): number {
  const entrada = eventos.find((e) => e.rol === 'entrada_jornada');
  const salida = eventos.find((e) => e.rol === 'salida_jornada');
  if (!entrada || !salida) return 0;
  let minutos = salida.esperadoMin - entrada.esperadoMin;
  const huecos = new Map<number, { out?: number; in?: number }>();
  for (const e of eventos) {
    if (e.descansoIdx === undefined) continue;
    const d = huecos.get(e.descansoIdx) ?? {};
    if (e.dir === 'out') d.out = e.esperadoMin;
    else d.in = e.esperadoMin;
    huecos.set(e.descansoIdx, d);
  }
  for (const d of huecos.values()) {
    if (d.out != null && d.in != null) minutos -= d.in - d.out;
  }
  return minutos / 60;
}
