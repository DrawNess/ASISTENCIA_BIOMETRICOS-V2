import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { PermisosService } from './permisos.service';
import { ReportesService } from '../reportes/reportes.service';
import { primerDiaVisible } from '../reportes/historial-propio';
import { PrismaService } from '../prisma/prisma.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha invalida (YYYY-MM-DD)');
const HORA = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora invalida (HH:MM)');
const MITAD = z.enum(['manana', 'tarde']);

/** Lo que RRHH elige al calificar un permiso (ADR-063). */
const CALIFICACIONES = ['permiso_goce', 'permiso_sin_goce', 'licencia_medica', 'a_cuenta_vacacion', 'compensacion', 'otro'] as const;

const solicitudSchema = z.object({
  /** La persona pide 'permiso' o 'vacacion'; los demas tipos los pone RRHH (ADR-063). */
  tipo: z.enum(['permiso', 'vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro', 'a_cuenta_vacacion', 'compensacion', 'cumpleanos']),
  /** De que se trata el permiso, para orientar a RRHH. */
  pista: z.enum(['salud', 'tramite', 'familiar', 'personal']).optional(),
  fechaDesde: FECHA,
  fechaHasta: FECHA,
  medioDia: z.boolean().default(false),
  /** Con medio dia, la manana o la tarde (ADR-096). Las versiones viejas de la app no la mandan. */
  mitad: MITAD.optional(),
  /** Permiso por horas (ADR-096): a que hora sale y a que hora vuelve, en un solo dia. */
  horaDesde: HORA.optional(),
  horaHasta: HORA.optional(),
  motivo: z.string().trim().min(3, 'El motivo es obligatorio (minimo 3 caracteres)'),
  empleadoId: z.number().int().optional(),
  documento: z.enum(['formulario', 'cronica', 'otro']).optional(),
  documentoDetalle: z.string().trim().max(200).optional(),
  /** Vacacion con menos de la anticipacion de la regla, como excepcion: la decide el jefe o RR.HH. (2026-11-18). */
  excepcionAnticipacion: z.boolean().optional(),
}).refine((v) => (v.horaDesde === undefined) === (v.horaHasta === undefined), 'Indica a qué hora sales y a qué hora vuelves');

const aprobacionSchema = z.object({
  /** RRHH, al aprobar un permiso sin calificar, elige el tipo (ADR-063). */
  calificacion: z.enum(CALIFICACIONES).optional(),
  /** El ok de un jefe de otro cargo puede llevar una observacion (ADR-131, fase 4). */
  observacion: z.string().trim().max(500).optional(),
});

/** RRHH registra (ADR-099): con la hoja firmada que envio el solicitante, o la de papel. */
const registroSchema = z.object({
  /** La hoja firmada la tiene en papel (no llego por la app). */
  hojaFirmada: z.boolean().default(false),
});

/** La hoja firmada (ADR-100): una foto o un PDF, en base64. */
const hojaSchema = z.object({
  mime: z.string().min(1),
  base64: z.string().min(1).max(7_000_000), // ~5 MB decodificados
  // El nombre del archivo de la persona: largo o raro no frena el envio (se recorta al guardar).
  nombre: z.string().trim().optional(),
});

/** El horario de un dia y las horas que cubre un permiso por horas (ADR-096). */
const horasSchema = z.object({
  fecha: FECHA,
  desde: HORA.optional(),
  hasta: HORA.optional(),
  empleadoId: z.coerce.number().int().positive().optional(),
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
    tipo: z.enum(['vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro', 'a_cuenta_vacacion', 'compensacion', 'cumpleanos']).optional(),
    fechaDesde: FECHA.optional(),
    fechaHasta: FECHA.optional(),
    medioDia: z.boolean().optional(),
    /** Lo que dura (ADR-096): si llega uno de estos, se reemplaza la duracion entera; null lo quita. */
    mitad: MITAD.nullable().optional(),
    horaDesde: HORA.nullable().optional(),
    horaHasta: HORA.nullable().optional(),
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
      v.mitad !== undefined ||
      v.horaDesde !== undefined ||
      v.motivo !== undefined,
    'No enviaste ningun campo para corregir',
  )
  .refine((v) => ((v.horaDesde ?? null) === null) === ((v.horaHasta ?? null) === null), 'Indica a qué hora sale y a qué hora vuelve');

/** RR.HH. elimina una solicitud (2026-12-09); la razon es obligatoria porque queda escrita. */
const eliminacionSchema = z.object({
  razon: z
    .string({ message: 'Explica por qué se elimina' })
    .trim()
    .min(3, 'Explica por qué se elimina (mínimo 3 caracteres)')
    .max(500),
});

/** Los filtros llegan por querystring, asi que todo entra como texto. */
const historialSchema = z.object({
  eje: z.enum(['permiso', 'solicitud', 'aprobacion']).optional(),
  desde: FECHA.optional(),
  hasta: FECHA.optional(),
  estado: z
    .enum(['solicitado', 'aprobado_jefe', 'aprobado', 'rechazado', 'cancelado'])
    .optional(),
  tipo: z
    .enum(['vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'compensacion', 'cumpleanos', 'otro'])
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

  /** Para RRHH: lo que esta en curso (esperando el visto bueno o al jefe), para verlo; no para resolverlo (ADR-099). */
  @Get('permisos/en-curso')
  enCurso(@UsuarioActual() u: UsuarioSesion) {
    return this.permisos.enCurso(u);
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

  /**
   * Desde que dia puede pedir quien pregunta (2026-12-02): sin `permisos.pasados`, desde hoy;
   * con el, hasta los dias habiles atras de la regla. Para el calendario de la web y de la app.
   */
  @Get('permisos/pasados')
  pasados(@UsuarioActual() u: UsuarioSesion) {
    return this.permisos.pasados(u);
  }

  /** RR.HH. elige hasta cuantos dias habiles atras (1 a 60) o sin limite (null). */
  @Put('permisos/pasados')
  @Permiso('permisos.configurar')
  guardarPasados(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = z.object({ dias: z.number().int().min(1, 'Al menos 1 día').max(60, 'Hasta 60 días').nullable() }).safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.guardarReglaPasados(u, r.data.dias);
  }

  /**
   * El horario de un dia y, con `desde` y `hasta`, los minutos de ese horario
   * que cubre un permiso por horas (ADR-096): la web y la app lo muestran al
   * pedirlo. Va antes de permisos/:id para que no se lea como un id.
   */
  @Get('permisos/horas')
  horas(@UsuarioActual() u: UsuarioSesion, @Query() query: Record<string, string>) {
    const r = horasSchema.safeParse(query);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.horasDelDia(u, r.data);
  }

  /**
   * El medio dia de cumpleanos (ADR-128): la ventana abierta hoy o la proxima y
   * si ya se pidio. RR.HH. puede mirar el de otra persona con `empleadoId`. Va
   * antes de permisos/:id para que no se lea como un id.
   */
  @Get('permisos/cumpleanos')
  cumpleanos(@UsuarioActual() u: UsuarioSesion, @Query('empleadoId') empleadoId?: string) {
    const id = empleadoId ? Number.parseInt(empleadoId, 10) : undefined;
    return this.permisos.cumpleanos(u, id && !Number.isNaN(id) ? id : undefined);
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

  /** RR.HH. elimina una solicitud que no debía existir (ej: una vacación de antes del ingreso). */
  @Post('permisos/:id/eliminar')
  @HttpCode(200)
  eliminar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = eliminacionSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.eliminar(u, id, r.data.razon);
  }

  /** Visto bueno de quien coordina la sede, antes del jefe (ADR-097). */
  @Post('permisos/:id/visto-bueno')
  @HttpCode(200)
  vistoBueno(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.darVistoBueno(u, id);
  }

  @Post('permisos/:id/aprobar')
  @HttpCode(200)
  aprobar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = aprobacionSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.aprobar(u, id, r.data.calificacion, r.data.observacion);
  }

  /** RRHH confirma lo que aprobo el jefe, y lo califica si hace falta (ADR-100). */
  @Post('permisos/:id/confirmar')
  @HttpCode(200)
  confirmar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = aprobacionSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.confirmar(u, id, r.data.calificacion);
  }

  /** El solicitante envia la hoja firmada, foto o PDF (ADR-100). */
  @Put('permisos/:id/hoja-firmada')
  enviarHoja(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = hojaSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Hoja invalida');
    return this.permisos.enviarHoja(u, id, r.data);
  }

  /** La hoja firmada, para verla o descargarla (?descargar=1). */
  @Get('permisos/:id/hoja-firmada')
  async verHoja(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Query('descargar') descargar: string | undefined,
    @Res() res: FastifyReply,
  ) {
    const hoja = await this.permisos.hojaFirmada(u, id);
    void res
      .header('Content-Type', hoja.mime)
      .header('Content-Length', String(hoja.tamano))
      .header('Cache-Control', 'private, no-cache')
      .header('Content-Disposition', `${descargar === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(hoja.nombreArchivo)}`)
      .send(Buffer.from(hoja.datos));
  }

  /** RRHH registra con la hoja firmada: ahi termina el flujo (ADR-099). */
  @Post('permisos/:id/registrar')
  @HttpCode(200)
  registrar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = registroSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.permisos.registrar(u, id, r.data);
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
