/** Lo que comparten las pantallas de las marcas desde el celular (ADR-066). */

export type EstadoMarcaFuera = 'por_revisar' | 'aceptada' | 'rechazada';
export type EstadoCelular = 'activo' | 'inactivo' | 'pendiente' | 'rechazado' | 'revocado';

/** Una marca hecha desde el celular, con su foto, su mapa y la revisión. */
export interface MarcaFueraFila {
  id: number;
  fecha: string;
  hora: string;
  latitud: number;
  longitud: number;
  precisionM: number;
  mapa: string;
  alertas: Array<{ codigo: string; texto: string }>;
  /** Dónde estaba o qué estaba haciendo; null en las de una app anterior (ADR-105). */
  comentario: string | null;
  estado: EstadoMarcaFuera;
  foto: string | null;
  fotoBorrada: boolean;
  revisadoPor: string | null;
  revisadoEn: string | null;
  motivoRechazo: string | null;
  celular: string | null;
  puedeRevisar?: boolean;
}

/** Un celular desde el que alguien entra a la app. */
export interface CelularDto {
  id: number;
  estado: EstadoCelular;
  nombre: string | null;
  plataforma: string | null;
  versionApp: string | null;
  motivo: string | null;
  creado: string;
  ultimoUso: string | null;
  resueltoPor: string | null;
  resueltoEn: string | null;
}

/** GET /marcas-fuera/persona/:empleadoId: lo del celular de una persona, para su ficha. */
export interface CelularPersonaDto {
  empleado: { id: number; nombre: string };
  hoy: string;
  desde: string;
  hasta: string;
  propia: boolean;
  puedeRevisar: boolean;
  /** RRHH: da o quita el permiso y aprueba los celulares. */
  gestiona: boolean;
  tieneUsuario: boolean;
  habilitado: boolean;
  celulares: CelularDto[];
  hoyMarcas: Array<{
    hora: string;
    origen: 'biometrico' | 'manual' | 'api' | 'movil';
    lugar: string | null;
    motivo: string | null;
    movil: MarcaFueraFila | null;
  }>;
  marcas: MarcaFueraFila[];
}

/** GET /celulares/personas: quién marca desde el celular (RRHH). */
export interface PersonaCelularDto {
  usuarioId: number;
  empleadoId: number;
  nombre: string;
  cargo: string | null;
  /** Foto de perfil (la de su ficha). */
  fotoUrl?: string | null;
  area: string | null;
  sucursal: string;
  habilitado: boolean;
  propio: boolean;
  celulares: CelularDto[];
  ultimaMarca: string | null;
}

export const ESTADO_MARCA: Record<EstadoMarcaFuera, string> = {
  por_revisar: 'Por revisar',
  aceptada: 'Aceptada',
  rechazada: 'Rechazada',
};

export const ESTADO_CELULAR: Record<EstadoCelular, string> = {
  activo: 'Marca desde este',
  inactivo: 'Solo entra a la app',
  pendiente: 'Pide marcar desde este',
  rechazado: 'Rechazado',
  revocado: 'Dado de baja',
};

export const ORIGEN_MARCA: Record<string, string> = {
  biometrico: 'Biométrico',
  manual: 'Manual',
  api: 'Importada',
  movil: 'Celular',
};

/** "09/10 08:43" de una fecha ISO. */
export function cuandoCorto(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "2026-10-09" -> "09/10/2026". */
export function fechaCorta(f: string): string {
  const [y, m, d] = f.split('-');
  return `${d}/${m}/${y}`;
}
