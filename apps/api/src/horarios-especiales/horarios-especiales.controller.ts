import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { HorariosEspecialesService, type HorarioEspecialInput } from './horarios-especiales.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD)');
const HORA = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)');
const bloque = z.object({ inicio: HORA, fin: HORA });

const schema = z.object({
  desde: FECHA,
  hasta: FECHA,
  motivo: z.string().trim().min(3, 'Escribe el motivo (por ejemplo, «Feria de El Alto»)').max(200),
  bloques: z.array(bloque).max(2),
  porDia: z.record(FECHA, z.array(bloque).max(2)).default({}),
  empleadoIds: z.array(z.number().int().positive()).min(1, 'Elige a las personas').max(500),
});

/** Horarios especiales por fechas (ADR-138): los pone RR.HH. */
@Controller('horarios-especiales')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('horarios.especiales')
export class HorariosEspecialesController {
  constructor(private readonly especiales: HorariosEspecialesService) {}

  @Get()
  lista(@UsuarioActual() u: UsuarioSesion) {
    return this.especiales.lista(u.empresaId);
  }

  @Get('opciones')
  opciones(@UsuarioActual() u: UsuarioSesion) {
    return this.especiales.opciones(u.empresaId);
  }

  @Post()
  @HttpCode(201)
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = schema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.especiales.crear(u, r.data as HorarioEspecialInput);
  }

  @Post(':id/anular')
  @HttpCode(200)
  anular(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.especiales.anular(u, id);
  }
}
