import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { VacacionesService } from './vacaciones.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha invalida (YYYY-MM-DD)');

const ajusteSchema = z.object({
  gestion: z.number().int().positive().nullable().default(null),
  dias: z.number().positive().max(365),
  tipo: z.enum(['tomada_previa', 'saldo_inicial', 'correccion', 'compensacion']),
  motivo: z.string().trim().min(3, 'Explica el motivo (minimo 3 caracteres)').max(500),
  documento: z.enum(['formulario', 'colectiva', 'cronica', 'otro']).nullable().optional(),
});

/** Vacacion colectiva (ADR-060): toda la empresa o algunas sucursales. */
const colectivaSchema = z.object({
  desde: FECHA,
  hasta: FECHA,
  medioDia: z.boolean().default(false),
  /** Con medio dia, la manana o la tarde (ADR-096). */
  mitad: z.enum(['manana', 'tarde']).optional(),
  motivo: z.string().trim().min(3, 'Escribe el motivo (por ejemplo, "Fin de año")').max(200),
  comunicado: z.string().trim().min(3, 'Escribe el comunicado: número o fecha').max(200),
  sucursalIds: z.array(z.number().int().positive()).max(100).default([]),
});

const configSchema = z.object({
  diasHabiles: z.enum(['horario', 'lunes_viernes']),
  permitirAdelanto: z.boolean(),
  alertaGestiones: z.number().int().min(1).max(10),
  cruceAlCumplir: z.boolean(),
  /** Dias habiles de anticipacion para pedir vacaciones (ADR-063). */
  diasAnticipacion: z.number().int().min(0).max(30).default(7),
  /** Dias de calendario (una semana = 7) o habiles (2026-11-18). */
  anticipacionCorridos: z.boolean().default(true),
});

const importarSchema = z.object({
  base64: z.string().min(1).max(8_000_000),
  confirmar: z.boolean().default(false),
});

@Controller('vacaciones')
@UseGuards(SessionGuard, RolesGuard)
export class VacacionesController {
  constructor(private readonly vacaciones: VacacionesService) {}

  /** Tablero de RRHH: una fila por persona. */
  @Get()
  @Permiso('vacaciones.gestionar')
  tablero(
    @UsuarioActual() u: UsuarioSesion,
    @Query('sucursalId') sucursalId?: string,
    @Query('q') q?: string,
  ) {
    const id = sucursalId ? Number.parseInt(sucursalId, 10) : undefined;
    return this.vacaciones.tablero(u, { sucursalId: Number.isNaN(id) ? undefined : id, q });
  }

  @Get('mias')
  mias(@UsuarioActual() u: UsuarioSesion) {
    return this.vacaciones.mias(u);
  }

  @Get('config')
  @Permiso('vacaciones.gestionar')
  config(@UsuarioActual() u: UsuarioSesion) {
    return this.vacaciones.configVista(u.empresaId);
  }

  @Put('config')
  @Permiso('vacaciones.reglas')
  guardarConfig(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = configSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.vacaciones.guardarConfig(u, r.data);
  }

  /** Plantilla .xlsx con toda la gente ya listada. */
  @Get('plantilla')
  @Permiso('vacaciones.gestionar')
  async plantilla(@UsuarioActual() u: UsuarioSesion, @Res() res: FastifyReply) {
    const buf = await this.vacaciones.plantilla(u);
    res
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', 'attachment; filename="plantilla_personal.xlsx"')
      .send(buf);
  }

  /** Vista previa (confirmar=false) o aplicacion (confirmar=true) de la plantilla llena. */
  @Post('importar')
  @HttpCode(200)
  @Permiso('vacaciones.gestionar')
  importar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = importarSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.vacaciones.importar(u, r.data.base64, r.data.confirmar);
  }

  /** Previa de una solicitud: dias habiles, saldo resultante, avisos y frenos. */
  @Get('previa')
  previa(
    @UsuarioActual() u: UsuarioSesion,
    @Query('tipo') tipo = 'vacacion',
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
    @Query('medioDia') medioDia = '',
    @Query('empleadoId') empleadoId?: string,
    // Una solicitud que ya existe (el detalle, la hoja): no se cuenta "en tramite" ademas de pedirse.
    @Query('excluirId') excluirId?: string,
    // Vacacion con menos anticipacion que la regla, pedida como excepcion (2026-11-18).
    @Query('excepcion') excepcion?: string,
  ) {
    if (!FECHA.safeParse(desde).success || !FECHA.safeParse(hasta).success) {
      throw new BadRequestException('Rango de fechas invalido');
    }
    const id = empleadoId ? Number.parseInt(empleadoId, 10) : undefined;
    const excluir = excluirId ? Number.parseInt(excluirId, 10) : undefined;
    return this.vacaciones.previa(u, {
      tipo: tipo as 'vacacion',
      desde,
      hasta,
      medioDia: medioDia === '1' || medioDia === 'true',
      empleadoId: Number.isNaN(id) ? undefined : id,
      excluirId: excluir && !Number.isNaN(excluir) ? excluir : undefined,
      excepcion: excepcion === '1' || excepcion === 'true',
    });
  }

  /** Lo mas pronto que se puede salir de vacacion, por la anticipacion (ADR-063). */
  @Get('anticipacion')
  anticipacion(@UsuarioActual() u: UsuarioSesion, @Query('empleadoId') empleadoId?: string) {
    const id = empleadoId ? Number.parseInt(empleadoId, 10) : undefined;
    return this.vacaciones.anticipacion(u, Number.isNaN(id) ? undefined : id);
  }

  @Get('colectivas')
  @Permiso('vacaciones.gestionar')
  colectivas(@UsuarioActual() u: UsuarioSesion) {
    return this.vacaciones.colectivas(u);
  }

  /** Quienes entran y cuantos dias le descuenta a cada uno, sin guardar nada. */
  @Post('colectivas/previa')
  @HttpCode(200)
  @Permiso('vacaciones.gestionar')
  previaColectiva(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = colectivaSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.vacaciones.previaColectiva(u, r.data);
  }

  @Post('colectivas')
  @HttpCode(201)
  @Permiso('vacaciones.gestionar')
  crearColectiva(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = colectivaSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.vacaciones.crearColectiva(u, r.data);
  }

  @Post('colectivas/:id/anular')
  @HttpCode(200)
  @Permiso('vacaciones.gestionar')
  anularColectiva(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.vacaciones.anularColectiva(u, id);
  }

  @Delete('ajustes/:id')
  @Permiso('vacaciones.gestionar')
  eliminarAjuste(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.vacaciones.eliminarAjuste(u, id);
  }

  @Get(':empleadoId')
  detalle(@UsuarioActual() u: UsuarioSesion, @Param('empleadoId', ParseIntPipe) id: number) {
    return this.vacaciones.detalle(u, id);
  }

  @Post(':empleadoId/ajustes')
  @HttpCode(201)
  @Permiso('vacaciones.gestionar')
  ajuste(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const r = ajusteSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.vacaciones.agregarAjuste(u, id, r.data);
  }
}
