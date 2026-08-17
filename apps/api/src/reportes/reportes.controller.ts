import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { ReportesService, type EmpleadoReporte } from './reportes.service';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

@Controller('reportes')
@UseGuards(SessionGuard, RolesGuard)
export class ReportesController {
  constructor(private readonly reportes: ReportesService) {}

  @Get()
  @Roles('jefe_area', 'rrhh', 'admin')
  async periodo(
    @UsuarioActual() usuario: UsuarioSesion,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
    @Query('sucursalId') sucursalId?: string,
    @Query('areaId') areaId?: string,
    @Query('empleadoId') empleadoId?: string,
  ): Promise<{ desde: string; hasta: string; empleados: EmpleadoReporte[] }> {
    if (!FECHA_RE.test(desde) || !FECHA_RE.test(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido (YYYY-MM-DD)');
    }
    // F2: alcance por rol (jefe de area solo su area). F1: jefe+ ve todo.
    const empleados = await this.reportes.construir(usuario.empresaId, desde, hasta, {
      sucursalId: sucursalId ? Number(sucursalId) : undefined,
      areaId: areaId ? Number(areaId) : undefined,
      empleadoId: empleadoId ? Number(empleadoId) : undefined,
    });
    return { desde, hasta, empleados };
  }
}
