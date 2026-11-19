import { esPorHoras, textoDuracion, textoHoras } from '@asistencia/shared';

/**
 * Piezas de vista de Permisos v2 (maqueta-permisos.html y
 * maqueta-permisos-detalle.html), compartidas por la lista y el detalle:
 * ícono y color de cada tipo, la etiqueta de cada estado y las fechas en
 * palabras. Solo presentación: los datos son los de la API de siempre.
 */
import type { EstadoPermiso, FaseRrhh } from './permiso-modelo';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export interface EstiloTipo {
  /** Nombre corto para títulos ("Vacación", "Permiso sin goce"). */
  nombre: string;
  icono: string;
  fondo: string;
  color: string;
}

const ESTILO_TIPO: Record<string, EstiloTipo> = {
  vacacion: { nombre: 'Vacación', icono: 'pi-sun', fondo: '#e3edff', color: '#0b4db5' },
  a_cuenta_vacacion: { nombre: 'A cuenta de vacación', icono: 'pi-calendar', fondo: '#eee6ff', color: '#5b35b5' },
  permiso_sin_goce: { nombre: 'Permiso sin goce', icono: 'pi-minus-circle', fondo: '#ffebd6', color: '#a34a00' },
  permiso_goce: { nombre: 'Permiso con goce', icono: 'pi-check-circle', fondo: '#ddf3dd', color: '#2e7d32' },
  licencia_medica: { nombre: 'Licencia médica', icono: 'pi-heart', fondo: '#fdecec', color: '#b3261e' },
  // Por un buen trabajo (ADR-107): se paga normal.
  compensacion: { nombre: 'Compensación', icono: 'pi-star', fondo: '#fff3d6', color: '#8a5a00' },
  // Medio dia de cumpleanos (ADR-128): con goce.
  cumpleanos: { nombre: 'Medio día de cumpleaños', icono: 'pi-gift', fondo: '#fde7f3', color: '#a3236b' },
  otro: { nombre: 'Otro permiso', icono: 'pi-file', fondo: '#f1f3f7', color: '#44506b' },
  // Sin calificar (ADR-063): lo pidio la persona; RRHH elige el tipo al aprobar.
  permiso: { nombre: 'Permiso', icono: 'pi-briefcase', fondo: '#e8eefc', color: '#2c4a8f' },
};

export function estiloTipo(tipo: string): EstiloTipo {
  return ESTILO_TIPO[tipo] ?? ESTILO_TIPO['otro']!;
}

/** Los tipos que descuentan del saldo de vacaciones (igual que la API). */
export const TIPOS_QUE_DESCUENTAN = ['vacacion', 'a_cuenta_vacacion'];

export interface Pill {
  texto: string;
  fondo: string;
  color: string;
}

const AMARILLO = { fondo: '#fff1bf', color: '#7a5600' };

/**
 * La etiqueta de estado. Sin jefe de área, una solicitud recién enviada ya
 * está en RRHH; y si al que mira le toca aprobarla, se le dice eso. Lo
 * aprobado dice en qué va la parte de RR.HH. (ADR-100, ver faseRrhh).
 */
export function pillEstado(
  estado: EstadoPermiso,
  tieneJefe: boolean,
  meToca = false,
  vistoBueno: 'pendiente' | 'dado' | 'negado' | null = null,
  fase: FaseRrhh = null,
  /** En las filas de la lista: lo de RR.HH. en una palabra; lo demás lo dice la línea de abajo. */
  corto = false,
): Pill {
  const enVisto = estado === 'solicitado' && vistoBueno === 'pendiente';
  if ((estado === 'solicitado' || estado === 'aprobado_jefe') && meToca) {
    // A RR.HH. le toca confirmar lo aprobado y registrarlo con la hoja firmada (ADR-100).
    const texto = enVisto
      ? 'Esperando tu visto bueno'
      : fase === 'por_confirmar'
        ? 'Por confirmar'
        : fase === 'falta_hoja'
          ? 'Esperando la hoja firmada'
          : fase === 'por_registrar'
            ? 'Por registrar'
            : 'Esperando tu aprobación';
    return { texto, ...AMARILLO };
  }
  switch (estado) {
    case 'solicitado':
      if (enVisto) return { texto: 'Esperando el visto bueno', ...AMARILLO };
      return { texto: tieneJefe ? 'Esperando al jefe' : 'Esperando a RR.HH.', ...AMARILLO };
    case 'aprobado_jefe':
      // Aprobado por el jefe: ya vale (ADR-099); RR.HH. confirma, se firma la hoja y se registra (ADR-100).
      if (fase === 'falta_hoja') return { texto: corto ? 'Confirmado' : 'Confirmado · falta la hoja firmada', fondo: '#e8f5e9', color: '#2e7d32' };
      if (fase === 'por_registrar') return { texto: corto ? 'Hoja enviada' : 'Confirmado · falta registrar', fondo: '#e8f5e9', color: '#2e7d32' };
      return { texto: corto ? 'Aprobado' : 'Aprobado · falta confirmar', fondo: '#e8f5e9', color: '#2e7d32' };
    case 'aprobado':
      return { texto: 'Registrado', fondo: '#ddf3dd', color: '#2e7d32' };
    case 'rechazado':
      return { texto: 'Rechazado', fondo: '#fdecec', color: '#b3261e' };
    default:
      return { texto: 'Cancelado', fondo: '#f1f3f7', color: '#6e6d73' };
  }
}

/** Las fechas del permiso son días sin hora: se leen del texto, sin pasar por la zona horaria. */
function partes(iso: string): { a: number; m: number; d: number } {
  return { a: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) };
}

/** "22 ago 2026", "6 – 18 sep 2026", "28 sep – 3 oct 2026", "28 dic 2026 – 3 ene 2027" */
export function rangoFechas(desde: string, hasta: string): string {
  const a = partes(desde);
  const b = partes(hasta);
  const mesA = MESES[a.m - 1];
  const mesB = MESES[b.m - 1];
  if (desde.slice(0, 10) === hasta.slice(0, 10)) return `${a.d} ${mesA} ${a.a}`;
  if (a.a === b.a && a.m === b.m) return `${a.d} – ${b.d} ${mesB} ${b.a}`;
  if (a.a === b.a) return `${a.d} ${mesA} – ${b.d} ${mesB} ${b.a}`;
  return `${a.d} ${mesA} ${a.a} – ${b.d} ${mesB} ${b.a}`;
}

/** Días corridos del rango, contando los dos extremos; medio día vale 0,5. */
export function diasCorridos(desde: string, hasta: string, medioDia: boolean): number {
  const dias = Math.round((Date.parse(hasta.slice(0, 10)) - Date.parse(desde.slice(0, 10))) / 86_400_000) + 1;
  return medioDia && dias === 1 ? 0.5 : dias;
}

/** Lo que hace falta de un permiso para decir cuánto dura (ADR-096). */
export interface PermisoDuracion {
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  mitad?: string | null;
  horaDesde?: string | null;
  horaHasta?: string | null;
  minutos?: number | null;
}

/** "28 oct 2026 · de 16:00 a 18:30", "28 oct 2026 · medio día por la tarde" o "6 – 18 sep 2026". */
export function cuandoPermiso(p: PermisoDuracion): string {
  const fechas = rangoFechas(p.fechaDesde, p.fechaHasta);
  const extra = textoDuracion(p);
  return extra && p.fechaDesde.slice(0, 10) === p.fechaHasta.slice(0, 10) ? `${fechas} · ${extra}` : fechas;
}

/** Cuánto dura, corto: "2 h 30 min" un permiso por horas; "medio día" o "3 días" (corridos) los demás. */
export function duracionPermiso(p: PermisoDuracion): string {
  if (esPorHoras(p)) return p.minutos ? textoHoras(p.minutos) : `de ${p.horaDesde} a ${p.horaHasta}`;
  return duracion(diasCorridos(p.fechaDesde, p.fechaHasta, p.medioDia));
}

/** "medio día", "1 día", "13 días" */
export function duracion(dias: number): string {
  if (dias === 0.5) return 'medio día';
  const n = Number.isInteger(dias) ? String(dias) : dias.toFixed(1).replace('.', ',');
  return `${n} ${dias === 1 ? 'día' : 'días'}`;
}

/** "Dom 6 sep" (un día sin hora) */
export function diaCorto(iso: string): string {
  const { a, m, d } = partes(iso);
  return `${DIAS_SEMANA[new Date(a, m - 1, d).getDay()]} ${d} ${MESES[m - 1]}`;
}

/** "Septiembre 2026" */
export function mesLargo(anio: number, mes: number): string {
  return `${MESES_LARGOS[mes]} ${anio}`;
}

/** "26 sep" (un momento: fecha local) */
export function diaMes(iso: string): string {
  const f = new Date(iso);
  return `${f.getDate()} ${MESES[f.getMonth()]}`;
}

/** "26 sep · 12:24" */
export function diaMesHora(iso: string): string {
  const f = new Date(iso);
  return `${diaMes(iso)} · ${String(f.getHours()).padStart(2, '0')}:${String(f.getMinutes()).padStart(2, '0')}`;
}

/** "hace un momento", "hace 5 min", "hace 3 h", "hace 2 días", "hace 3 meses" */
export function haceCuanto(iso: string, ahora = Date.now()): string {
  const min = Math.max(0, Math.floor((ahora - Date.parse(iso)) / 60_000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 31) return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
  const meses = Math.floor(d / 30);
  return `hace ${meses} ${meses === 1 ? 'mes' : 'meses'}`;
}

/** "OFICINA_CENTRAL" -> "Oficina Central" */
export function nombreSucursal(nombre: string | undefined, codigo: string): string {
  if (!nombre) return codigo;
  return nombre
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join(' ');
}

/** El nombre formal de cada tipo, con tildes (formulario y hoja impresa). */
export const NOMBRE_TIPO: Record<string, string> = {
  vacacion: 'Vacación',
  permiso_goce: 'Permiso con goce de haber',
  permiso_sin_goce: 'Permiso sin goce de haber',
  a_cuenta_vacacion: 'A cuenta de vacación',
  licencia_medica: 'Licencia médica',
  compensacion: 'Compensación',
  cumpleanos: 'Medio día de cumpleaños',
  otro: 'Otro',
  permiso: 'Permiso (por calificar)',
};

const DIAS_LARGOS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** "Domingo 27/09/2026" (un día sin hora) */
export function diaLargo(iso: string): string {
  const { a, m, d } = partes(iso);
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${DIAS_LARGOS[new Date(a, m - 1, d).getDay()]} ${dos(d)}/${dos(m)}/${a}`;
}

const UNIDADES = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const DIEZ_A_VEINTINUEVE = [
  'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiún', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** 4 -> "cuatro", 21 -> "veintiún", 100 -> "cien" (para "4 (cuatro) días", hasta 999). */
export function enLetras(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 999) return String(n);
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  let texto = '';
  if (resto >= 10 && resto < 30) texto = DIEZ_A_VEINTINUEVE[resto - 10]!;
  else if (resto >= 30) texto = DECENAS[Math.floor(resto / 10)]! + (resto % 10 ? ` y ${UNIDADES[resto % 10]}` : '');
  else texto = UNIDADES[resto]!;
  return [CENTENAS[c], texto].filter(Boolean).join(' ');
}

/** "4 (cuatro) días", "1 (un) día", "Medio día" */
export function duracionFormal(dias: number): string {
  if (dias === 0.5) return 'Medio día';
  return `${dias} (${enLetras(dias)}) ${dias === 1 ? 'día' : 'días'}`;
}

/** "2 (dos) horas y 30 (treinta) minutos", "45 (cuarenta y cinco) minutos": la hoja impresa de un permiso por horas (ADR-096). */
export function horasFormal(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  // "Hora" es femenino: "1 (una) hora"; "un" queda para "1 (un) minuto".
  const horas = h ? `${h} (${h === 1 ? 'una' : enLetras(h)}) ${h === 1 ? 'hora' : 'horas'}` : '';
  const mins = m ? `${m} (${enLetras(m)}) ${m === 1 ? 'minuto' : 'minutos'}` : '';
  return [horas, mins].filter(Boolean).join(' y ') || '0 minutos';
}
