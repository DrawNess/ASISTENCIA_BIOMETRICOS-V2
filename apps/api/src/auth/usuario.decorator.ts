import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';

/** Inyecta el usuario autenticado (requiere SessionGuard en la ruta). */
export const UsuarioActual = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UsuarioSesion => {
    const request = context.switchToHttp().getRequest<{ usuario: UsuarioSesion }>();
    return request.usuario;
  },
);
