import { Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { SessionGuard } from '../auth/session.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { EquipoService } from './equipo.service';

/**
 * Equipo / Mi equipo para la app (brief 7.13). Pasa quien ve a toda la
 * empresa (reportes.ver) o tiene gente a cargo (agenda.equipo o
 * permisos.aprobar); el servicio recorta a su equipo.
 */
@Controller('equipo')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('reportes.ver', 'agenda.equipo', 'permisos.aprobar')
export class EquipoController {
  constructor(private readonly equipo: EquipoService) {}

  /** Los numeros de hoy (o de `dia`) para la tarjeta del Inicio. */
  @Get('hoy')
  hoy(@UsuarioActual() u: UsuarioSesion, @Query('dia') dia?: string) {
    return this.equipo.hoy(u, dia);
  }

  /** Un dia, persona por persona, agrupado por area: En vivo (hoy) y Por dia. */
  @Get('asistencia')
  asistencia(@UsuarioActual() u: UsuarioSesion, @Query('fecha') fecha = '') {
    return this.equipo.asistencia(u, fecha);
  }

  /** La semana que contiene `desde`: la llegada de cada persona por dia. */
  @Get('semana')
  semana(@UsuarioActual() u: UsuarioSesion, @Query('desde') desde = '') {
    return this.equipo.semana(u, desde);
  }

  /** "Recordarle marcar": un aviso en la campana de esa persona. */
  @Post(':empleadoId/recordatorio')
  recordar(@UsuarioActual() u: UsuarioSesion, @Param('empleadoId', ParseIntPipe) empleadoId: number) {
    return this.equipo.recordar(u, empleadoId);
  }
}
