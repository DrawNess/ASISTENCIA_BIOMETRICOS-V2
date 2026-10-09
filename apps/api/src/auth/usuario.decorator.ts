import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import type { SesionActual } from './auth.service';

/** Inyecta el usuario autenticado (requiere SessionGuard en la ruta). */
export const UsuarioActual = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UsuarioSesion => {
    const request = context.switchToHttp().getRequest<{ usuario: UsuarioSesion }>();
    return request.usuario;
  },
);

/** La sesion del request: web o app, y el celular de la app (ADR-066). Usar junto a SessionGuard. */
export const SesionDelRequest = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SesionActual => {
    const request = ctx.switchToHttp().getRequest<{ sesion?: SesionActual }>();
    return request.sesion ?? { cliente: 'web', celularId: null };
  },
);
