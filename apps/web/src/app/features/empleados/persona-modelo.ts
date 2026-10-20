/** Lo que comparten la página de una persona y su pestaña Resumen (2026-10-20). */
import type { FichaDto } from '../perfil/ficha-trabajador';

/** `GET /empleados/:id/ficha`: la ficha con quién es, a quién reporta y qué manda el ERP. */
export interface FichaPersona {
  id: number;
  pin: string;
  nombre: string;
  activo: boolean;
  sucursal: { codigo: string; nombre: string };
  area: { nombre: string; color: string | null } | null;
  ficha: FichaDto | null;
  puedeEditar: boolean;
  jefeDirecto: { nombres: string; via: string } | null;
  aprueba?: { nombres: string; via: string } | null;
  erp?: {
    empleado: string;
    nombre: string | null;
    camposBloqueados: string[];
    datosTraidos: string | null;
    camposSoloErp: string[];
  } | null;
}

/**
 * Lo que viene del equipo o de la configuración en mayúsculas y con puntos o guiones bajos
 * ("OFICINA_CENTRAL", "Alejandro.Larrea") se lee como nombre: "Oficina Central", "Alejandro Larrea".
 */
export function bonito(texto: string): string {
  return texto
    .replace(/[._]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((x) =>
      x
        .split('-')
        .map((y) => (y === y.toUpperCase() ? y.charAt(0) + y.slice(1).toLocaleLowerCase('es') : y))
        .join('-'),
    )
    .join(' ');
}

/** "12 de marzo de 2024". */
export function fechaLarga(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}
