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
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { COLOR_RE, FONDO_RE } from '@asistencia/shared';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AnunciosService, FILTROS_ANUNCIOS } from './anuncios.service';

const encuadreSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  zoom: z.number().min(1).max(3),
});

const fotoSchema = z.object({
  mime: z.string().max(50),
  base64: z.string().min(1).max(4_500_000), // ~3 MB decodificados
  /** Version chica para el muro (JPEG ~1080 px); la arma el navegador. */
  miniatura: z.string().max(1_500_000).optional(),
  encuadre: encuadreSchema.optional(),
});

const anuncioSchema = z.object({
  titulo: z.string().trim().min(1).max(150),
  cuerpo: z.string().trim().min(1).max(5000),
  areaId: z.number().int().positive().nullish(),
  fijado: z.boolean().optional(),
  fotos: z.array(fotoSchema).max(4).optional(),
  eventoFecha: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).nullish(),
  eventoLugar: z.string().trim().max(200).nullish(),
  /** El evento puede ir entre dos fechas: el ultimo dia (opcional). */
  eventoHasta: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).nullish(),
  /** Lectura obligatoria y encuesta (ADR-075). */
  lecturaObligatoria: z.boolean().optional(),
  encuesta: z
    .object({
      opciones: z.array(z.string().trim().min(1).max(120)).min(2, 'Una encuesta necesita al menos 2 opciones').max(5, 'Hasta 5 opciones'),
      cierra: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).nullish(),
    })
    .nullish(),
  /** "Texto con fondo" (ADR-078): un fondo de la marca o un color, y el color del texto. */
  fondo: z.string().regex(FONDO_RE, 'El fondo tiene que ser uno de la marca o un color #rrggbb').nullish(),
  colorTexto: z.string().regex(COLOR_RE, 'El color del texto tiene que ser #rrggbb').nullish(),
});

const votoSchema = z.object({ opcionId: z.number().int().positive() });

const comentarioSchema = z.object({
  cuerpo: z.string().trim().min(1).max(1000),
});

const editarSchema = anuncioSchema.partial().extend({
  archivado: z.boolean().optional(),
  fotosQuitar: z.array(z.number().int().positive()).max(4).optional(),
  encuadres: z.array(encuadreSchema.extend({ id: z.number().int().positive() })).max(4).optional(),
});

const listarSchema = z.object({
  filtro: z.enum(FILTROS_ANUNCIOS).optional(),
  q: z.string().trim().max(100).optional(),
  desde: z.coerce.number().int().min(0).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(60).optional(),
  /** Solo los de un area; 0 = los de toda la empresa. */
  area: z.coerce.number().int().min(0).optional(),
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

  /** Sin parametros: los ultimos 50, fijados primero. Con filtro, busqueda y paginado para /anuncios. */
  @Get()
  listar(@UsuarioActual() u: UsuarioSesion, @Query() query: unknown) {
    return this.anuncios.listar(u, parse(listarSchema, query));
  }

  /** Cuantos hay en cada filtro (chips de la pagina). */
  @Get('resumen')
  resumen(@UsuarioActual() u: UsuarioSesion) {
    return this.anuncios.resumen(u);
  }

  @Get('destinos')
  destinos(@UsuarioActual() u: UsuarioSesion) {
    return this.anuncios.destinos(u);
  }

  /** Un anuncio con todo (detalle y enlaces directos). */
  @Get(':id')
  detalle(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.detalle(u, id);
  }

  /** Quien lo leyo y quien falta: solo quien lo publico o gestiona el tablon. */
  @Get(':id/lectores')
  lectores(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.lectores(u, id);
  }

  /** Avisar de nuevo a quienes no lo vieron (una vez por hora). */
  @Post(':id/recordar')
  @HttpCode(200)
  recordar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.recordarLectura(u, id);
  }

  /** "Agregar a mi agenda" en un anuncio de evento. */
  @Post(':id/agenda')
  @HttpCode(200)
  agenda(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.agregarAMiAgenda(u, id);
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

  /** Borrarlo para todos (archivar solo lo esconde del tablon). */
  @Delete(':id')
  @HttpCode(200)
  async borrar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    await this.anuncios.borrar(u, id);
    return { ok: true };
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
    @Query('tam') tam?: string,
  ) {
    // ?tam=vista: la version liviana del muro (otra URL, asi se cachea aparte)
    const foto = await this.anuncios.foto(u, fotoId, tam === 'vista');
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

  /** Votar en la encuesta (ADR-075): un voto por persona; se cambia hasta el cierre. */
  @Post(':id/voto')
  @HttpCode(200)
  votar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.anuncios.votar(u, id, parse(votoSchema, body).opcionId);
  }

  /** "Confirmar lectura" de un anuncio de lectura obligatoria (ADR-075). */
  @Post(':id/lectura')
  @HttpCode(200)
  lectura(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.confirmarLectura(u, id);
  }

  /** Guardar para despues; de nuevo lo quita (ADR-075). */
  @Post(':id/guardar')
  @HttpCode(200)
  guardar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.anuncios.alternarGuardado(u, id);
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
