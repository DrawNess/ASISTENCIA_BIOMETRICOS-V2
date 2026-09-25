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
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AnunciosService } from './anuncios.service';

const fotoSchema = z.object({
  mime: z.string().max(50),
  base64: z.string().min(1).max(4_500_000), // ~3 MB decodificados
});

const anuncioSchema = z.object({
  titulo: z.string().trim().min(1).max(150),
  cuerpo: z.string().trim().min(1).max(5000),
  areaId: z.number().int().positive().nullish(),
  fijado: z.boolean().optional(),
  fotos: z.array(fotoSchema).max(4).optional(),
  eventoFecha: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).nullish(),
  eventoLugar: z.string().trim().max(200).nullish(),
});

const comentarioSchema = z.object({
  cuerpo: z.string().trim().min(1).max(1000),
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

  /** La imagen tal cual, cacheable: el contenido de una foto nunca cambia. */
  @Get('fotos/:fotoId')
  async foto(
    @UsuarioActual() u: UsuarioSesion,
    @Param('fotoId', ParseIntPipe) fotoId: number,
    @Res() res: FastifyReply,
  ) {
    const foto = await this.anuncios.foto(u, fotoId);
    void res
      .header('Content-Type', foto.mime)
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .send(Buffer.from(foto.datos));
  }

  @Post(':id/megusta')
  @HttpCode(200)
  megusta(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.alternarMeGusta(u, id);
  }

  /** Reaccionar con un emoji (ADR-031): el mismo la quita, otro la cambia. */
  @Post(':id/reaccion')
  @HttpCode(200)
  reaccion(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const { emoji } = parse(z.object({ emoji: z.string().min(1).max(8) }), body);
    return this.anuncios.reaccionar(u, id, emoji);
  }

  @Get(':id/comentarios')
  comentarios(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.listarComentarios(u, id);
  }

  @Post(':id/comentarios')
  comentar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.anuncios.comentar(u, id, parse(comentarioSchema, body).cuerpo);
  }

  @Delete(':id/comentarios/:comentarioId')
  @HttpCode(200)
  async borrarComentario(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Param('comentarioId', ParseIntPipe) comentarioId: number,
  ) {
    await this.anuncios.borrarComentario(u, id, comentarioId);
    return { ok: true };
  }
}
