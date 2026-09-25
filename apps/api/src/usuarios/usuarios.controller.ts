import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import {
  crearUsuarioSchema,
  editarUsuarioSchema,
  resetPasswordSchema,
  type UsuarioSesion,
} from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { UsuariosService } from './usuarios.service';

const crearFaltantesSchema = z.object({
  dominio: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Dominio invalido (ej: gemmatex.com)'),
  clave: z.string().min(8, 'La clave inicial necesita al menos 8 caracteres'),
  confirmar: z.boolean().default(false),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

@Controller('usuarios')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('usuarios.gestionar')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  async listar(@UsuarioActual() u: UsuarioSesion) {
    const [usuarios, adminsActivos] = await Promise.all([
      this.usuarios.listar(u.empresaId),
      this.usuarios.adminsActivos(u.empresaId),
    ]);
    return { usuarios, adminsActivos };
  }

  @Get('empleados-vinculables')
  vinculables(@UsuarioActual() u: UsuarioSesion, @Query('incluir') incluir?: string) {
    return this.usuarios.empleadosSinCuenta(u.empresaId, incluir ? Number(incluir) : null);
  }

  @Post()
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.usuarios.crear(u, parse(crearUsuarioSchema, body));
  }

  /**
   * Cuentas para todos los empleados activos sin usuario, nombre.apellido@dominio.
   * Con confirmar=false devuelve solo la vista previa.
   */
  @Post('crear-faltantes')
  @HttpCode(200)
  crearFaltantes(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.usuarios.crearFaltantes(u, parse(crearFaltantesSchema, body));
  }

  @Patch(':id')
  editar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.usuarios.editar(u, id, parse(editarUsuarioSchema, body));
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const { password } = parse(resetPasswordSchema, body);
    return this.usuarios.resetPassword(u, id, password);
  }
}
