import { BadRequestException, Controller, ForbiddenException, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { AreasService } from '../config/areas.service';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { ReportesService, type EmpleadoReporte, type FiltrosReporte } from './reportes.service';
import { ExcelService } from './excel.service';
import { FirmasService, type HojaFirma } from './firmas.service';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

@Controller('reportes')
@UseGuards(SessionGuard, RolesGuard)
export class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly excel: ExcelService,
    private readonly areas: AreasService,
    private readonly firmas: FirmasService,
  ) {}

  /**
   * Las hojas de asistencia que imprime quien pregunta para hacerlas firmar (ADR-133): la
   * de su sucursal si es su responsable, la de su gente de LPZ si es su jefe directo, y
   * todas para RR.HH. Sin hojas, la lista viene vacia y la web esconde «Para firmar».
   */
  @Get('firmas')
  async misFirmas(
    @UsuarioActual() u: UsuarioSesion,
  ): Promise<{ hojas: Array<Omit<HojaFirma, 'empleadoIds'> & { personas: Array<{ empleadoId: number; nombre: string; cargo: string | null }> }> }> {
    const hojas = await this.firmas.deUsuario(u);
    const ids = hojas.flatMap((h) => h.empleadoIds);
    const filas = ids.length
      ? await this.firmas.personas(u.empresaId, ids)
      : [];
    const porId = new Map(filas.map((p) => [p.empleadoId, p]));
    return {
      hojas: hojas.map(({ empleadoIds, ...h }) => ({
        ...h,
        personas: empleadoIds
          .map((id) => porId.get(id))
          .filter((p): p is NonNullable<typeof p> => !!p)
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      })),
    };
  }

  /** La asistencia de las personas de una hoja para firmar, para imprimirla (ADR-133). */
  @Get('firmas/:clave')
  async hojaFirma(
    @UsuarioActual() u: UsuarioSesion,
    @Param('clave') clave: string,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
  ): Promise<{ hoja: Omit<HojaFirma, 'empleadoIds'>; desde: string; hasta: string; empleados: EmpleadoReporte[] }> {
    const filtros = this.validar(desde, hasta);
    const hoja = (await this.firmas.deUsuario(u)).find((h) => h.clave === clave);
    if (!hoja) throw new ForbiddenException('Esa hoja no la imprimes tú');
    const { empleadoIds, ...resto } = hoja;
    const empleados = await this.reportes.construir(u.empresaId, desde, hasta, { ...filtros, empleadoIds });
    return { hoja: resto, desde, hasta, empleados };
  }

  /**
   * Hasta donde ve quien pide (ADR-086): con reportes.ver, toda la empresa; con
   * reportes.equipo, su gente segun el organigrama (quienes lo tienen en algun
   * escalon de su cadena de mando, como Mi equipo y la Agenda) y el mismo. Sin
   * gente a cargo no ve a nadie.
   */
  private async acotar(u: UsuarioSesion, filtros: FiltrosReporte): Promise<FiltrosReporte> {
    if (tiene(u, 'reportes.ver')) return filtros;
    const equipo = await this.areas.equipoDe(u.empresaId, u.id);
    const ids = u.empleadoId ? [...equipo.empleadoIds, u.empleadoId] : equipo.empleadoIds;
    return { ...filtros, empleadoIds: ids };
  }

  @Get()
  @Permiso('reportes.ver', 'reportes.equipo')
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
    const empleados = await this.reportes.construir(usuario.empresaId, desde, hasta, await this.acotar(usuario, filtros));
    return { desde, hasta, empleados };
  }

  @Get('excel')
  @Permiso('reportes.ver', 'reportes.equipo')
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
    const empleados = await this.reportes.construir(usuario.empresaId, desde, hasta, await this.acotar(usuario, filtros));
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
