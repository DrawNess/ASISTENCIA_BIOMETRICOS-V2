import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { SessionGuard } from '../auth/session.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AdelantosService } from './adelantos.service';
import { ReglasFinanzasService } from './reglas-finanzas.service';

const monto = z.number().min(0).max(1_000_000).nullable();
const porcentaje = z.number().min(1).max(100).nullable();

const reglasSchema = z.object({
  activas: z.boolean(),
  anticipo: z.object({
    abierto: z.boolean(),
    diaDesde: z.number().int().min(1).max(31),
    diaHasta: z.number().int().min(1).max(31),
    porMes: z.number().int().min(1).max(10),
    antiguedadDias: z.number().int().min(0).max(3650),
    pctSueldo: porcentaje,
    topeBs: monto,
  }),
  prestamo: z.object({
    abierto: z.boolean(),
    cuotasMaximas: z.number().int().min(1).max(36),
    antiguedadDias: z.number().int().min(0).max(3650),
    cuotaPctSueldo: porcentaje,
    maxBs: monto,
    unoActivo: z.boolean(),
    // Opcionales: una app de antes no los manda y se guarda lo que ya estaba (2026-12-07).
    topeIndemnizacion: z.boolean().optional(),
    sinSancionMeses: z.number().int().min(1).max(60).nullable().optional(),
  }),
  mensajeBloqueo: z.string().trim().max(300),
  bloqueados: z.array(z.object({ empleadoId: z.number().int().positive(), motivo: z.string().trim().max(200) })).max(200),
});

/**
 * Las reglas de RR.HH. para anticipos y prestamos (ADR-074). La pantalla la
 * ve quien tiene `finanzas.reglas` (nadie, hasta que el admin lo de); lo que
 * puede pedir cada persona lo ve ella misma.
 */
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class FinanzasController {
  constructor(
    private readonly reglas: ReglasFinanzasService,
    private readonly adelantos: AdelantosService,
  ) {}

  @Get('config/finanzas')
  @Permiso('finanzas.reglas')
  ver(@UsuarioActual() u: UsuarioSesion) {
    return this.reglas.paraPantalla(u.empresaId);
  }

  @Put('config/finanzas')
  @Permiso('finanzas.reglas')
  guardar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = reglasSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos inválidos');
    return this.reglas.guardar(u, r.data);
  }

  /** Que puede pedir la persona conectada y por que no (brief 7.8). */
  @Get('solicitudes/elegibilidad')
  elegibilidad(@UsuarioActual() u: UsuarioSesion) {
    return this.adelantos.elegibilidad(u);
  }
}
