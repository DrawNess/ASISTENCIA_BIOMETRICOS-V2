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
  Query,
  UseGuards,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { MarcasService } from './marcas.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const manualSchema = z.object({
  empleadoId: z.number().int().positive(),
  fecha: z.string().regex(FECHA, 'Fecha invalida'),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora invalida (HH:MM)'),
  motivo: z.string().trim().min(3, 'El motivo es obligatorio (min. 3 caracteres)'),
});

const ROLES = ['entrada_jornada', 'salida_descanso', 'entrada_descanso', 'salida_jornada', 'extra'] as const;
const rolSchema = z.object({ rol: z.enum(ROLES).nullable() });

/** El dia acomodado (ADR-136): lo que es cada marca. Sin `marcas` (lista vacia), vuelve a lo automatico. */
const acomodoSchema = z.object({
  empleadoId: z.number().int().positive(),
  fecha: z.string().regex(FECHA, 'Fecha invalida'),
  marcas: z.array(z.object({ marcacionId: z.number().int().positive(), rol: z.enum(ROLES) })).max(20),
});

@Controller('marcaciones')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('reportes.ver')
export class MarcasController {
  constructor(private readonly marcas: MarcasService) {}

  @Get('dia')
  delDia(
    @UsuarioActual() u: UsuarioSesion,
    @Query('empleadoId', ParseIntPipe) empleadoId: number,
    @Query('fecha') fecha = '',
  ) {
    if (!FECHA.test(fecha)) throw new BadRequestException('Fecha invalida');
    return this.marcas.delDia(u, empleadoId, fecha);
  }

  @Post('manual')
  agregar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = manualSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.marcas.agregarManual(u, r.data);
  }

  /** Lo que es esta marca, elegido por RR.HH. (ADR-132): la entrada, la salida o, con null, lo del motor. */
  @Post(':id/rol')
  @HttpCode(200)
  elegirRol(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const r = rolSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.marcas.elegirRol(u, id, r.data.rol);
  }

  /** RR.HH. acomoda todas las marcas del dia en el horario de una vez (ADR-136). */
  @Put('acomodo')
  @HttpCode(200)
  acomodar(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const r = acomodoSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    return this.marcas.acomodar(u, r.data);
  }

  @Delete('manual/:id')
  @HttpCode(200)
  borrar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.marcas.borrarManual(u, id);
  }
}
