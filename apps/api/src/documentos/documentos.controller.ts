import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { DocumentosService } from './documentos.service';

const archivoSchema = z.object({
  nombre: z.string().trim().min(1).max(200),
  mime: z.string().trim().min(1).max(100),
  base64: z.string().min(1).max(14_500_000), // ~10 MB decodificados
});

const documentoSchema = z.object({
  titulo: z.string().trim().min(1).max(160),
  descripcion: z.string().trim().max(600).nullish(),
  categoria: z.enum(['manual', 'politica', 'formulario', 'otro', 'reglamento', 'procedimiento']),
  archivo: archivoSchema.nullish(),
  paraRoles: z.array(z.enum(['trabajador', 'jefe_area', 'rrhh', 'admin'])).max(4).optional(),
  paraCargos: z.array(z.string().trim().max(120)).max(50).optional(),
  paraAreas: z.array(z.number().int().positive()).max(50).optional(),
  orden: z.number().int().min(0).max(999).optional(),
  archivado: z.boolean().optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** Biblioteca de la empresa (ADR-030): ver y descargar para todos; administrar con permiso. */
@Controller('documentos')
@UseGuards(SessionGuard, RolesGuard)
export class DocumentosController {
  constructor(private readonly documentos: DocumentosService) {}

  /** Los que me tocan por rol, cargo y area. */
  @Get()
  mios(@UsuarioActual() u: UsuarioSesion) {
    return this.documentos.mios(u);
  }

  /** Todos, archivados incluidos, para administrar. */
  @Get('todos')
  @Permiso('documentos.gestionar')
  todos(@UsuarioActual() u: UsuarioSesion) {
    return this.documentos.todos(u);
  }

  /** Si la biblioteca se administra aca o se publica desde el ERP (ADR-117). */
  @Get('origen')
  @Permiso('documentos.gestionar')
  origen(@UsuarioActual() u: UsuarioSesion) {
    return this.documentos.origenVista(u.empresaId);
  }

  /** El PDF: en linea para verlo, o como descarga con ?descargar=1. */
  @Get(':id/archivo')
  async archivo(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Query('descargar') descargar: string | undefined,
    @Res() res: FastifyReply,
  ) {
    const doc = await this.documentos.archivo(u, id);
    const nombre = encodeURIComponent(doc.nombreArchivo);
    void res
      .header('Content-Type', doc.mime)
      .header('Content-Length', String(doc.tamano))
      .header('Cache-Control', 'private, max-age=300')
      .header('Content-Disposition', `${descargar === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${nombre}`)
      .send(Buffer.from(doc.datos));
  }

  @Post()
  @Permiso('documentos.gestionar')
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.documentos.crear(u, parse(documentoSchema, body));
  }

  @Patch(':id')
  @Permiso('documentos.gestionar')
  editar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.documentos.editar(u, id, parse(documentoSchema.partial(), body));
  }
}
