import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AmigoInvisibleService } from './amigo-invisible.service';

const alguien = z.union([z.number().int().positive(), z.string().trim().min(2, 'Falta un nombre').max(120)]);

const crearSchema = z.object({
  titulo: z.string().trim().min(1, 'Falta el título').max(150),
  mensaje: z.string().max(2000).default(''),
  parejas: z
    // Un numero es alguien de la app (empleado); un texto, el nombre de alguien que no esta en la app.
    .array(z.object({ da: alguien, recibe: alguien }))
    .min(2, 'Hacen falta al menos 2 parejas')
    .max(300),
});

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos inválidos');
  return r.data;
}

/** Amigo invisible (2026-12-16): RR.HH. carga las parejas y a cada persona le llega su anuncio. */
@Controller('amigo-invisible')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('anuncios.amigo_invisible')
export class AmigoInvisibleController {
  constructor(private readonly amigo: AmigoInvisibleService) {}

  @Get()
  listar(@UsuarioActual() u: UsuarioSesion) {
    return this.amigo.listar(u);
  }

  @Get('participantes')
  participantes(@UsuarioActual() u: UsuarioSesion) {
    return this.amigo.participantes(u);
  }

  @Post()
  @HttpCode(201)
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.amigo.crear(u, parse(crearSchema, body));
  }

  @Post(':id/terminar')
  @HttpCode(200)
  terminar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.amigo.terminar(u, id);
  }
}
