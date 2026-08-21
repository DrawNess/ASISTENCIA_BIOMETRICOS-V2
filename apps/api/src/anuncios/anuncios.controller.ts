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
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AnunciosService } from './anuncios.service';

const anuncioSchema = z.object({
  titulo: z.string().trim().min(1).max(150),
  cuerpo: z.string().trim().min(1).max(5000),
  areaId: z.number().int().positive().nullish(),
  fijado: z.boolean().optional(),
});

const editarSchema = anuncioSchema.partial().extend({
  archivado: z.boolean().optional(),
});

const vistosSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(100),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** Tablon de anuncios. */
@Controller('anuncios')
@UseGuards(SessionGuard, RolesGuard)
export class AnunciosController {
  constructor(private readonly anuncios: AnunciosService) {}

  @Get()
  listar(@UsuarioActual() u: UsuarioSesion) {
    return this.anuncios.listar(u);
  }

  @Get('destinos')
  destinos(@UsuarioActual() u: UsuarioSesion) {
    return this.anuncios.destinos(u);
  }

  @Post()
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(anuncioSchema, body);
    return this.anuncios.crear(u, { ...data, areaId: data.areaId ?? null });
  }

  @Patch(':id')
  editar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.anuncios.editar(u, id, parse(editarSchema, body));
  }

  @Post('vistos')
  @HttpCode(200)
  async vistos(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    await this.anuncios.marcarVistos(u, parse(vistosSchema, body).ids);
    return { ok: true };
  }
}
