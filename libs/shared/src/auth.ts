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
}
