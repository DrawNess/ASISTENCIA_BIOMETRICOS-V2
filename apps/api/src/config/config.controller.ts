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
  Put,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { ConfigService } from './config.service';
import { AreasService } from './areas.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha invalida (YYYY-MM-DD)');

const feriadoSchema = z.object({
  fecha: FECHA,
  nombre: z.string().trim().min(1),
  recargo: z.number().min(1).max(9.9).optional(),
});

const toleranciaSchema = z.object({
  ambito: z.enum(['empresa', 'sucursal', 'empleado']),
  sucursalId: z.number().int().nullable().optional(),
  empleadoId: z.number().int().nullable().optional(),
  vigenteDesde: FECHA.nullable().optional(),
  vigenteHasta: FECHA.nullable().optional(),
  entradaMin: z.number().int().min(0).max(120),
  almuerzoMin: z.number().int().min(0).max(120),
  ventanaEntradaMin: z.number().int().min(1).max(600),
  ventanaAlmuerzoMin: z.number().int().min(1).max(600),
  ventanaSalidaMin: z.number().int().min(1).max(600),
});

// Un cargo es un nombre, o nombre + area a la que pertenece + si es la jefatura de esa area.
const cargoSchema = z.union([
  z.string().trim().max(120),
  z.object({
    nombre: z.string().trim().max(120),
    areaId: z.number().int().positive().nullish(),
    jefatura: z.boolean().optional(),
    reportaA: z.string().trim().max(120).nullish(),
    nivel: z.string().trim().max(40).nullish(),
    relacion: z.string().trim().max(20).nullish(),
  }),
]);
const cargosSchema = z.object({ lista: z.array(cargoSchema).max(300) });

const jefeSchema = z.object({
  usuarioId: z.number().int().positive(),
  esSuplente: z.boolean().optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

@Controller('config')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class ConfigController {
  constructor(
    private readonly config: ConfigService,
    private readonly areas: AreasService,
  ) {}

  // Feriados
  @Get('feriados')
  feriados(@UsuarioActual() u: UsuarioSesion) {
    return this.config.feriados(u.empresaId);
  }
  @Post('feriados')
  crearFeriado(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.config.crearFeriado(u, parse(feriadoSchema, body));
  }
  @Patch('feriados/:id')
  editarFeriado(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.config.editarFeriado(u, id, parse(feriadoSchema.partial(), body));
  }
  @Delete('feriados/:id')
  borrarFeriado(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.config.borrarFeriado(u, id);
  }

  // Tolerancias
  @Get('tolerancias')
  tolerancias(@UsuarioActual() u: UsuarioSesion) {
    return this.config.tolerancias(u.empresaId);
  }
  @Post('tolerancias')
  crearTolerancia(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.config.crearTolerancia(u, parse(toleranciaSchema, body));
  }
  @Patch('tolerancias/:id')
  editarTolerancia(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.config.editarTolerancia(u, id, parse(toleranciaSchema, body));
  }
  @Delete('tolerancias/:id')
  borrarTolerancia(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.config.borrarTolerancia(u, id);
  }

  // Catalogo de cargos (lo que se elige en la ficha y en la plantilla de importacion)
  @Put('cargos')
  async guardarCargos(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { lista } = parse(cargosSchema, body);
    const guardada = await this.areas.guardarCargos(u.empresaId, lista);
    // La cadena de mando cambio: los roles la siguen (ADR-024).
    await this.areas.sincronizarRoles(u.empresaId, u.id);
    return guardada;
  }

  // Jefes de area
  /** Datos del organigrama de permisos (quien aprueba a quien). */
  @Get('flujo-permisos')
  flujoPermisos(@UsuarioActual() u: UsuarioSesion) {
    return this.config.flujoPermisos(u.empresaId);
  }

  @Get('areas-jefes')
  areasConJefes(@UsuarioActual() u: UsuarioSesion) {
    return this.config.areasConJefes(u.empresaId);
  }
  @Get('candidatos-jefe')
  candidatosJefe(@UsuarioActual() u: UsuarioSesion) {
    return this.config.candidatosJefe(u.empresaId);
  }
  @Post('areas/:id/jefes')
  @HttpCode(200)
  agregarJefe(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const { usuarioId, esSuplente } = parse(jefeSchema, body);
    return this.config.agregarJefe(u, id, usuarioId, esSuplente ?? false);
  }
  @Delete('areas/:id/jefes/:usuarioId')
  quitarJefe(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    return this.config.quitarJefe(u, id, usuarioId);
  }
}
