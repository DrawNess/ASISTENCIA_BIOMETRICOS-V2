import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermisoClave, Rol, UsuarioSesion } from '@asistencia/shared';

export const ROLES_KEY = 'roles';
export const PERMISO_KEY = 'permiso';

/** Restringe una ruta a los roles listados. Usar junto a SessionGuard. */
export const Roles = (...roles: Rol[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Exige un permiso del catalogo (ADR-029): pasa quien tiene alguno de los
 * listados. Es lo que el admin ajusta por rol y por usuario. Usar junto a
 * SessionGuard; en el metodo pisa lo declarado en la clase.
 */
export const Permiso = (...claves: PermisoClave[]) => SetMetadata(PERMISO_KEY, claves);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ usuario?: UsuarioSesion }>();
    const usuario = request.usuario;
    const permisos = this.reflector.getAllAndOverride<PermisoClave[] | undefined>(PERMISO_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (permisos && permisos.length > 0) {
      if (!usuario || !permisos.some((p) => usuario.permisos.includes(p))) {
        throw new ForbiddenException('No tienes permiso para esta accion');
      }
      return true;
    }
    const roles = this.reflector.getAllAndOverride<Rol[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    if (!usuario || !roles.includes(usuario.rol)) {
      throw new ForbiddenException('No tienes permiso para esta accion');
    }
    return true;
  }
}
