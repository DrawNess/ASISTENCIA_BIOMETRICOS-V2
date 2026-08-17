import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Rol, UsuarioSesion } from '@asistencia/shared';

export const ROLES_KEY = 'roles';

/** Restringe una ruta a los roles listados. Usar junto a SessionGuard. */
export const Roles = (...roles: Rol[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Rol[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;

    const request = context.switchToHttp().getRequest<{ usuario?: UsuarioSesion }>();
    const usuario = request.usuario;
    if (!usuario || !roles.includes(usuario.rol)) {
      throw new ForbiddenException('No tienes permiso para esta accion');
    }
    return true;
  }
}
