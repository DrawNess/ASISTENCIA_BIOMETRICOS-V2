import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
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
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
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
    suplentes: z.array(z.number().int().positive()).max(20).nullish(),
    /** El cargo que da el visto bueno (ADR-097). */
    vistoBuenoDe: z.string().trim().max(120).nullish(),
    /** Los cargos que se enteran cuando se aprueba un permiso de este (ADR-099). */
    avisarA: z.array(z.string().trim().max(120)).max(30).nullish(),
  }),
]);
const cargosSchema = z.object({ lista: z.array(cargoSchema).max(300) });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

@Controller('config')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('configuracion.gestionar')
export class ConfigController {
  constructor(
    private readonly config: ConfigService,
    private readonly areas: AreasService,
    private readonly acceso: PermisosAccesoService,
  ) {}

  /** Los ajustes de asistencia que se configuran en el ERP (ADR-116), para verlos acá de solo lectura. */
  @Get('ajustes-erp')
  ajustesErp(@UsuarioActual() u: UsuarioSesion) {
    return this.config.ajustesErp(u.empresaId);
  }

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

  /** La lista fija: a quien se avisa de todo permiso aprobado (ADR-099). */
  @Get('avisos-permisos')
  avisosPermisos(@UsuarioActual() u: UsuarioSesion) {
    return this.areas.avisosPermisos(u.empresaId);
  }

  @Put('avisos-permisos')
  guardarAvisosPermisos(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const input = parse(
      z.object({
        cargos: z.array(z.string().trim().max(120)).max(30),
        usuarioIds: z.array(z.number().int().positive()).max(50),
      }),
      body,
    );
    return this.areas.guardarAvisosPermisos(u.empresaId, input);
  }

  /** El organigrama por cargos (ADR-024). */
  @Get('flujo-permisos')
  flujoPermisos(@UsuarioActual() u: UsuarioSesion) {
    return this.config.flujoPermisos(u.empresaId);
  }

  /** Permisos por rol y por usuario (ADR-029): catalogo, fabrica, ajustes y gente. */
  @Get('permisos')
  @Permiso('permisos.configurar')
  permisos(@UsuarioActual() u: UsuarioSesion) {
    return this.acceso.panel(u.empresaId);
  }

  @Put('permisos')
  @Permiso('permisos.configurar')
  guardarPermisos(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.acceso.guardar(u, body);
  }

  /** Modulos de la agenda: si las citas (reservas de horarios) se usan en esta empresa. */
  @Put('agenda')
  guardarAgenda(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { citas } = parse(z.object({ citas: z.boolean() }), body);
    return this.config.guardarAgenda(u, citas);
  }

  /** Renombra un cargo en el catalogo y en las fichas de quienes lo tienen. */
  @Patch('cargos/renombrar')
  renombrarCargo(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { de, a } = parse(z.object({ de: z.string().trim().min(1).max(120), a: z.string().trim().min(1).max(120) }), body);
    return this.config.renombrarCargo(u, de, a);
  }

  /** Usuarios activos, para elegir suplentes de un cargo. */
  @Get('usuarios-elegibles')
  usuariosElegibles(@UsuarioActual() u: UsuarioSesion) {
    return this.config.usuariosElegibles(u.empresaId);
  }
}
