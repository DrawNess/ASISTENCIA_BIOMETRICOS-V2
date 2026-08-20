import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { TareasService } from './tareas.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaOpcional = z.union([z.string().regex(FECHA), z.literal('')]).nullish();
const prioridad = z.enum(['baja', 'media', 'alta', 'urgente']).optional();

const crearTareaSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  descripcion: z.string().trim().max(2000).nullish(),
  prioridad,
  fechaLimite: fechaOpcional,
  asignadoId: z.number().int().positive().optional(),
});

const editarTareaSchema = z.object({
  titulo: z.string().trim().min(1).max(200).optional(),
  descripcion: z.string().trim().max(2000).nullish(),
  prioridad,
  fechaLimite: fechaOpcional,
  asignadoId: z.number().int().positive().optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** Agenda de trabajo: tareas propias y del equipo. La autorizacion fina
 *  (quien asigna a quien) vive en el servicio porque depende de AreaJefe. */
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class AgendaController {
  constructor(private readonly tareas: TareasService) {}

  @Post('tareas')
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(crearTareaSchema, body);
    return this.tareas.crear(u, { ...data, fechaLimite: data.fechaLimite || null });
  }

  @Get('tareas/mias')
  mias(@UsuarioActual() u: UsuarioSesion, @Query('estado') estado?: string) {
    return this.tareas.mias(u, estado);
  }

  @Get('tareas/equipo')
  equipo(
    @UsuarioActual() u: UsuarioSesion,
    @Query('areaId') areaId?: string,
    @Query('estado') estado?: string,
  ) {
    return this.tareas.equipo(u, areaId ? Number(areaId) : undefined, estado);
  }

  @Get('tareas/asignables')
  asignables(@UsuarioActual() u: UsuarioSesion) {
    return this.tareas.asignables(u);
  }

  @Patch('tareas/:id')
  editar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(editarTareaSchema, body);
    return this.tareas.editar(u, id, {
      ...data,
      fechaLimite: data.fechaLimite === undefined ? undefined : data.fechaLimite || null,
    });
  }

  @Post('tareas/:id/completar')
  @HttpCode(200)
  completar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.completar(u, id);
  }

  @Post('tareas/:id/reabrir')
  @HttpCode(200)
  reabrir(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.reabrir(u, id);
  }

  @Post('tareas/:id/cancelar')
  @HttpCode(200)
  cancelar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.cancelar(u, id);
  }

  @Post('tareas/:id/pomodoro')
  @HttpCode(200)
  pomodoro(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.pomodoro(u, id);
  }
}
