/** Tipos compartidos de la agenda (tareas y, desde Fase 3, eventos). */

export type PrioridadTarea = 'baja' | 'media' | 'alta' | 'urgente';
export type EstadoTarea = 'pendiente' | 'completada' | 'cancelada';

export interface UsuarioMinDto {
  id: number;
  nombreCompleto: string | null;
  email: string;
}

export interface TareaDto {
  id: number;
  titulo: string;
  descripcion: string | null;
  prioridad: PrioridadTarea;
  estado: EstadoTarea;
  /** ISO date (YYYY-MM-DD...) o null. */
  fechaLimite: string | null;
  asignadoId: number;
  creadaPorId: number;
  pomodoros: number;
  completadaEn: string | null;
  asignado: UsuarioMinDto;
  creadaPor: UsuarioMinDto;
  area: { id: number; nombre: string; color: string | null } | null;
}

export const PRIORIDADES: Array<{ value: PrioridadTarea; label: string; color: string }> = [
  { value: 'baja', label: 'Baja', color: '#57606a' },
  { value: 'media', label: 'Media', color: '#29a8e0' },
  { value: 'alta', label: 'Alta', color: '#f28c38' },
  { value: 'urgente', label: 'Urgente', color: '#d10000' },
];

export function colorPrioridad(p: PrioridadTarea): string {
  return PRIORIDADES.find((x) => x.value === p)?.color ?? '#57606a';
}

export function nombreDe(u: UsuarioMinDto | null | undefined): string {
  return u?.nombreCompleto || u?.email || '';
}
