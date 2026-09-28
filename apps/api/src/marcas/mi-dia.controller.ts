import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { MarcasService } from './marcas.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Autoservicio: las marcas de un dia PROPIO con su origen (biometrico, manual,
 * celular), el equipo y la sucursal donde se marco, y las correcciones que
 * hizo RRHH ese dia. Solo lectura; lo usa el panel del dia de Mi asistencia
 * (ADR-041). Cada uno ve lo suyo: el empleado sale de la sesion.
 */
@Controller('mi-asistencia')
@UseGuards(SessionGuard, RolesGuard)
export class MiDiaController {
  constructor(private readonly marcas: MarcasService) {}

  @Get('dia')
  dia(@UsuarioActual() u: UsuarioSesion, @Query('fecha') fecha = '') {
    if (!FECHA.test(fecha) || Number.isNaN(new Date(`${fecha}T00:00:00Z`).getTime())) {
      throw new BadRequestException('Fecha invalida');
    }
    return this.marcas.miDia(u, fecha);
  }
}
