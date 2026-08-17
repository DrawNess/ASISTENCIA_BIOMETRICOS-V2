import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { cmdQueryAttlog } from '@asistencia/domain';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { PrismaService } from '../prisma/prisma.service';

const empleadoPatch = z.object({
  nombre: z.string().trim().min(1).optional(),
  areaId: z.number().int().nullable().optional(),
  activo: z.boolean().optional(),
  observaciones: z.string().nullable().optional(),
  dispositivoHabitualId: z.number().int().nullable().optional(),
});

const areaBody = z.object({
  nombre: z.string().trim().min(1),
  color: z.string().trim().nullable().optional(),
});

const dispositivoPatch = z.object({
  alias: z.string().trim().nullable().optional(),
  sucursalId: z.number().int().optional(),
  horarioSemanalId: z.number().int().nullable().optional(),
  autorizado: z.boolean().optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class GestionController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- Empleados ----------

  @Get('empleados')
  @Roles('rrhh', 'admin')
  empleados(@UsuarioActual() u: UsuarioSesion, @Query('inactivos') inactivos?: string) {
    return this.prisma.client.empleado.findMany({
      where: { empresaId: u.empresaId, ...(inactivos === '1' ? {} : { activo: true }) },
      include: {
        sucursal: { select: { codigo: true, nombre: true, color: true } },
        area: { select: { id: true, nombre: true, color: true } },
        dispositivoHabitual: { select: { id: true, sn: true, alias: true } },
      },
      orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
    });
  }

  @Patch('empleados/:id')
  @Roles('rrhh', 'admin')
  async editarEmpleado(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(empleadoPatch, body);
    const previo = await this.prisma.client.empleado.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const actualizado = await this.prisma.client.empleado.update({ where: { id }, data });
    await this.auditar(u, 'empleado.editar', 'empleado', id, previo, actualizado);
    return actualizado;
  }

  // ---------- Areas ----------

  @Get('areas')
  @Roles('rrhh', 'admin')
  areas(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.area.findMany({
      where: { empresaId: u.empresaId },
      include: { _count: { select: { empleados: true } } },
      orderBy: { nombre: 'asc' },
    });
  }

  @Post('areas')
  @Roles('rrhh', 'admin')
  async crearArea(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(areaBody, body);
    const area = await this.prisma.client.area.create({
      data: { empresaId: u.empresaId, ...data },
    });
    await this.auditar(u, 'area.crear', 'area', area.id, null, area);
    return area;
  }

  @Patch('areas/:id')
  @Roles('rrhh', 'admin')
  async editarArea(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(areaBody.partial(), body);
    const previo = await this.prisma.client.area.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const area = await this.prisma.client.area.update({ where: { id }, data });
    await this.auditar(u, 'area.editar', 'area', id, previo, area);
    return area;
  }

  // ---------- Sucursales / horarios (catalogos para selects) ----------

  @Get('sucursales')
  @Roles('jefe_area', 'rrhh', 'admin')
  sucursales(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.sucursal.findMany({
      where: { empresaId: u.empresaId },
      orderBy: { codigo: 'asc' },
    });
  }

  @Get('horarios')
  @Roles('rrhh', 'admin')
  horarios(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.horarioSemanal.findMany({
      where: { empresaId: u.empresaId },
      include: { dias: { include: { turno: { include: { bloques: true } } } } },
    });
  }

  // ---------- Dispositivos ----------

  @Get('dispositivos')
  @Roles('admin')
  dispositivos(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.dispositivo.findMany({
      where: { empresaId: u.empresaId },
      include: {
        sucursal: { select: { id: true, codigo: true, nombre: true } },
        horarioSemanal: { select: { id: true, nombre: true } },
        _count: { select: { marcaciones: true, comandos: true } },
      },
      orderBy: { id: 'asc' },
    });
  }

  @Patch('dispositivos/:id')
  @Roles('admin')
  async editarDispositivo(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(dispositivoPatch, body);
    const previo = await this.prisma.client.dispositivo.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const disp = await this.prisma.client.dispositivo.update({ where: { id }, data });
    await this.auditar(u, 'dispositivo.editar', 'dispositivo', id, previo, disp);
    return disp;
  }

  /** Encola el resync historico (lo recoge el equipo en su proximo /getrequest). */
  @Post('dispositivos/:id/resync')
  @Roles('admin')
  async resync(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    const disp = await this.prisma.client.dispositivo.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!disp) throw new NotFoundException();
    const cmd = await this.prisma.client.comandoDispositivo.create({
      data: {
        dispositivoId: id,
        cmd: cmdQueryAttlog(),
        creadoPorId: u.id,
        contexto: { tipo: 'resync' },
      },
    });
    await this.auditar(u, 'dispositivo.resync', 'dispositivo', id, null, { comandoId: cmd.id });
    return { comandoId: cmd.id };
  }

  @Get('dispositivos/:id/comandos')
  @Roles('admin')
  comandos(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.prisma.client.comandoDispositivo.findMany({
      where: { dispositivoId: id, dispositivo: { empresaId: u.empresaId } },
      orderBy: { id: 'desc' },
      take: 30,
    });
  }

  // ---------- Marcaciones recientes (dashboard) ----------

  @Get('marcaciones/recientes')
  @Roles('jefe_area', 'rrhh', 'admin')
  recientes(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.marcacion.findMany({
      where: { empresaId: u.empresaId },
      include: {
        empleado: { select: { nombre: true, pin: true } },
        dispositivo: { select: { sn: true, alias: true, sucursal: { select: { codigo: true } } } },
      },
      orderBy: { id: 'desc' },
      take: 30,
    });
  }

  private auditar(
    u: UsuarioSesion,
    accion: string,
    entidad: string,
    entidadId: number,
    antes: unknown,
    despues: unknown,
  ) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad,
        entidadId: String(entidadId),
        antes: antes === null ? undefined : JSON.parse(JSON.stringify(antes)),
        despues: despues === null ? undefined : JSON.parse(JSON.stringify(despues)),
      },
    });
  }
}
