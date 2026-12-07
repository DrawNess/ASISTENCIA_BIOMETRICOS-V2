import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { IntegracionesService } from './integraciones.service';
import { ErpRealinearService, PARTES_REALINEAR } from './erp-realinear.service';

const configSchema = z.object({
  activa: z.boolean().optional(),
  compania: z.string().trim().max(140).nullable().optional(),
  automatico: z.boolean().optional(),
  marcas: z.boolean().optional(),
  asistencia: z.boolean().optional(),
  permisos: z.boolean().optional(),
  vacaciones: z.boolean().optional(),
  adelantos: z.boolean().optional(),
  diario: z.boolean().optional(),
  ajustes: z.boolean().optional(),
  canal: z.boolean().optional(),
});

const vinculoSchema = z.object({
  /** 'HR-EMP-00001', o null para "no va al ERP". */
  erpEmpleado: z.string().trim().min(1).max(140).nullable(),
});

const fichaSchema = z.object({
  erpEmpleado: z.string().trim().min(1).max(140),
  sede: z.string().trim().min(1).max(40),
});

const idsSchema = z.object({
  empleadoIds: z.array(z.number().int().positive()).max(5000).optional(),
});

const envioIdsSchema = z.object({
  ids: z.array(z.number().int().positive()).max(5000).optional(),
  tipo: z.enum(['contacto', 'adelanto']).optional(),
});
const tipoEnvioSchema = z.object({ tipo: z.enum(['contacto', 'adelanto']).optional() });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/**
 * Integracion con ERPNext (ADR-047 a 051). Solo quien gestiona las
 * integraciones (admin de fabrica). En el ERP se escribe el contacto, las
 * marcas, la asistencia de cada dia y las licencias.
 */
@Controller('integraciones/erpnext')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('integraciones.gestionar')
export class IntegracionesController {
  constructor(
    private readonly integraciones: IntegracionesService,
    private readonly realineador: ErpRealinearService,
  ) {}

  @Get()
  estado(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.estado(u.empresaId);
  }

  @Put()
  guardar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.integraciones.guardar(u, parse(configSchema, body));
  }

  @Post('probar')
  @HttpCode(200)
  probar(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.probar(u);
  }

  @Get('personas')
  personas(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.personas(u);
  }

  @Get('personas/:empleadoId')
  persona(@UsuarioActual() u: UsuarioSesion, @Param('empleadoId', ParseIntPipe) id: number) {
    return this.integraciones.persona(u, id);
  }

  @Put('personas/:empleadoId')
  vincular(@UsuarioActual() u: UsuarioSesion, @Param('empleadoId', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.integraciones.vincular(u, id, parse(vinculoSchema, body).erpEmpleado);
  }

  @Delete('personas/:empleadoId')
  desvincular(@UsuarioActual() u: UsuarioSesion, @Param('empleadoId', ParseIntPipe) id: number) {
    return this.integraciones.desvincular(u, id);
  }

  @Post('personas/ficha')
  crearFicha(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { erpEmpleado, sede } = parse(fichaSchema, body);
    return this.integraciones.crearFicha(u, erpEmpleado, sede);
  }

  @Post('personas/confirmar-sugeridas')
  @HttpCode(200)
  confirmarSugeridas(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.integraciones.confirmarSugeridas(u, parse(idsSchema, body).empleadoIds);
  }

  @Get('datos')
  vistaPrevia(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.vistaPrevia(u);
  }

  @Post('datos/aplicar')
  @HttpCode(200)
  aplicar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.integraciones.aplicar(u, parse(idsSchema, body).empleadoIds);
  }

  @Get('marcas')
  marcas(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.resumenMarcas(u);
  }

  @Post('marcas/reintentar')
  @HttpCode(200)
  reintentarMarcas(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.reintentarMarcas(u);
  }

  @Get('asistencia')
  asistencia(@UsuarioActual() u: UsuarioSesion, @Query('calcular') calcular?: string) {
    return this.integraciones.resumenAsistencia(u, calcular === '1');
  }

  @Post('asistencia/reintentar')
  @HttpCode(200)
  reintentarAsistencia(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.reintentarAsistencia(u);
  }

  /** El control diario (contrato E8, ADR-107). `calcular=1` corre el motor ahora, sin mandar. */
  @Get('diario')
  diario(@UsuarioActual() u: UsuarioSesion, @Query('calcular') calcular?: string) {
    return this.integraciones.resumenDiario(u, calcular === '1');
  }

  @Post('diario/reintentar')
  @HttpCode(200)
  reintentarDiario(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.reintentarDiario(u);
  }

  /** Los ajustes de asistencia que se configuran en el ERP (ADR-116): que version rige y como fue la ultima consulta. */
  @Get('ajustes')
  ajustes(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.resumenAjustes(u);
  }

  @Post('ajustes/traer')
  @HttpCode(200)
  traerAjustes(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.traerAjustes(u);
  }

  /** Los asuetos del Calendario del ERP (ADR-123): cuales rigen y como fue la ultima consulta. */
  @Get('asuetos')
  asuetos(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.resumenAsuetos(u);
  }

  @Post('asuetos/traer')
  @HttpCode(200)
  traerAsuetos(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.traerAsuetos(u);
  }

  /** Las vacaciones colectivas que aprueba Gerencia General en el ERP (2026-11-18). */
  @Get('colectivas')
  colectivas(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.resumenColectivas(u);
  }

  @Post('colectivas/traer')
  @HttpCode(200)
  traerColectivas(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.traerColectivas(u);
  }

  @Get('permisos')
  permisos(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.resumenPermisos(u);
  }

  @Post('permisos/reintentar')
  @HttpCode(200)
  reintentarPermisos(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.reintentarPermisos(u);
  }

  @Get('vacaciones')
  vacaciones(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.resumenVacaciones(u);
  }

  @Post('vacaciones/reintentar')
  @HttpCode(200)
  reintentarVacaciones(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.reintentarVacaciones(u);
  }

  /** El saldo de la app contra el del ERP: lee el ERP persona por persona. */
  @Get('vacaciones/comparar')
  compararVacaciones(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.compararVacaciones(u);
  }

  /**
   * Realinear lo guardado con el ERP, despues de restaurarlo o reemplazarlo por una
   * copia (ADR-121). Sin `aplicar` solo lee y devuelve lo que cambiaria.
   */
  @Post('realinear')
  @HttpCode(200)
  realinear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { aplicar, partes, reemplazarDias, decisiones } = parse(
      z.object({
        aplicar: z.boolean().optional(),
        partes: z.array(z.enum(PARTES_REALINEAR)).min(1).optional(),
        // true = todos los dias distintos toman lo de la app; o la lista de los elegidos ('HR-EMP-…|AAAA-MM-DD').
        reemplazarDias: z.union([z.boolean(), z.array(z.string().regex(/^[^|]+\|\d{4}-\d{2}-\d{2}$/)).max(50000)]).optional(),
        decisiones: z
          .object({
            marcas: z.object({ borrar: z.array(z.string().trim().min(1).max(140)).max(50000).optional(), traer: z.array(z.string().trim().min(1).max(140)).max(50000).optional() }).optional(),
            licencias: z.object({ anular: z.array(z.string().trim().min(1).max(140)).max(50000).optional() }).optional(),
            saldos: z.object({ anular: z.array(z.string().trim().min(1).max(140)).max(50000).optional() }).optional(),
          })
          .optional(),
      }),
      body,
    );
    return this.realineador.realinear(u, aplicar === true, partes, reemplazarDias ?? false, decisiones ?? {});
  }

  /** El ultimo control de la integracion (fase 6). */
  @Get('control')
  control(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.ultimoControl(u);
  }

  /** "Revisar ahora": compara la app con el ERP y guarda el resultado. Solo lee. */
  @Post('control')
  @HttpCode(200)
  revisarControl(@UsuarioActual() u: UsuarioSesion) {
    return this.integraciones.revisarControl(u);
  }

  /** La cola de envios de un tipo: el contacto (seccion 6) o los anticipos y prestamos (seccion 5, ADR-065). */
  @Get('envios')
  envios(@UsuarioActual() u: UsuarioSesion, @Query() q: unknown) {
    return this.integraciones.envios(u, parse(tipoEnvioSchema, q).tipo);
  }

  @Post('envios/reintentar')
  @HttpCode(200)
  reintentar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const b = parse(envioIdsSchema, body);
    return this.integraciones.reintentar(u, b.ids, b.tipo);
  }
}
