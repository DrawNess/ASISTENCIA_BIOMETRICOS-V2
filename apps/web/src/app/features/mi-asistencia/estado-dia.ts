import type { DiaReporteDto } from '../../core/api.service';

/**
 * Estado de cada dia de "Mi asistencia" (maqueta-asistencia.html), calculado
 * en la web con lo que ya manda /mi-asistencia. No recalcula retrasos ni horas:
 * esos numeros son los del motor; aca solo se decide como se ve el dia.
 */
export type Estado =
  | 'asistio'
  | 'retraso'
  | 'sin_salida'
  | 'revisar'
  | 'en_curso'
  | 'falta'
  | 'permiso'
  | 'feriado'
  | 'asueto'
  | 'descanso'
  | 'futuro';

/**
 * fondo/texto: las etiquetas (tabla y panel). celda/borde: cada dia en el
 * calendario, con un tinte con vida y un borde fino del mismo color.
 * acento: el color fuerte (el punto de la leyenda).
 */
export const ESTILO: Record<Estado, { etiqueta: string; fondo: string; texto: string; celda: string; borde: string; acento: string }> = {
  asistio: { etiqueta: 'Asistió', fondo: '#ddf3dd', texto: '#1f7a2e', celda: '#e1f4e2', borde: '#b9e2bd', acento: '#3fa34d' },
  retraso: { etiqueta: 'Retraso', fondo: '#ffd2ae', texto: '#9a4300', celda: '#ffe5cf', borde: '#ffc392', acento: '#e8710a' },
  sin_salida: { etiqueta: 'Sin salida', fondo: '#fff1bf', texto: '#7a5600', celda: '#fff2c4', borde: '#f2d676', acento: '#e0a800' },
  revisar: { etiqueta: 'Revisar', fondo: '#fff1bf', texto: '#7a5600', celda: '#fff2c4', borde: '#f2d676', acento: '#e0a800' },
  en_curso: { etiqueta: 'En curso', fondo: '#e3edff', texto: '#0b4db5', celda: '#e3edff', borde: '#b6cdf8', acento: '#0b4db5' },
  falta: { etiqueta: 'Falta', fondo: '#fde2e1', texto: '#b3261e', celda: '#fde1df', borde: '#f5b8b3', acento: '#d93025' },
  permiso: { etiqueta: 'Permiso', fondo: '#ece5ff', texto: '#5b35b5', celda: '#ece5ff', borde: '#d0c1fb', acento: '#7a5ae0' },
  feriado: { etiqueta: 'Feriado', fondo: '#f1f3f7', texto: '#6e6d73', celda: '#edf1f7', borde: '#d8dee9', acento: '#9aa6bd' },
  asueto: { etiqueta: 'Asueto', fondo: '#dff3fc', texto: '#0b5f86', celda: '#e3f5fd', borde: '#b3e1f5', acento: '#2aa5d8' },
  descanso: { etiqueta: 'Descanso', fondo: '#f1f3f7', texto: '#8c8b91', celda: '#f4f6f9', borde: '#e6e9ef', acento: 'transparent' },
  futuro: { etiqueta: '', fondo: 'transparent', texto: '#8c8b91', celda: 'transparent', borde: '#e8ebf1', acento: 'transparent' },
};

/** Tipo de permiso para la celda del calendario. */
const TIPO_PERMISO: Record<string, string> = {
  vacacion: 'Vacación',
  licencia_medica: 'Licencia médica',
  permiso_goce: 'Con goce',
  permiso_sin_goce: 'Sin goce',
  a_cuenta_vacacion: 'A cuenta de vacación',
  compensacion: 'Compensación',
  cumpleanos: 'Medio día de cumpleaños',
  permiso: 'Permiso',
};

/** La linea de detalle de cada dia en el calendario. */
export function detalleCelda(v: DiaVista): string | null {
  switch (v.estado) {
    case 'asistio':
    case 'retraso':
    case 'revisar':
      if (v.entrada && v.salida) return `${v.entrada} – ${v.salida}`;
      return v.salida ? `Salió ${v.salida}` : v.entrada ? `Entró ${v.entrada}` : null;
    case 'sin_salida':
    case 'en_curso':
      return v.entrada ? `Entró ${v.entrada}` : null;
    case 'permiso':
      return TIPO_PERMISO[v.dto.permisoTipo ?? ''] ?? null;
    default:
      return null;
  }
}

const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_LARGOS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Una marca del dia, esperada o de sobra, para la lista del panel. */
export interface MarcaDia {
  rol: string;
  etiqueta: string;
  hora: string | null;
  /** HH:MM:SS tal como la marco el equipo (para cruzarla con su origen). */
  horaCompleta: string | null;
  esperada: string | null;
  /** "35 min antes", "12 min tarde", "41 min antes de tu horario"... */
  nota: { texto: string; mala: boolean } | null;
  tipo: 'entrada' | 'salida' | 'almuerzo' | 'extra';
}

export interface DiaVista {
  fecha: string;
  dia: number;
  corto: string;
  largo: string;
  /** "Lun 01" */
  etiquetaTabla: string;
  estado: Estado;
  etiqueta: string;
  dto: DiaReporteDto;
  entrada: string | null;
  salida: string | null;
  almuerzoSalida: string | null;
  almuerzoRegreso: string | null;
  entradaEsperada: string | null;
  salidaEsperada: string | null;
  /** Horas que pide el turno ese dia (entrada a salida menos el almuerzo esperado). */
  horasEsperadas: number;
  tieneAlmuerzo: boolean;
  laborable: boolean;
  futuro: boolean;
  hoy: boolean;
}

/** "08:41:06" -> "08:41" */
export function hhmm(t: string | null | undefined): string | null {
  return t ? t.slice(0, 5) : null;
}

/** "08:41" -> minutos desde las 00:00 */
export function minutos(t: string | null | undefined): number | null {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h! * 60 + m!;
}

function asig(d: DiaReporteDto, rol: string) {
  return d.asignaciones.find((a) => a.rol === rol) ?? null;
}

/** El dia con su estado y lo que se muestra de el. hoy: YYYY-MM-DD local. */
export function vistaDia(d: DiaReporteDto, hoy: string): DiaVista {
  const fecha = d.fecha.slice(0, 10);
  const [a, m, n] = fecha.split('-').map(Number);
  const dow = new Date(a!, m! - 1, n!).getDay();
  const entrada = hhmm(asig(d, 'entrada_jornada')?.marca);
  const salida = hhmm(asig(d, 'salida_jornada')?.marca);
  const almS = asig(d, 'salida_descanso');
  const almR = asig(d, 'entrada_descanso');
  const entradaEsperada = hhmm(asig(d, 'entrada_jornada')?.esperado);
  const salidaEsperada = hhmm(asig(d, 'salida_jornada')?.esperado);
  const esHoy = fecha === hoy;
  const futuro = fecha > hoy;

  let horasEsperadas = 0;
  const e0 = minutos(entradaEsperada);
  const s0 = minutos(salidaEsperada);
  if (e0 !== null && s0 !== null && s0 > e0) {
    horasEsperadas = s0 - e0;
    const aS = minutos(hhmm(almS?.esperado));
    const aR = minutos(hhmm(almR?.esperado));
    if (aS !== null && aR !== null && aR > aS) horasEsperadas -= aR - aS;
    horasEsperadas /= 60;
  }

  let estado: Estado;
  if (d.permiso) estado = 'permiso';
  else if (d.feriadoNombre && d.nMarcas === 0) estado = 'feriado';
  // Un asueto de dia completo del ERP (ADR-123): no hay marcas esperadas.
  else if (d.asueto?.diaCompleto && d.nMarcas === 0) estado = 'asueto';
  else if (!d.laborable && d.nMarcas === 0) estado = 'descanso';
  else if (d.nMarcas === 0) estado = futuro || esHoy ? 'futuro' : 'falta';
  else if (entrada && salida) estado = d.revisar ? 'revisar' : d.retrasoMin > 0 ? 'retraso' : 'asistio';
  else if (entrada) estado = esHoy ? 'en_curso' : 'sin_salida';
  else estado = 'revisar';

  const etiqueta = estado === 'feriado' && d.feriadoNombre ? d.feriadoNombre : ESTILO[estado].etiqueta;
  return {
    fecha,
    dia: n!,
    corto: DIAS_CORTOS[dow]!,
    largo: DIAS_LARGOS[dow]!,
    etiquetaTabla: `${DIAS_CORTOS[dow]} ${String(n).padStart(2, '0')}`,
    estado,
    etiqueta,
    dto: d,
    entrada,
    salida,
    almuerzoSalida: hhmm(almS?.marca),
    almuerzoRegreso: hhmm(almR?.marca),
    entradaEsperada,
    salidaEsperada,
    horasEsperadas,
    tieneAlmuerzo: !!(almS || almR),
    laborable: d.laborable,
    futuro,
    hoy: esHoy,
  };
}

/** Todas las marcas del dia en orden: las del turno (con "Sin marcar" si faltan) y las de sobra. */
export function marcasDelDia(v: DiaVista): MarcaDia[] {
  const d = v.dto;
  const orden: Array<[string, string, MarcaDia['tipo']]> = [
    ['entrada_jornada', 'Entrada', 'entrada'],
    ['salida_descanso', 'Salida a almuerzo', 'almuerzo'],
    ['entrada_descanso', 'Regreso de almuerzo', 'almuerzo'],
    ['salida_jornada', 'Salida', 'salida'],
  ];
  const lista: MarcaDia[] = [];
  for (const [rol, etiqueta, tipo] of orden) {
    const a = asig(d, rol);
    if (!a) continue;
    const hora = hhmm(a.marca);
    const esperada = hhmm(a.esperado);
    lista.push({ rol, etiqueta, hora, horaCompleta: a.marca, esperada, tipo, nota: notaMarca(rol, hora, esperada) });
  }
  for (const h of d.huerfanas) {
    lista.push({ rol: 'extra', etiqueta: 'Marca de más', hora: hhmm(h), horaCompleta: h, esperada: null, tipo: 'extra', nota: null });
  }
  return lista.sort((x, y) => (minutos(x.hora ?? x.esperada) ?? 0) - (minutos(y.hora ?? y.esperada) ?? 0));
}

function notaMarca(rol: string, hora: string | null, esperada: string | null): MarcaDia['nota'] {
  const h = minutos(hora);
  const e = minutos(esperada);
  if (h === null || e === null) return null;
  const dif = h - e;
  if (dif === 0) return { texto: 'A la hora', mala: false };
  const cant = `${Math.abs(dif)} min`;
  switch (rol) {
    case 'entrada_jornada':
      return dif < 0 ? { texto: `${cant} antes`, mala: false } : { texto: `${cant} tarde`, mala: true };
    case 'salida_jornada':
      return dif < 0 ? { texto: `${cant} antes de tu horario`, mala: true } : { texto: `${cant} después de tu horario`, mala: false };
    case 'salida_descanso':
      return dif < 0 ? { texto: `${cant} antes`, mala: true } : { texto: `${cant} después`, mala: false };
    case 'entrada_descanso':
      return dif > 0 ? { texto: `${cant} tarde`, mala: true } : { texto: `${cant} antes`, mala: false };
  }
  return null;
}

/** Tramos de la linea de tiempo (porcentajes entre desde y hasta horas). */
export interface Tramo {
  izq: number;
  ancho: number;
}

export function tramo(inicio: string | null, fin: string | null, desde: number, hasta: number): Tramo | null {
  const a = minutos(inicio);
  const b = minutos(fin);
  if (a === null || b === null || b <= a) return null;
  const total = (hasta - desde) * 60;
  const x = Math.max(0, a - desde * 60);
  const y = Math.min(total, b - desde * 60);
  if (y <= x) return null;
  return { izq: (x / total) * 100, ancho: ((y - x) / total) * 100 };
}

/** Lo trabajado: de la entrada a la salida, cortado por el almuerzo si esta marcado. */
export function tramosTrabajados(v: DiaVista, desde: number, hasta: number): Tramo[] {
  if (!v.entrada || !v.salida) return [];
  if (v.almuerzoSalida && v.almuerzoRegreso) {
    return [tramo(v.entrada, v.almuerzoSalida, desde, hasta), tramo(v.almuerzoRegreso, v.salida, desde, hasta)].filter(
      (t): t is Tramo => t !== null,
    );
  }
  const t = tramo(v.entrada, v.salida, desde, hasta);
  return t ? [t] : [];
}

/** Posicion (%) de una hora en la linea de tiempo. */
export function posicion(hora: string | null, desde: number, hasta: number): number | null {
  const m = minutos(hora);
  if (m === null) return null;
  return Math.min(100, Math.max(0, ((m - desde * 60) / ((hasta - desde) * 60)) * 100));
}

/** 9.73 -> "9 h 44 min" */
export function horasLargas(h: number): string {
  const total = Math.round(h * 60);
  const hs = Math.floor(total / 60);
  const ms = total % 60;
  if (hs === 0) return `${ms} min`;
  return ms ? `${hs} h ${ms} min` : `${hs} h`;
}

/** 41.1 -> "41,1 h" */
export function horasCortas(h: number, decimales = 1): string {
  return `${h.toLocaleString('es-BO', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })} h`;
}
