/**
 * Tipos del motor de asistencia (docs/04_MOTOR_V2.md).
 * Todo son datos puros: el motor no conoce DB ni TZ — recibe horas de pared
 * locales de la sucursal y devuelve resultados.
 */

/** Version de las reglas. Sube cuando cambia una regla (doc 04 § 8). */
export const MOTOR_VERSION = 3;

/** 'HH:MM' o 'HH:MM:SS' */
export type HoraLocal = string;

/** Los 4 slots de V1: cualquier subconjunto puede estar definido. */
export interface SlotsHorario {
  entrada: HoraLocal | null;
  salidaAlmuerzo: HoraLocal | null;
  entradaAlmuerzo: HoraLocal | null;
  salida: HoraLocal | null;
  laborable: boolean;
}

/** Bloque de presencia esperada de un turno V2. fin < inicio => cruza medianoche. */
export interface Bloque {
  inicio: HoraLocal;
  fin: HoraLocal;
}

export interface ReglasDia {
  toleranciaEntradaMin: number;
  toleranciaAlmuerzoMin: number;
  ventanaEntradaMin: number;
  ventanaAlmuerzoMin: number;
  ventanaSalidaMin: number;
  /** usar el status del equipo (0=in/1=out) como pista de desempate. false = compat V1 */
  usarStatus?: boolean;
  /**
   * Sin entrada marcada, la primera marca del dia cuenta como la entrada aunque
   * llegue fuera de su ventana (v3). Se prende por fecha: lo anterior no cambia.
   */
  primeraMarcaEsEntrada?: boolean;
  /**
   * Sin salida marcada en su ventana, una marca posterior a la salida del horario
   * cuenta como la salida (ADR-132, desde MARCAS_EXTRA_DESDE): la de una feria que
   * termina a las 23:34. Si las marcas tardias son impares, la primera cierra el
   * horario y las demas son tramos extra; si son pares, la ultima es la salida.
   */
  salidaTardia?: boolean;
}

export interface MarcaDia {
  /** hora local 'HH:MM:SS' */
  hora: HoraLocal;
  /** dias despues de la fecha operativa (turnos nocturnos): default 0 */
  diaOffset?: number;
  /** status ADMS del equipo: 0=entrada, 1=salida (pista, no verdad) */
  status?: number | null;
  /**
   * Lo que RR.HH. eligio que sea esta marca (ADR-132): va a ese evento antes del
   * reparto, este donde este. 'extra' (ADR-136): no ocupa ningun lugar del horario,
   * ni la salida tardia. Sin esto, el motor la reparte por cercania.
   */
  rol?: RolEvento | 'extra';
}

/**
 * La salida y el regreso de un permiso por horas que cae en medio de un
 * bloque (ADR-096) son eventos propios: agarran esas marcas para que no se
 * confundan con las del almuerzo.
 */
export type RolEvento =
  | 'entrada_jornada'
  | 'salida_descanso'
  | 'entrada_descanso'
  | 'salida_jornada'
  | 'salida_permiso'
  | 'entrada_permiso';

export interface EventoEsperado {
  rol: RolEvento;
  /** minutos desde las 00:00 de la fecha operativa (puede superar 1440) */
  esperadoMin: number;
  ventanaMin: number;
  dir: 'in' | 'out';
  /** indice del descanso al que pertenece (solo salida/entrada_descanso) */
  descansoIdx?: number;
}

export interface EventoAsignado extends EventoEsperado {
  /** minutos de la marca asignada, o null si nadie marco este evento */
  marcaMin: number | null;
  marcaHora: HoraLocal | null;
}

export interface DiaCalculado {
  laborable: boolean;
  feriado: boolean;
  eventos: EventoAsignado[];
  /** marcas que no cayeron en ninguna ventana (no se pierden en silencio) */
  huerfanas: HoraLocal[];
  nMarcas: number;
  retrasoMin: number;
  saleTempranoMin: number;
  saleTempranoAlmuerzoMin: number;
  regresoTardeAlmuerzoMin: number;
  horasTrabajadas: number;
  horasEsperadas: number;
  horasFaltantes: number;
  /** horas por encima de lo esperado (laborable) o todo lo trabajado (no laborable) */
  extrasHoras: number;
  /**
   * Solo lo trabajado despues de la salida del horario (2026-10-20): llegar temprano o
   * acortar el almuerzo no cuenta. En un dia no laborable, todo lo trabajado.
   */
  extrasSalidaHoras: number;
  /** multiplicador de pago que aplica a las extras de este dia (feriado = recargo) */
  recargo: number;
  revisar: boolean;
  /** La entrada salio de la regla de la primera marca: llego fuera de la ventana de entrada. */
  entradaTardia: boolean;
  /** Personal de confianza ese dia (ADR-116): sin infracciones ni falta. */
  exento: boolean;
}
