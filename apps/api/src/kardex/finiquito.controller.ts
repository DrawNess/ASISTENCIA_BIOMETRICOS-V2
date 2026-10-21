import { Controller, Get, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { FiniquitoService } from './finiquito.service';

/**
 * Finiquito estimado (fase 7, ADR-058; solo el admin desde ADR-082). Los
 * permisos se revisan en el servicio.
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
}
