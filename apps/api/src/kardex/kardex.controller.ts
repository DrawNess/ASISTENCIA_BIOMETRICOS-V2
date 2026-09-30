import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { KardexService } from './kardex.service';
import { LegajoService } from './legajo.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fecha = z.union([z.string().regex(FECHA), z.literal('')]).nullish().transform((v) => v || null);

const documentoSchema = z.object({
  categoria: z.string().trim().min(1).max(40),
  titulo: z.string().trim().min(1, 'El titulo es obligatorio').max(200),
  nota: z.string().trim().max(1000).nullish(),
  fecha,
  vence: fecha,
  archivo: z.object({
    nombre: z.string().trim().min(1).max(200),
    mime: z.string().trim().max(100),
    base64: z.string().min(1),
  }),
});

const cambioSchema = z.object({
  categoria: z.string().trim().min(1).max(40).optional(),
  titulo: z.string().trim().min(1).max(200).optional(),
  nota: z.string().trim().max(1000).nullish(),
  fecha: fecha.optional(),
  vence: fecha.optional(),
  archivado: z.boolean().optional(),
});

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/**
 * Kardex del trabajador y su legajo digital (ADR-054). El kardex pide
 * `kardex.ver`; el legajo lo ve quien ve el kardex o la ficha, y la propia
 * persona; lo ordena RRHH (`fichas.gestionar`). Los permisos se revisan en
 * los servicios.
 */
@Controller('empleados/:id')
@UseGuards(SessionGuard, RolesGuard)
export class KardexController {
  constructor(
    private readonly kardex: KardexService,
    private readonly legajo: LegajoService,
  ) {}

  @Get('kardex')
  obtener(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
  ) {
    return this.kardex.obtener(u, id, desde || undefined, hasta || undefined);
  }

  @Get('documentos')
  documentos(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Query('archivados') archivados?: string) {
    return this.legajo.listar(u, id, archivados === '1');
  }

  @Post('documentos')
  subir(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.legajo.subir(u, id, parse(documentoSchema, body));
  }

  @Patch('documentos/:docId')
  editar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Param('docId', ParseIntPipe) docId: number,
    @Body() body: unknown,
  ) {
    return this.legajo.editar(u, id, docId, parse(cambioSchema, body));
  }

  @Get('documentos/:docId/archivo')
  async archivo(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Param('docId', ParseIntPipe) docId: number,
    @Query('descargar') descargar: string | undefined,
    @Res() res: FastifyReply,
  ) {
    const doc = await this.legajo.archivo(u, id, docId);
    const nombre = encodeURIComponent(doc.nombreArchivo);
    void res
      .header('Content-Type', doc.mime)
      .header('Content-Length', String(doc.tamano))
      .header('Cache-Control', 'private, max-age=300')
      .header('Content-Disposition', `${descargar === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${nombre}`)
      .send(Buffer.from(doc.datos));
  }
}
