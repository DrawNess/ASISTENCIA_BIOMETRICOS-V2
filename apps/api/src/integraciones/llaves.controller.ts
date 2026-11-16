import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { LlavesService } from './llaves.service';

const alcancesSchema = z.object({ alcances: z.array(z.string().max(40)).min(1).max(20) });
const crearSchema = alcancesSchema.extend({
  nombre: z.string().trim().min(3, 'Ponle un nombre a la llave').max(80),
  /** Dias que vale; sin esto no vence. */
  dias: z.number().int().min(1).max(3650).nullable().optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/**
 * Las llaves con las que otro sistema lee la app (ADR-118). Las crea y las
 * revoca quien gestiona las integraciones, desde la web y con su sesion.
 */
@Controller('integraciones/llaves')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('integraciones.gestionar')
export class LlavesController {
  constructor(private readonly llaves: LlavesService) {}

  @Get()
  listar(@UsuarioActual() u: UsuarioSesion) {
    return this.llaves.listar(u.empresaId);
  }

  /** La respuesta trae el secreto: es la unica vez que se ve. */
  @Post()
  @HttpCode(201)
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.llaves.crear(u, parse(crearSchema, body));
  }

  @Put(':id/alcances')
  cambiarAlcances(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.llaves.cambiarAlcances(u, id, parse(alcancesSchema, body).alcances);
  }

  @Post(':id/revocar')
  @HttpCode(200)
  revocar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.llaves.revocar(u, id);
  }
}
