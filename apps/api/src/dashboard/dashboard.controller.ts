import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { DashboardService, type HoyDashboard, type MetricasDashboard } from './dashboard.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

@Controller('dashboard')
@UseGuards(SessionGuard, RolesGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** Solo hoy, liviano, para "Estado de mi equipo" del Inicio. */
  @Get('hoy')
  @Permiso('reportes.ver')
  hoy(@UsuarioActual() u: UsuarioSesion, @Query('dia') dia = ''): Promise<HoyDashboard> {
    if (!FECHA.test(dia)) throw new BadRequestException('Dia invalido (YYYY-MM-DD)');
    return this.dashboard.hoy(u.empresaId, dia);
  }

  @Get('metricas')
  @Permiso('reportes.ver')
  metricas(
    @UsuarioActual() u: UsuarioSesion,
    @Query('dia') dia = '',
    @Query('sucursalId') sucursalId?: string,
    @Query('dispositivoId') dispositivoId?: string,
  ): Promise<MetricasDashboard> {
    if (!FECHA.test(dia)) throw new BadRequestException('Dia invalido (YYYY-MM-DD)');
    return this.dashboard.metricas(
      u.empresaId,
      dia,
      sucursalId ? Number(sucursalId) : undefined,
      dispositivoId ? Number(dispositivoId) : undefined,
    );
  }
}
