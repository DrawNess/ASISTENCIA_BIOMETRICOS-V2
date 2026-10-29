import type {
  Bloque,
  EventoEsperado,
  HoraLocal,
  ReglasDia,
  RolEvento,
  SlotsHorario,
} from './tipos';

/** 'HH:MM' | 'HH:MM:SS' -> minutos (float, con segundos) desde 00:00 */
export function horaAMin(hora: HoraLocal): number {
  const [h = 0, m = 0, s = 0] = hora.split(':').map(Number);
  return h * 60 + m + s / 60;
}

/** minutos -> 'HH:MM:SS' (para mostrar; trunca al segundo) */
export function minAHora(min: number): HoraLocal {
  const total = Math.round(min * 60);
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}`;
}

/** La ventana de busqueda de cada evento: el descanso y el permiso usan la del almuerzo. */
export function ventanaDe(rol: EventoEsperado['rol'], reglas: ReglasDia): number {
  return rol === 'entrada_jornada'
    ? reglas.ventanaEntradaMin
    : rol === 'salida_jornada'
      ? reglas.ventanaSalidaMin
      : reglas.ventanaAlmuerzoMin;
}

/**
 * Eventos desde los 4 slots de V1. Cada slot definido participa por separado
 * (un sabado corrido tiene solo entrada y salida; un horario a medias tambien
 * funciona — semantica exacta de V1 _asignar_marcas).
 */
export function eventosDeSlots(slots: SlotsHorario, reglas: ReglasDia): EventoEsperado[] {
  const out: EventoEsperado[] = [];
  if (slots.entrada) {
    out.push({
      rol: 'entrada_jornada',
      esperadoMin: horaAMin(slots.entrada),
      ventanaMin: ventanaDe('entrada_jornada', reglas),
      dir: 'in',
    });
  }
  if (slots.salidaAlmuerzo) {
    out.push({
      rol: 'salida_descanso',
      esperadoMin: horaAMin(slots.salidaAlmuerzo),
      ventanaMin: ventanaDe('salida_descanso', reglas),
      dir: 'out',
      descansoIdx: 0,
    });
  }
  if (slots.entradaAlmuerzo) {
    out.push({
      rol: 'entrada_descanso',
      esperadoMin: horaAMin(slots.entradaAlmuerzo),
      ventanaMin: ventanaDe('entrada_descanso', reglas),
      dir: 'in',
      descansoIdx: 0,
    });
  }
  if (slots.salida) {
    out.push({
      rol: 'salida_jornada',
      esperadoMin: horaAMin(slots.salida),
      ventanaMin: ventanaDe('salida_jornada', reglas),
      dir: 'out',
    });
  }
  return out;
}

/** Un bloque en minutos desde las 00:00 de la fecha operativa (puede pasar de 1440). */
export interface Tramo {
  inicio: number;
  fin: number;
}

/**
 * Los bloques en minutos de la fecha operativa: un bloque que arranca antes
 * del fin del anterior es "del dia siguiente", y uno que termina antes de
 * empezar cruza medianoche.
 */
export function tramosDeBloques(bloques: Bloque[]): Tramo[] {
  const out: Tramo[] = [];
  let offset = 0;
  let finAnterior = -Infinity;
  for (const bloque of bloques) {
    let inicio = horaAMin(bloque.inicio) + offset;
    if (inicio < finAnterior) {
      // el bloque siguiente arranca "al dia siguiente"
      offset += 1440;
      inicio += 1440;
    }
    let fin = horaAMin(bloque.fin) + offset;
    if (fin <= inicio) {
      // el bloque cruza medianoche
      offset += 1440;
      fin += 1440;
    }
    out.push({ inicio, fin });
    finAnterior = fin;
  }
  return out;
}

/**
 * Eventos desde tramos ya en minutos: el primer inicio es entrada de jornada,
 * el ultimo fin salida de jornada, y cada hueco entre tramos es un descanso.
 * El hueco que abre un permiso en medio de un bloque (ADR-096) es la salida y
 * el regreso del permiso, no un descanso.
 */
export function eventosDeTramos(
  tramos: Tramo[],
  reglas: ReglasDia,
  huecoPermiso?: Tramo,
): EventoEsperado[] {
  const out: EventoEsperado[] = [];
  tramos.forEach((t, i) => {
    const esPrimero = i === 0;
    const esUltimo = i === tramos.length - 1;
    const rolEntrada: RolEvento = esPrimero
      ? 'entrada_jornada'
      : huecoPermiso && t.inicio === huecoPermiso.fin
        ? 'entrada_permiso'
        : 'entrada_descanso';
    const rolSalida: RolEvento = esUltimo
      ? 'salida_jornada'
      : huecoPermiso && t.fin === huecoPermiso.inicio
        ? 'salida_permiso'
        : 'salida_descanso';
    out.push({
      rol: rolEntrada,
      esperadoMin: t.inicio,
      ventanaMin: ventanaDe(rolEntrada, reglas),
      dir: 'in',
      ...(esPrimero ? {} : { descansoIdx: i - 1 }),
    });
    out.push({
      rol: rolSalida,
      esperadoMin: t.fin,
      ventanaMin: ventanaDe(rolSalida, reglas),
      dir: 'out',
      ...(esUltimo ? {} : { descansoIdx: i }),
    });
  });
  return out.sort((a, b) => a.esperadoMin - b.esperadoMin);
}

/**
 * Eventos desde bloques V2 (N bloques; soporta cruce de medianoche).
 * El primer inicio es entrada de jornada, el ultimo fin salida de jornada,
 * y cada hueco entre bloques es un descanso.
 */
export function eventosDeBloques(bloques: Bloque[], reglas: ReglasDia): EventoEsperado[] {
  if (bloques.length === 0) return [];
  return eventosDeTramos(tramosDeBloques(bloques), reglas);
}
