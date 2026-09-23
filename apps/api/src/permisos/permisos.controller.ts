import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { PermisosService } from './permisos.service';
import { ReportesService } from '../reportes/reportes.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha invalida (YYYY-MM-DD)');

const solicitudSchema = z.object({
  tipo: z.enum(['vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro']),
  fechaDesde: FECHA,
  fechaHasta: FECHA,
  medioDia: z.boolean().default(false),
  motivo: z.string().trim().min(3, 'El motivo es obligatorio (minimo 3 caracteres)'),
  empleadoId: z.number().int().optional(),
});

const rechazoSchema = z.object({
  motivo: z.string().trim().min(3, 'El motivo del rechazo es obligatorio'),
});

const mensajeSchema = z.object({
  cuerpo: z.string().trim().min(1, 'El mensaje no puede estar vacio').max(4000),
});

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class PermisosController {
  constructor(
    private readonly permisos: PermisosService,
    private readonly reportes: ReportesService,
  ) {}

  @Post('permisos')
  solicitar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = solicitudSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.solicitar(u, r.data);
  }

  @Get('permisos/mios')
  mios(@UsuarioActual() u: UsuarioSesion) {
    return this.permisos.mios(u);
  }

  @Get('permisos/bandeja')
  bandeja(@UsuarioActual() u: UsuarioSesion) {
    return this.permisos.bandeja(u);
  }

  /** A quien le va a llegar mi solicitud (se muestra antes de enviarla). */
  @Get('permisos/cadena')
  cadena(@UsuarioActual() u: UsuarioSesion, @Query('empleadoId') empleadoId?: string) {
    const id = empleadoId ? Number.parseInt(empleadoId, 10) : undefined;
    return this.permisos.cadenaDe(u, Number.isNaN(id) ? undefined : id);
  }

  /** Detalle para la pagina del permiso: solicitud + hilo + cadena de aprobacion. */
  @Get('permisos/:id')
  detalle(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.detalle(u, id);
  }

  @Post('permisos/:id/mensajes')
  @HttpCode(201)
  mensaje(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const r = mensajeSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.agregarMensaje(u, id, r.data.cuerpo);
  }

  @Post('permisos/:id/aprobar')
  @HttpCode(200)
  aprobar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.aprobar(u, id);
  }

  @Post('permisos/:id/rechazar')
  @HttpCode(200)
  rechazar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const r = rechazoSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.rechazar(u, id, r.data.motivo);
  }

  @Post('permisos/:id/cancelar')
  @HttpCode(200)
  cancelar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.cancelar(u, id);
  }

  // ---------- Autoservicio: mi asistencia ----------

  @Get('mi-asistencia')
  async miAsistencia(
    @UsuarioActual() u: UsuarioSesion,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
  ) {
    if (!FECHA.safeParse(desde).success || !FECHA.safeParse(hasta).success || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido');
    }
    // Una cuenta de staff sin empleado es un estado valido, no un error.
    if (!u.empleadoId) return { vinculado: false as const, empleado: null };
    const empleados = await this.reportes.construir(u.empresaId, desde, hasta, {
      empleadoId: u.empleadoId,
    });
    return { vinculado: true as const, empleado: empleados[0] ?? null };
  }

  // ---------- Notificaciones in-app ----------

  @Get('notificaciones/resumen')
  resumen(@UsuarioActual() u: UsuarioSesion) {
    return this.permisos.resumen(u);
  }

  @Get('notificaciones')
  notificaciones(@UsuarioActual() u: UsuarioSesion) {
    return this.permisos.notificaciones(u);
  }

  @Post('notificaciones/leidas')
  @HttpCode(200)
  async marcarLeidas(@UsuarioActual() u: UsuarioSesion) {
    await this.permisos.marcarLeidas(u);
    return { ok: true };
  }
}
