import { HttpErrorResponse } from '@angular/common/http';

/** Lo que todo el Inicio comparte: fechas, nombres de dias y meses, iniciales y colores. */

export const DIAS_SEMANA = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];
export const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Un permiso o una vacacion mia (/permisos/mios): lo usan Mis vacaciones y Mis solicitudes. */
export interface PermisoInicio {
  id: number;
  tipo: string;
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  /** Medio dia con su mitad, o unas horas (ADR-096). */
  mitad?: string | null;
  horaDesde?: string | null;
  horaHasta?: string | null;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
  /** Quienes aprueban la etapa 1; vacio = va directo a RR.HH. */
  aprobadorUsuarioIds?: number[];
  /** Si espera el visto bueno de su sede y de que cargo (ADR-097). */
  vistoBueno?: 'pendiente' | 'dado' | 'negado' | null;
  vistoBuenoVia?: string | null;
  creado?: string;
  /** RR.HH. confirmó y si llegó la hoja firmada (ADR-100). */
  confirmadoEn?: string | null;
  hojaFirmada?: { subido: string } | null;
}

export function isoDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDe(d);
}

/** Dias calendario del rango, ambos inclusive (mediodia para esquivar DST). */
export function diasEntre(desde: string, hasta: string): number {
  const a = new Date(`${desde.slice(0, 10)}T12:00:00`);
  const b = new Date(`${hasta.slice(0, 10)}T12:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
}

/** "14 oct" */
export function fechaCorta(fecha: string): string {
  const d = new Date(`${fecha.slice(0, 10)}T12:00:00`);
  return `${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}`;
}

export function capitalizar(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function iniciales(nombre: string): string {
  const partes = nombre.split(/[\s.,_-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** Color de fondo para las iniciales cuando no hay foto (siempre el mismo por persona). */
export function colorAvatar(nombre: string): string {
  const paleta = [
    '#0b4db5',
    '#29a8e0',
    '#21b0a0',
    '#c98a00',
    '#e0782f',
    '#3fa34d',
    '#6a3fd1',
    '#d1435b',
  ];
  let h = 0;
  for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) | 0;
  return paleta[Math.abs(h) % paleta.length]!;
}

export function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salió mal';
}
