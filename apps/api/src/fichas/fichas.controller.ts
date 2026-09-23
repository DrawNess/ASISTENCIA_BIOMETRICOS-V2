import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { FichasService } from './fichas.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = z.string().trim().max(200).nullish();
const fecha = z.union([z.string().regex(FECHA), z.literal('')]).nullish();

const contactoSchema = z.object({
  orden: z.number().int().min(1).max(9).optional(),
  nombre: z.string().trim().min(1).max(120),
  parentesco: texto,
  telefono: texto,
  telefonoAlt: texto,
  direccion: texto,
  observacion: texto,
});

const fichaSchema = z.object({
  nombres: texto,
  apellidoPaterno: texto,
  apellidoMaterno: texto,
  ci: texto,
  fechaNacimiento: fecha,
  estadoCivil: texto,
  emailPersonal: texto,
  emailCorporativo: texto,
  telefono: texto,
  direccion: z.string().trim().max(400).nullish(),
  direccionMaps: z.string().trim().max(600).nullish(),
  cargo: texto,
  fechaIngreso: fecha,
  tipoContrato: texto,
  genero: z.enum(['femenino', 'masculino', 'otro']).nullish(),
  salarioBasico: z.number().min(0).max(9_999_999).nullish(),
  banco: texto,
  numeroCuenta: texto,
  titularCuenta: texto,
  contactos: z.array(contactoSchema).max(5).optional(),
});

/**
 * Ficha del trabajador. Datos sensibles (carnet, banco, contactos): solo
 * rrhh/admin ven cualquiera; cada trabajador ve y actualiza la suya.
 */
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class FichasController {
  constructor(private readonly fichas: FichasService) {}

  @Get('mi-ficha')
  mia(@UsuarioActual() u: UsuarioSesion) {
    return this.fichas.mia(u);
  }

  @Put('mi-ficha')
  guardarMia(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.fichas.guardar(u, u.empleadoId ?? 0, this.parse(body));
  }

  @Get('empleados/:id/ficha')
  obtener(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.fichas.obtener(u, id);
  }

  @Put('empleados/:id/ficha')
  guardar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.fichas.guardar(u, id, this.parse(body));
  }

  private parse(body: unknown) {
    const r = fichaSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
    return r.data;
  }
}
