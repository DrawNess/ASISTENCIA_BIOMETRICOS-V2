import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { DOCUMENTOS, HojasService, type Archivo, type Documento } from './hojas.service';

const enlaceSchema = z.object({
  documento: z.enum(DOCUMENTOS as [Documento, ...Documento[]]),
  id: z.number().int().positive(),
});

/** Manda un archivo: para verlo, o para guardarlo si `descargar`. Sin cache: son datos de una persona. */
export function enviarArchivo(res: FastifyReply, a: Archivo, descargar: boolean): void {
  void res
    .header('Content-Type', a.mime)
    .header('Content-Length', String(a.bytes.length))
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Referrer-Policy', 'no-referrer')
    .header('Content-Disposition', `${descargar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`)
    .send(a.bytes);
}

/**
 * Los documentos de las solicitudes (ADR-109): la hoja del permiso y la carta
 * del anticipo en PDF, y lo firmado que se subio. Con la sesion se bajan
 * directo (la web); la app pide un enlace de 5 minutos y lo abre el navegador.
 */
@Controller('hojas')
@UseGuards(SessionGuard, RolesGuard)
export class HojasController {
  constructor(private readonly hojas: HojasService) {}

  @Post('enlace')
  @HttpCode(200)
  enlace(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = enlaceSchema.safeParse(body);
    if (!r.success) throw new BadRequestException('Documento inválido');
    return this.hojas.enlace(u, r.data.documento, r.data.id);
  }

  @Get('archivo/:documento/:id')
  async bajar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('documento') documento: string,
    @Param('id', ParseIntPipe) id: number,
    @Query('descargar') descargar: string | undefined,
    @Res() res: FastifyReply,
  ) {
    const d = documento.replace(/-/g, '_') as Documento;
    if (!DOCUMENTOS.includes(d)) throw new BadRequestException('Documento inválido');
    enviarArchivo(res, await this.hojas.archivo(u, d, id), descargar === '1');
  }
}
