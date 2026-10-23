import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { RolesGuard } from '../auth/roles.guard';
import { SessionGuard } from '../auth/session.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AvisosService } from './avisos.service';

const avisosSchema = z.object({
  solicitudes: z.boolean().optional(),
  anuncios: z.boolean().optional(),
  cumpleanos: z.boolean().optional(),
});

/** Que avisos salen al celular (ADR-092): los interruptores de Configuracion → Notificaciones de la app. */
@Controller('notificaciones')
@UseGuards(SessionGuard, RolesGuard)
export class AvisosController {
  constructor(private readonly avisos: AvisosService) {}

  @Get('avisos')
  leer(@UsuarioActual() u: UsuarioSesion) {
    return this.avisos.deUsuario(u.id);
  }

  @Put('avisos')
  fijar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const parsed = avisosSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Avisos invalidos: van solicitudes, anuncios y cumpleanos como verdadero o falso');
    return this.avisos.fijar(u, parsed.data);
  }
}
