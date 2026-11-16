import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  MethodNotAllowedException,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AlcanceLlave } from '@asistencia/domain';
import { LlavesService, type LlaveDelPedido } from './llaves.service';

export const ALCANCE_KEY = 'alcance_llave';
/** Para la ruta que solo dice que la llave vale: no pide ningun alcance en particular. */
export const CUALQUIER_ALCANCE = '*';

/** Lo que la llave tiene que poder leer para esta ruta. Sin esto la ruta no abre con ninguna llave. */
export const Alcance = (alcance: AlcanceLlave | typeof CUALQUIER_ALCANCE) => SetMetadata(ALCANCE_KEY, alcance);

/** La llave con la que llego el pedido (requiere LlaveGuard). */
export const LlaveActual = createParamDecorator((_d: unknown, ctx: ExecutionContext): LlaveDelPedido => {
  return ctx.switchToHttp().getRequest<{ llave: LlaveDelPedido }>().llave;
});

/**
 * Lo que entra por /integracion (ADR-118): cada pedido trae su llave
 * (`Authorization: token clave:secreto`), sin sesion ni cookie. Solo lectura,
 * y solo lo que la llave tiene en sus alcances. Este guard no se usa en el
 * resto de la API, y SessionGuard no acepta llaves: una llave no abre nada mas.
 */
@Injectable()
export class LlaveGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly llaves: LlavesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest & { llave?: LlaveDelPedido }>();
    // Aunque algun dia se agregue aca una ruta que escriba, con una llave no pasa.
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new MethodNotAllowedException('La integracion es de solo lectura');
    }
    const alcance = this.reflector.getAllAndOverride<string | undefined>(ALCANCE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const llave = await this.llaves.verificar(request.headers.authorization);
    if (!llave) throw new UnauthorizedException('Llave de integracion invalida');

    const esperar = this.llaves.contar(llave.id);
    if (esperar > 0) {
      void http.getResponse<FastifyReply>().header('Retry-After', String(esperar));
      throw new HttpException(`Demasiados pedidos: vuelve a intentar en ${esperar} s`, HttpStatus.TOO_MANY_REQUESTS);
    }

    // Una ruta sin alcance declarado no abre: se cierra por defecto.
    if (!alcance) throw new ForbiddenException('Ruta sin alcance');
    if (alcance !== CUALQUIER_ALCANCE && !llave.alcances.includes(alcance as AlcanceLlave)) {
      throw new ForbiddenException(`La llave no tiene el alcance "${alcance}"`);
    }
    request.llave = llave;
    return true;
  }
}
