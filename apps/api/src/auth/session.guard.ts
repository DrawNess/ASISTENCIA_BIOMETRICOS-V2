import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AuthService, type SesionActual } from './auth.service';
import { SESSION_COOKIE } from '../config';

/**
 * El token de la sesion: la cookie en la web, `Authorization: Bearer` en la
 * app del celular (ADR-066).
 */
export function tokenDeSesion(request: FastifyRequest): string | undefined {
  const cookie = request.cookies?.[SESSION_COOKIE];
  if (cookie) return cookie;
  const auth = request.headers.authorization;
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim() || undefined;
  return undefined;
}

/** Valida la sesion y adjunta `request.usuario` (y `request.sesion`: web o app, y el celular). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = tokenDeSesion(request);
    if (!token) throw new UnauthorizedException('Sesion no iniciada');

    const sesion = await this.auth.sesionDe(token);
    if (!sesion) throw new UnauthorizedException('Sesion expirada');

    const r = request as FastifyRequest & { usuario: typeof sesion.usuario; sesion: SesionActual };
    r.usuario = sesion.usuario;
    r.sesion = { cliente: sesion.cliente, celularId: sesion.celularId };
    return true;
  }
}
