import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { ToleranciasDiaService, type ToleranciaDiaInput } from './tolerancias-dia.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD)');

const toleranciaSchema = z.object({
  desde: FECHA,
  hasta: FECHA,
  motivo: z.string().trim().min(3, 'Escribe el motivo (por ejemplo, «Paro de transporte»)').max(200),
  /** null = todo el día sin atrasos */
  minutos: z.number().int().min(5, 'Son al menos 5 minutos').max(240, 'Hasta 240 minutos; para más, elige «Todo el día»').nullable(),
  sucursalIds: z.array(z.number().int().positive()).max(100).default([]),
  empleadoIds: z.array(z.number().int().positive()).max(500).default([]),
});

function leer(body: unknown): ToleranciaDiaInput {
  const r = toleranciaSchema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
  return r.data;
}

/** Tolerancia de un día o unos días (ADR-134): la pone RR.HH. */
@Controller('tolerancias-dia')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('tolerancias.dia')
export class ToleranciasDiaController {
  constructor(private readonly tolerancias: ToleranciasDiaService) {}

  @Get()
  lista(@UsuarioActual() u: UsuarioSesion) {
    return this.tolerancias.lista(u.empresaId);
  }

  @Get('opciones')
  opciones(@UsuarioActual() u: UsuarioSesion) {
    return this.tolerancias.opciones(u.empresaId);
  }

  @Post('previa')
  @HttpCode(200)
  previa(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.tolerancias.previa(u, leer(body));
  }

  @Post()
  @HttpCode(201)
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.tolerancias.crear(u, leer(body));
  }

  @Post(':id/anular')
  @HttpCode(200)
  anular(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tolerancias.anular(u, id);
  }
}
