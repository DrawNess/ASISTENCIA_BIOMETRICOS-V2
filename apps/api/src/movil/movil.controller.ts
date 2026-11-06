import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { EstadoCelular, UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { SesionDelRequest, UsuarioActual } from '../auth/usuario.decorator';
import type { SesionActual } from '../auth/auth.service';
import { CelularesService } from './celulares.service';
import { MarcasFueraService, type EstadoMarcaFuera } from './marcas-fuera.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-\d{2}$/;

const motivoSchema = z.object({
  motivo: z.string().trim().min(3, 'Escribe el motivo (min. 3 caracteres)').max(500),
});
const motivoOpcional = z.object({ motivo: z.string().trim().max(500).optional() });
const habilitarSchema = z.object({ habilitado: z.boolean() });
const pushSchema = z.object({ token: z.string().trim().min(20).max(4096) });

const marcarSchema = z.object({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  precisionM: z.number().min(0).max(100_000),
  ubicacionEn: z.string().datetime({ offset: true, message: 'Hora de la ubicación inválida' }),
  simulada: z.boolean().optional(),
  // Opcional solo para las apps ya instaladas, que no lo mandan: la 2.10 lo exige (ADR-105).
  comentario: z
    .string()
    .trim()
    .min(3, 'Escribe dónde estás o qué estás haciendo (mín. 3 caracteres)')
    .max(300, 'El comentario es muy largo (máx. 300 caracteres)')
    .optional(),
  foto: z.object({
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    base64: z.string().min(100).max(1_000_000),
  }),
});

function validar<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** El celular desde el que se marca fuera de la oficina (ADR-066). */
@Controller('celulares')
@UseGuards(SessionGuard, RolesGuard)
export class CelularesController {
  constructor(private readonly celulares: CelularesService) {}

  /** El celular de esta sesion de la app y si puede marcar desde ahi. */
  @Get('mio')
  mio(@UsuarioActual() u: UsuarioSesion, @SesionDelRequest() s: SesionActual) {
    return this.celulares.mio(u, s);
  }

  /** Pedir marcar desde este celular (cambio de celular). Lo aprueba RRHH. */
  @Post('mio/pedir')
  @HttpCode(200)
  pedir(
    @UsuarioActual() u: UsuarioSesion,
    @SesionDelRequest() s: SesionActual,
    @Body() body: unknown,
  ) {
    return this.celulares.pedirCambio(u, s, validar(motivoSchema, body).motivo);
  }

  /** El token de Firebase de este celular, para los avisos con la app cerrada (ADR-077). */
  @Put('mio/push')
  registrarPush(@SesionDelRequest() s: SesionActual, @Body() body: unknown) {
    return this.celulares.registrarPush(s, validar(pushSchema, body).token);
  }

  @Delete('mio/push')
  quitarPush(@SesionDelRequest() s: SesionActual) {
    return this.celulares.quitarPush(s);
  }

  /** RRHH: quién marca desde el celular, persona por persona, con sus celulares. */
  @Get('personas')
  @Permiso('marcas.fuera.revisar')
  personas(@UsuarioActual() u: UsuarioSesion) {
    return this.celulares.personas(u);
  }

  /** RRHH: darle o quitarle a alguien el permiso de marcar fuera de la oficina. */
  @Post('personas/:empleadoId/habilitar')
  @HttpCode(200)
  @Permiso('marcas.fuera.revisar')
  habilitar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) empleadoId: number,
    @Body() body: unknown,
  ) {
    return this.celulares.habilitar(u, empleadoId, validar(habilitarSchema, body).habilitado);
  }

  @Get()
  @Permiso('marcas.fuera.revisar')
  listar(@UsuarioActual() u: UsuarioSesion, @Query('estado') estado?: string) {
    const valido = ['activo', 'inactivo', 'pendiente', 'rechazado', 'revocado'].includes(
      estado ?? '',
    );
    return this.celulares.listar(u, valido ? (estado as EstadoCelular) : undefined);
  }

  @Post(':id/aprobar')
  @HttpCode(200)
  @Permiso('marcas.fuera.revisar')
  aprobar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.celulares.aprobar(u, id);
  }

  /** Rechazar un pedido o dar de baja el celular activo. */
  @Post(':id/rechazar')
  @HttpCode(200)
  @Permiso('marcas.fuera.revisar')
  rechazar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.celulares.rechazar(u, id, validar(motivoOpcional, body ?? {}).motivo || null);
  }
}

/** Marcar fuera de la oficina, desde la app, con foto y ubicacion (ADR-066). */
@Controller('marcas-fuera')
@UseGuards(SessionGuard, RolesGuard)
export class MarcasFueraController {
  constructor(
    private readonly marcas: MarcasFueraService,
    private readonly celulares: CelularesService,
  ) {}

  @Post()
  @HttpCode(201)
  @Permiso('marcas.fuera')
  marcar(
    @UsuarioActual() u: UsuarioSesion,
    @SesionDelRequest() s: SesionActual,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ) {
    return this.marcas.marcar(u, s, validar(marcarSchema, body), {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  /** Mis marcas de afuera de un mes (YYYY-MM). */
  @Get('mias')
  mias(@UsuarioActual() u: UsuarioSesion, @Query('mes') mes = '') {
    if (!MES.test(mes)) throw new BadRequestException('Mes invalido (YYYY-MM)');
    return this.marcas.mias(u, mes);
  }

  /** Para el jefe (su gente) y RRHH (todos). */
  @Get()
  revisar(
    @UsuarioActual() u: UsuarioSesion,
    @Query('estado') estado?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
  ) {
    if ((desde && !FECHA.test(desde)) || (hasta && !FECHA.test(hasta)))
      throw new BadRequestException('Fecha invalida');
    const e = ['por_revisar', 'aceptada', 'rechazada', 'todas'].includes(estado ?? '')
      ? (estado as EstadoMarcaFuera | 'todas')
      : undefined;
    return this.marcas.paraRevisar(u, { estado: e, desde, hasta });
  }

  /** Los numeritos del menú y del inicio: marcas por revisar y, para RRHH, cambios de celular. */
  @Get('resumen')
  async resumen(@UsuarioActual() u: UsuarioSesion) {
    const [porRevisar, celulares] = await Promise.all([
      this.marcas.cuantasPorRevisar(u),
      this.celulares.pedidos(u),
    ]);
    return { porRevisar, celulares };
  }

  /** Lo del celular de una persona para su ficha: hoy, el periodo, el permiso y sus celulares. */
  @Get('persona/:empleadoId')
  persona(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) empleadoId: number,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
  ) {
    if ((desde && !FECHA.test(desde)) || (hasta && !FECHA.test(hasta)))
      throw new BadRequestException('Fecha invalida');
    return this.marcas.dePersona(u, empleadoId, { desde, hasta });
  }

  /** Una marca con su foto, mapa y revision (la ventana de la web). */
  @Get(':id')
  detalle(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.marcas.detalle(u, id);
  }

  /** La selfie: la persona y quien la revisa. */
  @Get(':id/foto')
  async foto(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: FastifyReply,
  ) {
    const f = await this.marcas.foto(u, id);
    void res
      .header('Content-Type', f.mime)
      .header('Cache-Control', 'private, max-age=86400')
      .send(Buffer.from(f.datos));
  }

  @Post(':id/aceptar')
  @HttpCode(200)
  aceptar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.marcas.aceptar(u, id);
  }

  /** Rechazarla borra la marca: el dia se recalcula sin ella. */
  @Post(':id/rechazar')
  @HttpCode(200)
  rechazar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.marcas.rechazar(u, id, validar(motivoSchema, body).motivo);
  }
}
