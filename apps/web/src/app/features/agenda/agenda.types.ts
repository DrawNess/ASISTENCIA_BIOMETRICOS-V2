/** Tipos compartidos de la agenda (tareas y, desde Fase 3, eventos). */

export type PrioridadTarea = 'baja' | 'media' | 'alta' | 'urgente';
export type EstadoTarea = 'pendiente' | 'completada' | 'cancelada';

/**
 * Un usuario en la agenda. La foto llega plana (`fotoUrl`, en las listas para
 * elegir personas) o anidada como la trae Prisma (`empleado.ficha.fotoUrl`, en
 * tareas, eventos y citas): se lee con `fotoDe()` de core/avatar.
 */
export interface UsuarioMinDto {
  id: number;
  nombreCompleto: string | null;
  email: string;
  fotoUrl?: string | null;
  empleado?: { ficha?: { fotoUrl?: string | null } | null } | null;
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

// Semaforo de prioridad (mismos colores que la API pinta en el calendario);
// el azul queda para eventos y el teal para citas.
export const PRIORIDADES: Array<{ value: PrioridadTarea; label: string; color: string }> = [
  { value: 'baja', label: 'Baja', color: '#57606a' },
  { value: 'media', label: 'Media', color: '#6abf69' },
  { value: 'alta', label: 'Alta', color: '#f28c38' },
  { value: 'urgente', label: 'Urgente', color: '#d10000' },
];

export function colorPrioridad(p: PrioridadTarea): string {
  return PRIORIDADES.find((x) => x.value === p)?.color ?? '#57606a';
}

export function nombreDe(u: UsuarioMinDto | null | undefined): string {
  return u?.nombreCompleto || u?.email || '';
}
