import { z } from 'zod';
import type { Rol } from './roles';

/** Contrato del login — lo usan el form Angular Y el endpoint Nest (doc 01). */
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email invalido'),
  password: z.string().min(1, 'La contrasena es obligatoria'),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** Usuario autenticado tal como viaja al frontend (GET /auth/me). */
export interface UsuarioSesion {
  id: number;
  empresaId: number;
  email: string;
  rol: Rol;
  nombreCompleto: string | null;
  empleadoId: number | null;
  canEditMarks: boolean;
  /** Permisos efectivos (ADR-029): lo que la API le deja hacer y la pantalla le muestra. */
  permisos: string[];
  /** Foto de perfil (la de su ficha); viene en /auth/me y en el login, no en cada pedido. */
  fotoUrl?: string | null;
  /** Le falta aceptar los términos vigentes (ADR-084); viene en /auth/me y en el login, como la foto. */
  terminosPendientes?: boolean;
  /** Entró con la clave inicial que le dio el admin y tiene que elegir una suya (ADR-093); como terminosPendientes. */
  debeCambiarClave?: boolean;
}

/**
 * Login de la app del celular (ADR-066). Ademas del email y la contrasena,
 * la app manda su celular: un identificador y un secreto que creo al
 * instalarse y guarda en el almacenamiento seguro (no es el IMEI, que las
 * apps no pueden leer). La respuesta trae el token para `Authorization: Bearer`.
 */
export const loginMovilSchema = loginSchema.extend({
  celular: z.object({
    instalacion: z.string().uuid('Identificador de celular invalido'),
    secreto: z.string().min(32).max(200),
    nombre: z.string().trim().max(120).optional(),
    plataforma: z.enum(['android', 'ios', 'web']).optional(),
    versionApp: z.string().trim().max(40).optional(),
  }),
});
export type LoginMovilInput = z.infer<typeof loginMovilSchema>;

export type EstadoCelular = 'activo' | 'inactivo' | 'pendiente' | 'rechazado' | 'revocado';

/** El celular de la sesion de la app. */
export interface CelularSesion {
  id: number;
  estado: EstadoCelular;
  nombre: string | null;
}

export interface LoginMovilRespuesta {
  token: string;
  expira: string;
  usuario: UsuarioSesion;
  celular: CelularSesion;
}
