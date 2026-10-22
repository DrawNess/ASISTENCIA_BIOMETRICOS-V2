import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import type { SesionActual } from '../auth/auth.service';
import { RolesGuard } from '../auth/roles.guard';
import { SessionGuard } from '../auth/session.guard';
import { SesionDelRequest, UsuarioActual } from '../auth/usuario.decorator';
import { TerminosService } from './terminos.service';

const aceptarSchema = z.object({ version: z.string().trim().min(1).max(40) });

/**
 * Términos de uso y aviso de privacidad (ADR-084). Cualquier sesión lee el
 * texto y acepta lo suyo; RR.HH. ve si cada persona ya aceptó.
 */
@Controller('terminos')
@UseGuards(SessionGuard, RolesGuard)
export class TerminosController {
  constructor(private readonly terminos: TerminosService) {}

  /** El texto vigente y si quien pregunta ya lo aceptó. */
  @Get()
  estado(@UsuarioActual() u: UsuarioSesion) {
    return this.terminos.estado(u);
  }

  /** Acepta la versión que se mostró (la web o la app la mandan de vuelta). */
  @Post('aceptar')
  aceptar(@UsuarioActual() u: UsuarioSesion, @SesionDelRequest() s: SesionActual, @Body() body: unknown, @Req() req: FastifyRequest) {
    const parsed = aceptarSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Falta la versión de los términos');
    return this.terminos.aceptar(u, s, parsed.data.version, req.ip);
  }

  /** Si la persona aceptó (RR.HH. en la página de la persona, o uno mismo). */
  @Get('persona/:empleadoId')
  dePersona(@UsuarioActual() u: UsuarioSesion, @Param('empleadoId', ParseIntPipe) empleadoId: number) {
    return this.terminos.dePersona(u, empleadoId);
  }
}
