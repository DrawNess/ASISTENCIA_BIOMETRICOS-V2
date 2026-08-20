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
import { CitasService } from './citas.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const ventanaSchema = z.object({
  dia: z.number().int().min(0).max(6),
  desde: z.string().regex(HORA),
  hasta: z.string().regex(HORA),
});

const agendaSchema = z.object({
  titulo: z.string().trim().min(1).max(120),
  descripcion: z.string().trim().max(500).nullish(),
  duracionMin: z.number().int().min(5).max(240),
  disponibilidad: z.array(ventanaSchema).max(21),
  activa: z.boolean().optional(),
});

const reservaSchema = z.object({
  inicia: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/),
  notas: z.string().trim().max(500).nullish(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** Agenda de citas: publicar disponibilidad y reservar horarios. */
@Controller('citas')
@UseGuards(SessionGuard, RolesGuard)
export class CitasController {
  constructor(private readonly citas: CitasService) {}

  @Post('agendas')
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.citas.crear(u, parse(agendaSchema, body));
  }

  @Get('agendas/mias')
  mias(@UsuarioActual() u: UsuarioSesion) {
    return this.citas.mias(u);
  }

  @Get('agendas')
  activas(@UsuarioActual() u: UsuarioSesion) {
    return this.citas.activas(u);
  }

  @Patch('agendas/:id')
  editar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.citas.editar(u, id, parse(agendaSchema.partial(), body));
  }

  @Get('agendas/:id/disponibilidad')
  disponibilidad(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
  ) {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido (YYYY-MM-DD)');
    }
    return this.citas.disponibilidad(u, id, desde, hasta);
  }

  @Post('agendas/:id/reservar')
  @HttpCode(200)
  reservar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(reservaSchema, body);
    return this.citas.reservar(u, id, data.inicia, data.notas);
  }
}
