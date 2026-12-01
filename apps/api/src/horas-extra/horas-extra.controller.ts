import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { HorasExtraService } from './horas-extra.service';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD)');
const MES = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (YYYY-MM)');

const reglasSchema = z.object({
  diasMes: z.number().int().min(1).max(31),
  horasDia: z.number().min(1).max(24),
  recargoExtra: z.number().min(0).max(300),
  recargoDescanso: z.number().min(0).max(300),
  topeDiaHoras: z.number().min(0).max(16),
  topeAplicaFestivos: z.boolean(),
  topeAplicaSabado: z.boolean(),
  minimoMin: z.number().int().min(0).max(240),
  redondeoMin: z.number().int().min(0).max(60),
  plazoDias: z.number().int().min(0).max(365),
  soloDespuesSalida: z.boolean(),
  aprobacionJefe: z.boolean(),
});
const pedidoSchema = z.object({
  fecha: FECHA,
  horas: z.number().positive('Las horas tienen que ser más de cero').max(24).optional(),
  motivo: z.string().trim().min(3, 'Escribe el motivo: qué hiciste en esas horas').max(500),
});
const aprobarSchema = z.object({
  horas: z.number().positive().max(24).optional(),
  nota: z.string().trim().max(500).optional(),
});
const rechazoSchema = z.object({ motivo: z.string().trim().min(3, 'Escribe por qué se rechaza').max(500) });
const decisionSchema = z.object({
  empleadoId: z.number().int().positive(),
  fecha: FECHA,
  cuenta: z.boolean(),
  horas: z.number().positive('Las horas tienen que ser más de cero').max(24).optional(),
  nota: z.string().trim().max(500).optional(),
});
/** RR.HH. registra las horas extra de unos dias (ADR-136). */
const registroSchema = z.object({
  empleadoId: z.number().int().positive(),
  dias: z
    .array(z.object({ fecha: FECHA, horas: z.number().positive('Las horas van de 0 a 16').max(16, 'Las horas van de 0 a 16'), nota: z.string().trim().max(300).nullish() }))
    .min(1, 'Elige al menos un día')
    .max(62),
});

const filtroSchema = z.object({
  estado: z.enum(['pendiente', 'solicitada', 'aprobada_jefe', 'aprobada', 'rechazada', 'cancelada']).optional(),
  mes: MES.optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos inválidos');
  return r.data;
}

/** Horas extra (ADR-070). Los permisos finos se revisan en el servicio. */
@Controller('horas-extra')
@UseGuards(SessionGuard, RolesGuard)
export class HorasExtraController {
  constructor(private readonly horas: HorasExtraService) {}

  /** Las reglas vigentes: las ve cualquiera (la pantalla de pedir las muestra). */
  @Get('reglas')
  reglas(@UsuarioActual() u: UsuarioSesion) {
    return this.horas.reglasVista(u.empresaId);
  }

  @Put('reglas')
  @Permiso('horas_extra.reglas')
  guardarReglas(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.horas.guardarReglas(u, parse(reglasSchema, body));
  }

  /** Los dias de un mes con horas de mas, y lo que se puede pedir de cada uno. */
  @Get('dias')
  dias(@UsuarioActual() u: UsuarioSesion, @Query('mes') mes?: string) {
    const m = MES.safeParse(mes);
    if (!m.success) throw new BadRequestException(m.error.issues[0]?.message);
    return this.horas.diasDelMes(u, m.data);
  }

  @Post()
  pedir(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.horas.pedir(u, parse(pedidoSchema, body));
  }

  @Get('mias')
  mias(@UsuarioActual() u: UsuarioSesion) {
    return this.horas.mias(u);
  }

  /** RRHH: lo pendiente (o lo que se filtre) de toda la empresa. */
  @Get('bandeja')
  @Permiso('permisos.gestionar')
  bandeja(@UsuarioActual() u: UsuarioSesion, @Query('estado') estado?: string, @Query('mes') mes?: string) {
    return this.horas.bandeja(u, parse(filtroSchema, { estado, mes }));
  }

  /** El jefe de area: lo que su gente pidio y espera su autorizacion (2026-10-20). */
  @Get('bandeja-jefe')
  bandejaJefe(@UsuarioActual() u: UsuarioSesion, @Query('mes') mes?: string) {
    const m = mes ? MES.safeParse(mes) : null;
    if (m && !m.success) throw new BadRequestException(m.error.issues[0]?.message);
    return this.horas.bandejaJefe(u, m?.success ? m.data : undefined);
  }

  /**
   * Los dias del mes con marcas fuera del horario, para decidir si cuentan (ADR-107/132):
   * RR.HH. ve a toda la empresa; el jefe directo, a su gente.
   */
  @Get('fuera-horario')
  fueraDeHorario(@UsuarioActual() u: UsuarioSesion, @Query('mes') mes?: string) {
    const m = MES.safeParse(mes);
    if (!m.success) throw new BadRequestException(m.error.issues[0]?.message);
    return this.horas.fueraDeHorario(u, m.data);
  }

  @Post('fuera-horario')
  @HttpCode(200)
  decidirFueraDeHorario(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.horas.decidirFueraDeHorario(u, parse(decisionSchema, body));
  }

  /** Los dias de una persona con lo que dan sus marcas, para registrar horas extra (ADR-136). */
  @Get('registro')
  @Permiso('permisos.gestionar')
  registroDias(
    @UsuarioActual() u: UsuarioSesion,
    @Query('empleadoId', ParseIntPipe) empleadoId: number,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
  ) {
    if (!FECHA.safeParse(desde).success || !FECHA.safeParse(hasta).success) throw new BadRequestException('Fechas inválidas');
    return this.horas.registroDias(u, empleadoId, desde, hasta);
  }

  @Post('registro')
  @HttpCode(200)
  @Permiso('permisos.gestionar')
  registrar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.horas.registrar(u, parse(registroSchema, body));
  }

  @Get(':id')
  detalle(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.horas.detalle(u, id);
  }

  @Post(':id/aprobar-jefe')
  @HttpCode(200)
  aprobarJefe(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.horas.aprobarJefe(u, id);
  }

  @Post(':id/rechazar-jefe')
  @HttpCode(200)
  rechazarJefe(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.horas.rechazarJefe(u, id, parse(rechazoSchema, body).motivo);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  cancelar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.horas.cancelar(u, id);
  }

  @Post(':id/aprobar')
  @HttpCode(200)
  @Permiso('permisos.gestionar')
  aprobar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.horas.aprobar(u, id, parse(aprobarSchema, body));
  }

  @Post(':id/rechazar')
  @HttpCode(200)
  @Permiso('permisos.gestionar')
  rechazar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.horas.rechazar(u, id, parse(rechazoSchema, body).motivo);
  }
}
