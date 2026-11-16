import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { HorariosService } from './horarios.service';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const turnoSchema = z.object({
  nombre: z.string().trim().min(1),
  bloques: z
    .array(z.object({ horaInicio: z.string().regex(HORA), horaFin: z.string().regex(HORA) }))
    .min(1, 'Al menos un bloque'),
});

const horarioSchema = z.object({
  nombre: z.string().trim().min(1),
  dias: z.array(
    z.object({ diaSemana: z.number().int().min(0).max(6), turnoId: z.number().int().nullable() }),
  ),
});

const horaOpcional = z.union([z.string().regex(HORA), z.literal('')]).nullish();
const horarioGridSchema = z.object({
  nombre: z.string().trim().min(1),
  dias: z
    .array(
      z.object({
        diaSemana: z.number().int().min(0).max(6),
        laborable: z.boolean(),
        entrada: horaOpcional,
        salidaAlmuerzo: horaOpcional,
        entradaAlmuerzo: horaOpcional,
        salida: horaOpcional,
      }),
    )
    .length(7),
});

const patronSchema = z.object({
  nombre: z.string().trim().min(1),
  dias: z.array(z.object({ turnoId: z.number().int().nullable() })).min(1),
});

const asignacionSchema = z.object({
  empleadoId: z.number().int().positive(),
  desde: z.string().regex(FECHA),
  horarioId: z.number().int().nullable().optional(),
  patronId: z.number().int().nullable().optional(),
  patronAncla: z.string().regex(FECHA).nullable().optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

@Controller('horarios')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('configuracion.gestionar')
export class HorariosController {
  constructor(private readonly h: HorariosService) {}

  // Turnos
  @Get('turnos') turnos(@UsuarioActual() u: UsuarioSesion) {
    return this.h.turnos(u.empresaId);
  }
  @Post('turnos') crearTurno(@UsuarioActual() u: UsuarioSesion, @Body() b: unknown) {
    return this.h.crearTurno(u, parse(turnoSchema, b));
  }
  @Patch('turnos/:id') editarTurno(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: unknown,
  ) {
    return this.h.editarTurno(u, id, parse(turnoSchema, b));
  }
  @Delete('turnos/:id') borrarTurno(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.h.borrarTurno(u, id);
  }

  // Horarios semanales
  @Get('semanales') horarios(@UsuarioActual() u: UsuarioSesion) {
    return this.h.horarios(u.empresaId);
  }
  @Post('semanales') crearHorario(@UsuarioActual() u: UsuarioSesion, @Body() b: unknown) {
    return this.h.crearHorario(u, parse(horarioSchema, b));
  }
  // Grid estilo V1: horas directas por dia; el backend arma los turnos solo.
  @Post('semanales/grid') crearHorarioGrid(@UsuarioActual() u: UsuarioSesion, @Body() b: unknown) {
    return this.h.guardarGrid(u, null, parse(horarioGridSchema, b));
  }
  @Patch('semanales/:id/grid') editarHorarioGrid(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: unknown,
  ) {
    return this.h.guardarGrid(u, id, parse(horarioGridSchema, b));
  }
  @Patch('semanales/:id') editarHorario(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: unknown,
  ) {
    return this.h.editarHorario(u, id, parse(horarioSchema, b));
  }
  @Post('semanales/:id/default')
  @HttpCode(200)
  marcarDefault(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.h.marcarDefault(u, id);
  }
  @Delete('semanales/:id') borrarHorario(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.h.borrarHorario(u, id);
  }

  // Patrones rotativos
  @Get('patrones') patrones(@UsuarioActual() u: UsuarioSesion) {
    return this.h.patrones(u.empresaId);
  }
  @Post('patrones') crearPatron(@UsuarioActual() u: UsuarioSesion, @Body() b: unknown) {
    return this.h.crearPatron(u, parse(patronSchema, b));
  }
  @Patch('patrones/:id') editarPatron(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: unknown,
  ) {
    return this.h.editarPatron(u, id, parse(patronSchema, b));
  }
  @Delete('patrones/:id') borrarPatron(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.h.borrarPatron(u, id);
  }

  // Asignacion por empleado
  @Get('empleado/:empleadoId') asignaciones(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) empleadoId: number,
  ) {
    return this.h.asignaciones(u.empresaId, empleadoId);
  }
  @Get('empleado/:empleadoId/erp') delErp(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) empleadoId: number,
  ) {
    return this.h.delErp(u.empresaId, empleadoId);
  }
  @Post('empleado') asignar(@UsuarioActual() u: UsuarioSesion, @Body() b: unknown) {
    return this.h.asignar(u, parse(asignacionSchema, b));
  }
  @Delete('empleado/asignacion/:id') quitar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.h.quitarAsignacion(u, id);
  }
}
