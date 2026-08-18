import { BadRequestException, Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { ReportesService, type EmpleadoReporte, type FiltrosReporte } from './reportes.service';
import { ExcelService } from './excel.service';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

@Controller('reportes')
@UseGuards(SessionGuard, RolesGuard)
export class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly excel: ExcelService,
  ) {}

  @Get()
  @Roles('jefe_area', 'rrhh', 'admin')
  async periodo(
    @UsuarioActual() usuario: UsuarioSesion,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
    @Query('sucursalId') sucursalId?: string,
    @Query('areaId') areaId?: string,
    @Query('empleadoId') empleadoId?: string,
    @Query('q') q?: string,
    @Query('soloRetrasos') soloRetrasos?: string,
    @Query('dispositivoId') dispositivoId?: string,
  ): Promise<{ desde: string; hasta: string; empleados: EmpleadoReporte[] }> {
    const filtros = this.validar(
      desde,
      hasta,
      sucursalId,
      areaId,
      empleadoId,
      q,
      soloRetrasos,
      dispositivoId,
    );
    const empleados = await this.reportes.construir(usuario.empresaId, desde, hasta, filtros);
    return { desde, hasta, empleados };
  }

  @Get('excel')
  @Roles('jefe_area', 'rrhh', 'admin')
  async excelDescarga(
    @UsuarioActual() usuario: UsuarioSesion,
    @Res() res: FastifyReply,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
    @Query('sucursalId') sucursalId?: string,
    @Query('areaId') areaId?: string,
    @Query('q') q?: string,
    @Query('soloRetrasos') soloRetrasos?: string,
    @Query('dispositivoId') dispositivoId?: string,
  ): Promise<void> {
    const filtros = this.validar(
      desde,
      hasta,
      sucursalId,
      areaId,
      undefined,
      q,
      soloRetrasos,
      dispositivoId,
    );
    const empleados = await this.reportes.construir(usuario.empresaId, desde, hasta, filtros);
    const buf = await this.excel.construir(empleados, desde, hasta);
    res
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename="asistencia_${desde}_${hasta}.xlsx"`)
      .send(buf);
  }

  private validar(
    desde: string,
    hasta: string,
    sucursalId?: string,
    areaId?: string,
    empleadoId?: string,
    q?: string,
    soloRetrasos?: string,
    dispositivoId?: string,
  ): FiltrosReporte {
    if (!FECHA_RE.test(desde) || !FECHA_RE.test(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido (YYYY-MM-DD)');
    }
    return {
      sucursalId: sucursalId ? Number(sucursalId) : undefined,
      areaId: areaId ? Number(areaId) : undefined,
      empleadoId: empleadoId ? Number(empleadoId) : undefined,
      dispositivoId: dispositivoId ? Number(dispositivoId) : undefined,
      q: q?.trim() || undefined,
      soloRetrasos: soloRetrasos === '1' || soloRetrasos === 'true',
    };
  }
}
