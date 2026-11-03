import { z } from 'zod';
import { ROLES } from './roles';

/** Contratos de gestion de usuarios y contrasenas (los usan web y api). */

const passwordFuerte = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

export const crearUsuarioSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email invalido'),
  password: passwordFuerte,
  rol: z.enum(ROLES),
  nombreCompleto: z.string().trim().max(120).nullable().optional(),
  empleadoId: z.number().int().positive().nullable().optional(),
  canEditMarks: z.boolean().optional(),
});
export type CrearUsuarioInput = z.infer<typeof crearUsuarioSchema>;

export const editarUsuarioSchema = z.object({
  rol: z.enum(ROLES).optional(),
  nombreCompleto: z.string().trim().max(120).nullable().optional(),
  empleadoId: z.number().int().positive().nullable().optional(),
  /** La persona del ERP de una cuenta sin ficha (ADR-102): 'HR-EMP-00045'. */
  erpEmpleado: z.string().trim().min(1).max(60).nullable().optional(),
  canEditMarks: z.boolean().optional(),
  activo: z.boolean().optional(),
});
export type EditarUsuarioInput = z.infer<typeof editarUsuarioSchema>;

export const resetPasswordSchema = z.object({
  password: passwordFuerte,
});

export const cambiarPasswordSchema = z.object({
  actual: z.string().min(1, 'Ingresa tu contraseña actual'),
  nueva: passwordFuerte,
});
export type CambiarPasswordInput = z.infer<typeof cambiarPasswordSchema>;
