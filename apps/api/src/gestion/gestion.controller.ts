import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { cmdQueryAttlog, cmdQueryTabla, esPush3x } from '@asistencia/domain';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';
import { exigirAjustesEnLaApp } from '../integraciones/ajustes-copia';
import { erpActivo } from '../integraciones/ajuste-erp';

const empleadoPatch = z.object({
  nombre: z.string().trim().min(1).optional(),
  areaId: z.number().int().nullable().optional(),
  /** La sucursal se corrige desde la pagina de la persona (2026-10-20): el equipo la pone al crear. */
  sucursalId: z.number().int().optional(),
  activo: z.boolean().optional(),
  observaciones: z.string().nullable().optional(),
  dispositivoHabitualId: z.number().int().nullable().optional(),
});

/** Un area es solo nombre y color: la estructura la dan los cargos (ADR-024). */
const areaBody = z.object({
  nombre: z.string().trim().min(1),
  color: z.string().trim().nullable().optional(),
});

const personasBody = z.object({ empleadoIds: z.array(z.number().int().positive()).max(2000) });

const dispositivoPatch = z.object({
  alias: z.string().trim().nullable().optional(),
  sucursalId: z.number().int().optional(),
  horarioSemanalId: z.number().int().nullable().optional(),
  autorizado: z.boolean().optional(),
});

const sucursalCrear = z.object({
  codigo: z.string().trim().min(1).max(10),
  nombre: z.string().trim().min(1),
  timezone: z.string().trim().min(1).nullable().optional(),
  color: z.string().trim().nullable().optional(),
  horarioSemanalId: z.number().int().nullable().optional(),
  /** Quien imprime la asistencia de la sucursal y la hace firmar (ADR-133); null = cada jefe directo. */
  firmaUsuarioId: z.number().int().nullable().optional(),
});

/** 'OF', 'LLJ': corto, mayusculas, sin espacios ni guiones (doc esquema). */
function normalizarCodigo(codigo: string): string {
  return codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Las imagenes de marca viajan como data URL y se guardan en empresa.branding.
// Van a la base y no al disco: sobreviven a los deploys y no dependen de un
// volumen montado ni de permisos del servidor.
const DATA_URL_IMG = /^data:image\/(png|jpe?g|svg\+xml|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMG = 400_000; // ~300 KB de imagen real
const imagenMarca = z
  .union([
    z.string().regex(DATA_URL_IMG, 'Formato de imagen no soportado').max(MAX_IMG),
    z.literal(''),
  ])
  .nullish();

const empresaPatch = z.object({
  nombre: z.string().trim().min(1).optional(),
  timezone: z.string().trim().min(1).optional(),
  branding: z
    .object({
      /** Logo completo (barra superior). */
      logo: imagenMarca,
      /** Isotipo cuadrado (menu lateral, favicon). */
      isotipo: imagenMarca,
    })
    .partial()
    .optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class GestionController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areasSvc: AreasService,
  ) {}

  // ---------- Empleados ----------

  @Get('empleados')
  @Permiso('empleados.gestionar')
  async empleados(@UsuarioActual() u: UsuarioSesion, @Query('inactivos') inactivos?: string) {
    const filas = await this.prisma.client.empleado.findMany({
      // Un registro unido a otro (ADR-139) no es otra persona: no sale en la lista.
      where: { empresaId: u.empresaId, unidoAId: null, ...(inactivos === '1' ? {} : { activo: true }) },
      include: {
        sucursal: { select: { codigo: true, nombre: true, color: true } },
        area: { select: { id: true, nombre: true, color: true } },
        dispositivoHabitual: { select: { id: true, sn: true, alias: true } },
        ficha: { select: { cargo: true, fotoUrl: true, emailCorporativo: true } },
      },
      orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
    });
    return filas.map(aplanarFicha);
  }

  /** Una persona con la misma forma que la lista: la pagina de la persona (2026-10-20) edita lo del equipo. */
  @Get('empleados/:id')
  @Permiso('empleados.gestionar')
  async empleado(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id, empresaId: u.empresaId },
      include: {
        sucursal: { select: { codigo: true, nombre: true, color: true } },
        area: { select: { id: true, nombre: true, color: true } },
        dispositivoHabitual: { select: { id: true, sn: true, alias: true } },
        ficha: { select: { cargo: true, fotoUrl: true, emailCorporativo: true } },
      },
    });
    if (!e) throw new NotFoundException();
    return aplanarFicha(e);
  }

  @Patch('empleados/:id')
  @Permiso('empleados.gestionar')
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
    await this.prisma.exigirDeLaEmpresa(u.empresaId, {
      areaId: data.areaId,
      sucursalId: data.sucursalId,
      dispositivoId: data.dispositivoHabitualId,
    });
    // Con la persona en el ERP, la baja nace alla (Personal › Despedir, ADR-131):
    // aqui «Inactivo» solo suspende el acceso (cierra su cuenta) y la persona sigue activa.
    let suspendido = false;
    if (data.activo === false && previo.activo) {
      const vinculo = await this.prisma.client.erpVinculo.findUnique({ where: { empleadoId: id }, select: { erpEmpleado: true } });
      if (vinculo?.erpEmpleado && (await erpActivo(this.prisma, u.empresaId))) {
        delete data.activo;
        suspendido = true;
      }
    }
    const actualizado = await this.prisma.client.empleado.update({ where: { id }, data });
    await this.auditar(u, 'empleado.editar', 'empleado', id, previo, actualizado);
    const cuentaCerrada = suspendido
      ? await this.areasSvc.cerrarCuentaDeBaja(u.empresaId, id, u.id, 'acceso suspendido; la baja se registra en el ERP')
      : previo.activo && !actualizado.activo
        ? await this.areasSvc.cerrarCuentaDeBaja(u.empresaId, id, u.id)
        : null;
    if (suspendido) return { ...actualizado, cuentaCerrada, suspendido };
    // Cambiar de area o dar de baja mueve la cadena de mando: los roles la siguen (ADR-024).
    await this.areasSvc.sincronizarRoles(u.empresaId, u.id);
    return { ...actualizado, cuentaCerrada };
  }

  // ---------- Areas ----------

  @Get('areas')
  @Permiso('empleados.gestionar')
  areas(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.area.findMany({
      where: { empresaId: u.empresaId },
      include: { _count: { select: { empleados: true } } },
      orderBy: { nombre: 'asc' },
    });
  }

  @Post('areas')
  @Permiso('empleados.gestionar')
  async crearArea(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(areaBody, body);
    const area = await this.prisma.client.area.create({
      data: { empresaId: u.empresaId, ...data },
    });
    await this.auditar(u, 'area.crear', 'area', area.id, null, area);
    return area;
  }

  @Patch('areas/:id')
  @Permiso('empleados.gestionar')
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

  /**
   * Cambia el cargo de una persona (desde el organigrama o desde Cargos). El
   * cargo lleva al area: si el catalogo lo ubica en un area, la persona pasa
   * ahi. Queda auditado y los roles se recalculan (ADR-024).
   */
  @Patch('empleados/:id/cargo')
  @Permiso('empleados.gestionar')
  async cambiarCargo(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const { cargo } = parse(z.object({ cargo: z.string().trim().max(120).nullable() }), body);
    const r = await this.asignarCargo(u, id, cargo);
    await this.areasSvc.sincronizarRoles(u.empresaId, u.id);
    return r;
  }

  /**
   * Quienes ocupan un cargo: se manda la lista completa. Los que faltan se
   * quedan sin cargo; los nuevos entran, vengan del cargo que vengan.
   */
  @Put('cargos/:nombre/personas')
  @Permiso('empleados.gestionar')
  async personasDelCargo(
    @UsuarioActual() u: UsuarioSesion,
    @Param('nombre') nombre: string,
    @Body() body: unknown,
  ) {
    const { empleadoIds } = parse(personasBody, body);
    const def = (await this.areasSvc.cargos(u.empresaId)).find(
      (c) => c.nombre.toLowerCase() === nombre.trim().toLowerCase(),
    );
    if (!def) throw new NotFoundException('Ese cargo no esta en el catalogo');
    const actuales = await this.prisma.client.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ficha: { cargo: { equals: def.nombre, mode: 'insensitive' } },
      },
      select: { id: true },
    });
    const quedan = new Set(empleadoIds);
    // Si alguna de las que cambian tiene el cargo del ERP, no se cambia ninguna (no queda a medias).
    const tocadas = [...actuales.filter((e) => !quedan.has(e.id)).map((e) => e.id), ...empleadoIds.filter((id) => !actuales.some((e) => e.id === id))];
    const delErp = await this.areasSvc.conCargoDelErp(u.empresaId, tocadas);
    if (delErp.length) {
      throw new BadRequestException(`El cargo de ${delErp.join(', ')} viene del ERP: se cambia alla y llega solo a la app`);
    }
    let cambios = 0;
    for (const e of actuales) {
      if (!quedan.has(e.id)) {
        await this.asignarCargo(u, e.id, null);
        cambios++;
      }
    }
    const yaEstan = new Set(actuales.map((e) => e.id));
    for (const id of empleadoIds) {
      if (!yaEstan.has(id)) {
        await this.asignarCargo(u, id, def.nombre);
        cambios++;
      }
    }
    await this.areasSvc.sincronizarRoles(u.empresaId, u.id);
    return { ok: true, cambios };
  }

  /** El cargo lleva al area; un cargo que vino del ERP no se cambia aca (AreasService, ADR-052). */
  private asignarCargo(u: UsuarioSesion, id: number, cargo: string | null) {
    return this.areasSvc.asignarCargo(u.empresaId, u.id, id, cargo);
  }

  /** Catalogo de cargos de la empresa, para la ficha y la importacion. */
  @Get('cargos')
  @Permiso('empleados.gestionar')
  cargos(@UsuarioActual() u: UsuarioSesion) {
    return this.areasSvc.cargosDetalle(u.empresaId);
  }

  @Delete('areas/:id')
  @Permiso('empleados.gestionar')
  async borrarArea(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    const area = await this.prisma.client.area.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { _count: { select: { empleados: true, jefes: true } } },
    });
    if (!area) throw new NotFoundException('Area no encontrada');
    if (area._count.empleados > 0) {
      throw new BadRequestException(
        `Hay ${area._count.empleados} personas en esta area. Cambiales el cargo (y con el, el area) antes de borrarla.`,
      );
    }
    const cargosDelArea = (await this.areasSvc.cargos(u.empresaId)).filter((c) => c.areaId === id);
    if (cargosDelArea.length > 0) {
      throw new BadRequestException(
        `Hay ${cargosDelArea.length} cargos en esta area (${cargosDelArea.map((c) => c.nombre).join(', ')}). Cambiales el area en Cargos antes de borrarla.`,
      );
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.areaJefe.deleteMany({ where: { areaId: id } });
      await tx.area.delete({ where: { id } });
    });
    await this.auditar(u, 'area.borrar', 'area', id, area, null);
    return { ok: true };
  }

  // ---------- Empresa ----------

  @Get('empresa')
  @Permiso('configuracion.gestionar')
  empresa(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.empresa.findUnique({
      where: { id: u.empresaId },
      select: { id: true, nombre: true, slug: true, timezone: true, branding: true },
    });
  }

  /** Marca de la empresa para el shell: la necesita cualquiera que entre. */
  @Get('empresa/branding')
  async branding(@UsuarioActual() u: UsuarioSesion) {
    const emp = await this.prisma.client.empresa.findUnique({
      where: { id: u.empresaId },
      select: { nombre: true, branding: true },
    });
    const marca = (emp?.branding ?? {}) as Record<string, unknown>;
    return {
      nombre: emp?.nombre ?? '',
      logo: typeof marca['logo'] === 'string' ? marca['logo'] : null,
      isotipo: typeof marca['isotipo'] === 'string' ? marca['isotipo'] : null,
    };
  }

  @Patch('empresa')
  @Permiso('configuracion.gestionar')
  async editarEmpresa(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const { branding, ...campos } = parse(empresaPatch, body);
    const previo = await this.prisma.client.empresa.findUnique({ where: { id: u.empresaId } });

    // Se mezcla con lo que ya habia: mandar solo el isotipo no borra el logo.
    // Cadena vacia o null = quitar esa imagen.
    let marca: Record<string, string> | undefined;
    if (branding) {
      const actual = (previo?.branding ?? {}) as Record<string, unknown>;
      marca = {};
      for (const clave of ['logo', 'isotipo'] as const) {
        const nuevo = branding[clave];
        const valor = nuevo === undefined ? actual[clave] : nuevo;
        if (typeof valor === 'string' && valor) marca[clave] = valor;
      }
    }

    const emp = await this.prisma.client.empresa.update({
      where: { id: u.empresaId },
      data: marca ? { ...campos, branding: marca } : campos,
      select: { id: true, nombre: true, slug: true, timezone: true, branding: true },
    });
    // La auditoria no guarda las imagenes: solo que cambiaron, para no inflarla.
    await this.auditar(
      u,
      'empresa.editar',
      'empresa',
      u.empresaId,
      resumirMarca(previo),
      resumirMarca(emp),
    );
    return emp;
  }

  // ---------- Sucursales / horarios (catalogos para selects) ----------

  @Get('sucursales')
  @Permiso('reportes.ver', 'reportes.equipo')
  sucursales(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.sucursal.findMany({
      where: { empresaId: u.empresaId },
      include: {
        _count: { select: { empleados: true, dispositivos: true } },
        firmaUsuario: { select: { id: true, nombreCompleto: true, email: true, empleado: { select: { nombre: true } } } },
      },
      orderBy: { codigo: 'asc' },
    });
  }

  @Post('sucursales')
  @Permiso('configuracion.gestionar')
  async crearSucursal(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(sucursalCrear, body);
    await this.prisma.exigirDeLaEmpresa(u.empresaId, { horarioSemanalId: data.horarioSemanalId });
    await this.exigirUsuarioActivo(u.empresaId, data.firmaUsuarioId);
    const codigo = normalizarCodigo(data.codigo);
    if (!codigo) throw new BadRequestException('El codigo debe tener letras o numeros');
    const existe = await this.prisma.client.sucursal.findUnique({
      where: { empresaId_codigo: { empresaId: u.empresaId, codigo } },
    });
    if (existe) throw new BadRequestException(`Ya existe una sucursal con el codigo ${codigo}`);
    const suc = await this.prisma.client.sucursal.create({
      data: { empresaId: u.empresaId, ...data, codigo },
    });
    await this.auditar(u, 'sucursal.crear', 'sucursal', suc.id, null, suc);
    return suc;
  }

  @Patch('sucursales/:id')
  @Permiso('configuracion.gestionar')
  async editarSucursal(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(sucursalCrear.partial(), body);
    const previo = await this.prisma.client.sucursal.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    if (data.horarioSemanalId !== undefined && data.horarioSemanalId !== previo.horarioSemanalId) {
      await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los horarios de cada sucursal');
    }
    await this.prisma.exigirDeLaEmpresa(u.empresaId, { horarioSemanalId: data.horarioSemanalId });
    await this.exigirUsuarioActivo(u.empresaId, data.firmaUsuarioId);
    const patch: Record<string, unknown> = { ...data };
    if (data.codigo !== undefined) {
      const codigo = normalizarCodigo(data.codigo);
      if (!codigo) throw new BadRequestException('El codigo debe tener letras o numeros');
      if (codigo !== previo.codigo) {
        const existe = await this.prisma.client.sucursal.findUnique({
          where: { empresaId_codigo: { empresaId: u.empresaId, codigo } },
        });
        if (existe) throw new BadRequestException(`Ya existe una sucursal con el codigo ${codigo}`);
      }
      patch.codigo = codigo;
    }
    const suc = await this.prisma.client.sucursal.update({ where: { id }, data: patch });
    await this.auditar(u, 'sucursal.editar', 'sucursal', id, previo, suc);
    return suc;
  }

  @Get('horarios')
  @Permiso('empleados.gestionar')
  horarios(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.horarioSemanal.findMany({
      where: { empresaId: u.empresaId },
      include: { dias: { include: { turno: { include: { bloques: true } } } } },
    });
  }

  @Delete('sucursales/:id')
  @Permiso('configuracion.gestionar')
  async borrarSucursal(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    const sucursal = await this.prisma.client.sucursal.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { _count: { select: { empleados: true, dispositivos: true } } },
    });
    if (!sucursal) throw new NotFoundException('Sucursal no encontrada');
    const { empleados, dispositivos } = sucursal._count;
    if (empleados > 0 || dispositivos > 0) {
      const partes = [
        empleados > 0 ? `${empleados} empleados` : '',
        dispositivos > 0 ? `${dispositivos} equipos` : '',
      ].filter(Boolean);
      throw new BadRequestException(
        `La sucursal tiene ${partes.join(' y ')}. Movelos a otra sucursal antes de borrarla.`,
      );
    }
    const quedan = await this.prisma.client.sucursal.count({ where: { empresaId: u.empresaId } });
    if (quedan <= 1) throw new BadRequestException('Tiene que quedar al menos una sucursal');
    await this.prisma.client.sucursal.delete({ where: { id } });
    await this.auditar(u, 'sucursal.borrar', 'sucursal', id, sucursal, null);
    return { ok: true };
  }

  // ---------- Dispositivos ----------

  @Get('dispositivos')
  @Permiso('equipos.gestionar')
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

  /** Catalogo liviano para filtros (reportes, dashboard): no expone contadores. */
  @Get('dispositivos/catalogo')
  @Permiso('reportes.ver', 'reportes.equipo')
  async dispositivosCatalogo(@UsuarioActual() u: UsuarioSesion) {
    const equipos = await this.prisma.client.dispositivo.findMany({
      where: { empresaId: u.empresaId },
      select: {
        id: true,
        sn: true,
        alias: true,
        sucursal: { select: { codigo: true } },
      },
      orderBy: { id: 'asc' },
    });
    return equipos.map((d) => ({
      id: d.id,
      nombre: `${d.alias ?? d.sn} (${d.sucursal.codigo})`,
    }));
  }

  @Patch('dispositivos/:id')
  @Permiso('equipos.gestionar')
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
    if (data.horarioSemanalId !== undefined && data.horarioSemanalId !== previo.horarioSemanalId) {
      await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los horarios de cada biométrico');
    }
    await this.prisma.exigirDeLaEmpresa(u.empresaId, {
      sucursalId: data.sucursalId,
      horarioSemanalId: data.horarioSemanalId,
    });
    const disp = await this.prisma.client.dispositivo.update({ where: { id }, data });
    await this.auditar(u, 'dispositivo.editar', 'dispositivo', id, previo, disp);

    // Al asignarle sucursal, sus empleados auto-creados (que quedaron en la
    // sucursal anterior, tipicamente 'SIN') se mudan con el: si no, el
    // historico importado queda huerfano y las marcas nuevas crean duplicados.
    let empleadosMovidos = 0;
    if (data.sucursalId && data.sucursalId !== previo.sucursalId) {
      const db = this.prisma.client;
      const candidatos = await db.empleado.findMany({
        where: { dispositivoHabitualId: id, sucursalId: previo.sucursalId },
        select: { id: true, pin: true },
      });
      const ocupados = new Set(
        (
          await db.empleado.findMany({
            where: { empresaId: u.empresaId, sucursalId: data.sucursalId },
            select: { pin: true },
          })
        ).map((e) => e.pin),
      );
      const movibles = candidatos.filter((c) => !ocupados.has(c.pin));
      if (movibles.length > 0) {
        const res = await db.empleado.updateMany({
          where: { id: { in: movibles.map((c) => c.id) } },
          data: { sucursalId: data.sucursalId },
        });
        empleadosMovidos = res.count;
      }
      const conflictos = candidatos.length - movibles.length;
      if (empleadosMovidos > 0 || conflictos > 0) {
        await this.auditar(u, 'dispositivo.mover_empleados', 'dispositivo', id, null, {
          deSucursal: previo.sucursalId,
          aSucursal: data.sucursalId,
          movidos: empleadosMovidos,
          conflictosPin: candidatos.filter((c) => ocupados.has(c.pin)).map((c) => c.pin),
        });
      }
    }
    return { ...disp, empleadosMovidos };
  }

  /** Encola el resync historico (lo recoge el equipo en su proximo /getrequest). */
  @Post('dispositivos/:id/resync')
  @Permiso('equipos.gestionar')
  async resync(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    const disp = await this.prisma.client.dispositivo.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!disp) throw new NotFoundException();
    // Firmware PUSH 3.x (SenseFace/SpeedFace): la sintaxis vieja da Return=-629.
    // En 3.x se pide ademas la tabla user: trae TODOS los registrados con nombre
    // (en el protocolo clasico los nombres llegan solos por OPERLOG/USERINFO).
    const cmds = esPush3x(disp.info)
      ? [cmdQueryTabla('user'), cmdQueryTabla('transaction')]
      : [cmdQueryAttlog()];
    const creados = [];
    for (const c of cmds) {
      creados.push(
        await this.prisma.client.comandoDispositivo.create({
          data: {
            dispositivoId: id,
            cmd: c,
            creadoPorId: u.id,
            contexto: { tipo: 'resync' },
          },
        }),
      );
    }
    const ids = creados.map((c) => c.id);
    await this.auditar(u, 'dispositivo.resync', 'dispositivo', id, null, { comandoIds: ids });
    return { comandoId: ids[ids.length - 1] };
  }

  @Get('dispositivos/:id/comandos')
  @Permiso('equipos.gestionar')
  comandos(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.prisma.client.comandoDispositivo.findMany({
      where: { dispositivoId: id, dispositivo: { empresaId: u.empresaId } },
      orderBy: { id: 'desc' },
      take: 30,
    });
  }

  /**
   * Elimina un equipo y su rastro (comandos, y sus marcas si se confirma).
   * Los empleados quedan (se les desvincula el equipo habitual). Borrar marcas
   * es destructivo: exige ?confirmarMarcas=true cuando el equipo tiene datos.
   */
  @Delete('dispositivos/:id')
  @Permiso('equipos.gestionar')
  async eliminarDispositivo(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Query('confirmarMarcas') confirmarMarcas?: string,
  ) {
    const disp = await this.prisma.client.dispositivo.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { _count: { select: { marcaciones: true } } },
    });
    if (!disp) throw new NotFoundException();
    const marcas = disp._count.marcaciones;
    if (marcas > 0 && confirmarMarcas !== 'true') {
      throw new BadRequestException(
        `El equipo tiene ${marcas} marcas. Se requiere confirmacion explicita para eliminarlas.`,
      );
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.comandoDispositivo.deleteMany({ where: { dispositivoId: id } });
      await tx.empleado.updateMany({
        where: { dispositivoHabitualId: id },
        data: { dispositivoHabitualId: null },
      });
      if (marcas > 0) await tx.marcacion.deleteMany({ where: { dispositivoId: id } });
      await tx.dispositivo.delete({ where: { id } });
    });
    await this.auditar(u, 'dispositivo.eliminar', 'dispositivo', id, disp, null);
    return { ok: true, marcasEliminadas: marcas };
  }

  // ---------- Marcaciones recientes (dashboard) ----------

  @Get('marcaciones/recientes')
  @Permiso('reportes.ver')
  recientes(@UsuarioActual() u: UsuarioSesion) {
    return this.prisma.client.marcacion.findMany({
      where: { empresaId: u.empresaId },
      include: {
        empleado: { select: { nombre: true, pin: true } },
        dispositivo: { select: { sn: true, alias: true, sucursal: { select: { codigo: true } } } },
        // Las de la app del celular: para abrir la foto y la ubicacion (ADR-066).
        movil: { select: { id: true, estado: true, alertas: true, fotoBorrada: true } },
      },
      orderBy: { id: 'desc' },
      take: 30,
    });
  }

  /** El responsable de firmas de una sucursal es una cuenta activa de la empresa (ADR-133). */
  private async exigirUsuarioActivo(empresaId: number, usuarioId: number | null | undefined): Promise<void> {
    if (usuarioId === null || usuarioId === undefined) return;
    const u = await this.prisma.client.usuario.findFirst({ where: { id: usuarioId, empresaId, activo: true }, select: { id: true } });
    if (!u) throw new BadRequestException('Esa cuenta no existe o está suspendida');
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

/** Para auditoria: se anota que imagenes hay, no su contenido. */
function resumirMarca(empresa: { branding?: unknown } | null): unknown {
  if (!empresa) return null;
  const marca = (empresa.branding ?? {}) as Record<string, unknown>;
  return { ...empresa, branding: Object.keys(marca).join(', ') || 'sin imagenes' };
}

/**
 * El cargo de la ficha va plano: Cargos y Organigrama ordenan a la gente por el. La foto y el
 * correo corporativo, igual: el directorio de Empleados los muestra en cada tarjeta.
 */
function aplanarFicha<T extends { ficha: { cargo: string | null; fotoUrl: string | null; emailCorporativo: string | null } | null }>({
  ficha,
  ...e
}: T) {
  return {
    ...e,
    cargo: ficha?.cargo ?? null,
    fotoUrl: ficha?.fotoUrl ?? null,
    emailCorporativo: ficha?.emailCorporativo ?? null,
  };
}
