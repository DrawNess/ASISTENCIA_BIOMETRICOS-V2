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
import { primerDiaVisible } from '../reportes/historial-propio';
import { PrismaService } from '../prisma/prisma.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha invalida (YYYY-MM-DD)');

/** Lo que RRHH elige al calificar un permiso (ADR-063). */
const CALIFICACIONES = ['permiso_goce', 'permiso_sin_goce', 'licencia_medica', 'a_cuenta_vacacion', 'otro'] as const;

const solicitudSchema = z.object({
  /** La persona pide 'permiso' o 'vacacion'; los demas tipos los pone RRHH (ADR-063). */
  tipo: z.enum(['permiso', 'vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro', 'a_cuenta_vacacion']),
  /** De que se trata el permiso, para orientar a RRHH. */
  pista: z.enum(['salud', 'tramite', 'familiar', 'personal']).optional(),
  fechaDesde: FECHA,
  fechaHasta: FECHA,
  medioDia: z.boolean().default(false),
  motivo: z.string().trim().min(3, 'El motivo es obligatorio (minimo 3 caracteres)'),
  empleadoId: z.number().int().optional(),
  documento: z.enum(['formulario', 'cronica', 'otro']).optional(),
  documentoDetalle: z.string().trim().max(200).optional(),
});

const aprobacionSchema = z.object({
  /** RRHH, al aprobar un permiso sin calificar, elige el tipo (ADR-063). */
  calificacion: z.enum(CALIFICACIONES).optional(),
});

const diasHabilesSchema = z.object({
  desde: FECHA,
  hasta: FECHA,
  empleadoId: z.coerce.number().int().positive().optional(),
});

const rechazoSchema = z.object({
  motivo: z.string().trim().min(3, 'El motivo del rechazo es obligatorio'),
});

const mensajeSchema = z.object({
  cuerpo: z.string().trim().min(1, 'El mensaje no puede estar vacio').max(4000),
});

/** RRHH corrige la solicitud; la razon es obligatoria porque se imprime. */
const correccionSchema = z
  .object({
    tipo: z.enum(['vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro', 'a_cuenta_vacacion']).optional(),
    fechaDesde: FECHA.optional(),
    fechaHasta: FECHA.optional(),
    medioDia: z.boolean().optional(),
    motivo: z.string().trim().min(3).optional(),
    razon: z
      .string({ message: 'Explica por que se corrige' })
      .trim()
      .min(3, 'Explica por que se corrige (minimo 3 caracteres)')
      .max(500),
  })
  .refine(
    (v) =>
      v.tipo !== undefined ||
      v.fechaDesde !== undefined ||
      v.fechaHasta !== undefined ||
      v.medioDia !== undefined ||
      v.motivo !== undefined,
    'No enviaste ningun campo para corregir',
  );

/** Los filtros llegan por querystring, asi que todo entra como texto. */
const historialSchema = z.object({
  eje: z.enum(['permiso', 'solicitud', 'aprobacion']).optional(),
  desde: FECHA.optional(),
  hasta: FECHA.optional(),
  estado: z
    .enum(['solicitado', 'aprobado_jefe', 'aprobado', 'rechazado', 'cancelado'])
    .optional(),
  tipo: z
    .enum(['vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro'])
    .optional(),
  empleadoId: z.coerce.number().int().positive().optional(),
  areaId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(120).optional(),
});

/** Descarta los vacios antes de validar: `?estado=` no debe romper. */
function parseFiltros<T>(schema: z.ZodType<T>, query: Record<string, string>): T {
  const limpio = Object.fromEntries(
    Object.entries(query).filter(([, v]) => v !== undefined && v !== ''),
  );
  const r = schema.safeParse(limpio);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Filtros invalidos');
  return r.data;
}

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class PermisosController {
  constructor(
    private readonly permisos: PermisosService,
    private readonly reportes: ReportesService,
    private readonly prisma: PrismaService,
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

  /**
   * Historial: lo que ya paso, con la hora de cada aprobacion y su criterio.
   * El alcance lo decide el rol (rrhh/admin toda la empresa; jefe su area).
   */
  @Get('permisos/historial')
  historial(@UsuarioActual() u: UsuarioSesion, @Query() query: Record<string, string>) {
    const f = parseFiltros(historialSchema, query);
    return this.permisos.historial(u, f);
  }

  /** A quien le va a llegar mi solicitud (se muestra antes de enviarla). */
  @Get('permisos/cadena')
  cadena(@UsuarioActual() u: UsuarioSesion, @Query('empleadoId') empleadoId?: string) {
    const id = empleadoId ? Number.parseInt(empleadoId, 10) : undefined;
    return this.permisos.cadenaDe(u, Number.isNaN(id) ? undefined : id);
  }

  /**
   * Dias habiles de un rango y los dias que no se trabajan (ADR-085), para el
   * calendario de la web y de la app. Va antes de permisos/:id para que no se
   * lea como un id.
   */
  @Get('permisos/dias-habiles')
  diasHabiles(@UsuarioActual() u: UsuarioSesion, @Query() query: Record<string, string>) {
    const r = diasHabilesSchema.safeParse(query);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.diasHabiles(u, r.data);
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

  /** Correccion de RRHH (ej: de permiso con goce a cuenta de vacacion). */
  @Post('permisos/:id/corregir')
  @HttpCode(200)
  corregir(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const r = correccionSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.corregir(u, id, r.data);
  }

  @Post('permisos/:id/aprobar')
  @HttpCode(200)
  aprobar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = aprobacionSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.aprobar(u, id, r.data.calificacion);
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
    if (!u.empleadoId) return { vinculado: false as const, empleado: null, desdeVisible: null };
    // Sin permiso para el historial (ADR-076) se ve del 1 del mes en curso en adelante.
    const desdeVisible = await primerDiaVisible(this.prisma, u);
    if (desdeVisible && hasta < desdeVisible) return { vinculado: true as const, empleado: null, desdeVisible };
    const empleados = await this.reportes.construir(u.empresaId, desdeVisible && desde < desdeVisible ? desdeVisible : desde, hasta, {
      empleadoId: u.empleadoId,
    });
    return { vinculado: true as const, empleado: empleados[0] ?? null, desdeVisible };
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
