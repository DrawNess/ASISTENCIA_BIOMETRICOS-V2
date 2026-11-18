import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { DescuentosService } from './descuentos.service';
import { CobrosAvisosService } from './cobros-avisos.service';

const diasSchema = z.number().min(0).max(31).multipleOf(0.5, 'Los días van de medio en medio').nullable().optional();
const alertaSchema = z.object({ tipo: z.enum(['omisiones', 'reincidencia']), descontar: z.boolean() });
const ajusteSchema = z.object({
  diasAtrasos: diasSchema,
  diasInasistencias: diasSchema,
  motivo: z.string().trim().min(3, 'Escribe por qué cambia').max(300),
});

/** Descuentos del mes para la planilla del ERP (ADR-061). Solo RRHH y el admin. */
@Controller('descuentos')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('descuentos.gestionar')
export class DescuentosController {
  constructor(
    private readonly descuentos: DescuentosService,
    private readonly cobros: CobrosAvisosService,
  ) {}

  /** El control de cobros de cada dia, ahora (ADR-064): lee el ERP, revisa el mes anterior y el actual, y avisa. */
  @Post('cobros/revisar')
  @HttpCode(200)
  revisarCobros(@UsuarioActual() u: UsuarioSesion) {
    return this.cobros.revisar(u.empresaId);
  }

  @Get(':mes')
  mes(@UsuarioActual() u: UsuarioSesion, @Param('mes') mes: string) {
    return this.descuentos.mes(u, mes);
  }

  @Put(':mes/:empleadoId')
  ajustar(@UsuarioActual() u: UsuarioSesion, @Param('mes') mes: string, @Param('empleadoId', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = ajusteSchema.safeParse(body ?? {});
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
    return this.descuentos.ajustar(u, mes, id, r.data);
  }

  /** Manda el mes a la planilla del ERP: un Salario Adicional por persona y concepto. */
  /** Omision de marca o reincidencia de quien no esta en el ERP: descontar o no (2026-11-18). */
  @Put(':mes/:empleadoId/alerta')
  decidirAlerta(@UsuarioActual() u: UsuarioSesion, @Param('mes') mes: string, @Param('empleadoId', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = alertaSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos inválidos');
    return this.descuentos.decidirAlerta(u, mes, id, r.data.tipo, r.data.descontar);
  }

  @Post(':mes/mandar')
  @HttpCode(200)
  mandar(@UsuarioActual() u: UsuarioSesion, @Param('mes') mes: string) {
    return this.descuentos.mandar(u, mes);
  }
}
