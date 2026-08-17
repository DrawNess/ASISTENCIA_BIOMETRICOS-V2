import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AuthService } from './auth.service';
import { SESSION_COOKIE } from '../config';

/** Valida la cookie de sesion y adjunta `request.usuario`. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = request.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException('Sesion no iniciada');

    const usuario = await this.auth.usuarioDeSesion(token);
    if (!usuario) throw new UnauthorizedException('Sesion expirada');

    (request as FastifyRequest & { usuario: typeof usuario }).usuario = usuario;
    return true;
  }
}
