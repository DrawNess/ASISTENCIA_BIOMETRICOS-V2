import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { REGLAS_ADELANTO } from '@asistencia/domain';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { AdelantosService } from './adelantos.service';

const pedidoSchema = z.object({
  monto: z.number().positive('El monto tiene que ser mayor a cero').max(1_000_000),
  motivo: z.string().trim().min(3, 'Escribe el motivo').max(500),
  /** 1 = adelanto; 2 o mas = prestamo en cuotas mensuales (ADR-062). */
  cuotas: z.number().int('Las cuotas van en números enteros').min(1).max(REGLAS_ADELANTO.cuotasMaximas, `Hasta ${REGLAS_ADELANTO.cuotasMaximas} cuotas`).default(1),
});
const rechazoSchema = z.object({ motivo: z.string().trim().min(3, 'Escribe por qué se rechaza').max(500) });
const marcaSchema = z.object({ estado: z.enum(['pagado', 'descontado']) });
const respuestaSchema = z.object({ respuesta: z.string().trim().min(5, 'Escribe la respuesta para contabilidad').max(1000) });
const filtroSchema = z.object({
  estado: z.enum(['solicitado', 'aprobado', 'pagado', 'descontado', 'rechazado', 'cancelado', 'anulado']).optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** Adelantos de sueldo (fase 7b, ADR-059). Los permisos se revisan en el servicio. */
@Controller('adelantos')
@UseGuards(SessionGuard, RolesGuard)
export class AdelantosController {
  constructor(private readonly adelantos: AdelantosService) {}

  @Get('mio')
  mio(@UsuarioActual() u: UsuarioSesion) {
    return this.adelantos.mio(u);
  }

  @Post()
  pedir(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.adelantos.pedir(u, parse(pedidoSchema, body));
  }

  @Get()
  listar(@UsuarioActual() u: UsuarioSesion, @Query() q: unknown) {
    return this.adelantos.listar(u, parse(filtroSchema, q));
  }

  /** El detalle para su pagina en Solicitudes (ADR-063). */
  @Get(':id')
  detalle(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.adelantos.detalle(u, id);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  cancelar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.adelantos.cancelar(u, id);
  }

  @Post(':id/aprobar')
  @HttpCode(200)
  aprobar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.adelantos.aprobar(u, id);
  }

  @Post(':id/rechazar')
  @HttpCode(200)
  rechazar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.adelantos.rechazar(u, id, parse(rechazoSchema, body).motivo);
  }

  /** RRHH responde lo que contabilidad observo en el ERP (ADR-068). */
  @Post(':id/responder')
  @HttpCode(200)
  responder(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.adelantos.responder(u, id, parse(respuestaSchema, body).respuesta);
  }

  @Post(':id/marcar')
  @HttpCode(200)
  marcar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.adelantos.marcar(u, id, parse(marcaSchema, body).estado);
  }
}
