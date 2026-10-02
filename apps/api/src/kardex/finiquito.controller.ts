import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { FiniquitoService } from './finiquito.service';

const ajusteSchema = z.object({ mostrarAPersona: z.boolean() });

/**
 * Finiquito estimado (fase 7, ADR-058). Lo ven el admin y, si se prende la
 * opcion, la persona el suyo. Los permisos se revisan en el servicio.
 */
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class FiniquitoController {
  constructor(private readonly finiquito: FiniquitoService) {}

  @Get('mi-ficha/finiquito')
  mio(@UsuarioActual() u: UsuarioSesion) {
    return this.finiquito.mio(u);
  }

  @Get('empleados/:id/finiquito')
  de(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.finiquito.de(u, id);
  }

  @Get('config/finiquito')
  ajuste(@UsuarioActual() u: UsuarioSesion) {
    return this.finiquito.ajuste(u.empresaId);
  }

  @Put('config/finiquito')
  guardar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = ajusteSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
    return this.finiquito.guardarAjuste(u, r.data);
  }
}
