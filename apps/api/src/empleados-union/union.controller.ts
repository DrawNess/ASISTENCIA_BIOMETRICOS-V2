import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { UnionService } from './union.service';

const parSchema = z.object({
  principalId: z.number().int().positive(),
  unidoId: z.number().int().positive(),
  /** Fecha de corte: solo pasa lo de ese día en adelante. */
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD)').nullish(),
  /** A quién va lo de antes del corte (la persona que tenía el ID); sin elegir, se queda en el registro unido. */
  antesA: z.number().int().positive().nullish(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos inválidos');
  return r.data;
}

/** Unir dos registros de la misma persona y separarlos (ADR-139). */
@Controller('empleados')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('empleados.unir')
export class UnionController {
  constructor(private readonly union: UnionService) {}

  @Get(':id/union')
  estado(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.union.estado(u, id);
  }

  @Post('union/previa')
  @HttpCode(200)
  previa(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { principalId, unidoId, desde, antesA } = parse(parSchema, body);
    return this.union.previa(u, principalId, unidoId, { desde: desde ?? null, antesA: antesA ?? null });
  }

  @Post('union')
  @HttpCode(201)
  unir(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { principalId, unidoId, desde, antesA } = parse(parSchema, body);
    return this.union.unir(u, principalId, unidoId, { desde: desde ?? null, antesA: antesA ?? null });
  }

  @Post('union/:unionId/separar')
  @HttpCode(200)
  separar(@UsuarioActual() u: UsuarioSesion, @Param('unionId', ParseIntPipe) unionId: number) {
    return this.union.separar(u, unionId);
  }
}
