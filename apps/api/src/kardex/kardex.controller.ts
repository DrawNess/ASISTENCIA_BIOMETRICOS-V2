import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { KardexService } from './kardex.service';
import { RequisitosService } from './requisitos.service';

const requisitoSchema = z.object({
  requisito: z.string().trim().min(1).max(120),
  estado: z.string().trim().min(1).max(20),
});

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/**
 * Kardex del trabajador (ADR-054) y sus requisitos documentales (ADR-055: solo
 * si se tiene o no, sin archivos). El kardex pide `kardex.ver`; los requisitos
 * los ve la persona, RRHH y quien ve el kardex. Los permisos se revisan en los
 * servicios.
 */
@Controller('empleados/:id')
@UseGuards(SessionGuard, RolesGuard)
export class KardexController {
  constructor(
    private readonly kardex: KardexService,
    private readonly requisitos: RequisitosService,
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

  @Get('requisitos')
  verRequisitos(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.requisitos.obtener(u, id);
  }

  @Put('requisitos')
  marcarRequisito(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = parse(requisitoSchema, body);
    return this.requisitos.marcar(u, id, r.requisito, r.estado);
  }
}
