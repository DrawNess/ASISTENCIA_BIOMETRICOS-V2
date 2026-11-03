import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash as argonHash } from '@node-rs/argon2';
import type { CrearUsuarioInput, EditarUsuarioInput, UsuarioSesion } from '@asistencia/shared';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';

const SELECT = {
  id: true,
  email: true,
  rol: true,
  nombreCompleto: true,
  empleadoId: true,
  erpEmpleado: true,
  canEditMarks: true,
  activo: true,
  ultimoLogin: true,
  creado: true,
  empleado: {
    select: { id: true, nombre: true, pin: true, sucursal: { select: { codigo: true } } },
  },
  areasJefe: { select: { areaId: true } },
} satisfies Prisma.UsuarioSelect;

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
  ) {}

  listar(empresaId: number) {
    return this.prisma.client.usuario.findMany({
      where: { empresaId },
      select: SELECT,
      orderBy: [{ activo: 'desc' }, { rol: 'asc' }, { email: 'asc' }],
    });
  }

  /**
   * Cuentas para todos los empleados activos del biometrico que no tienen
   * usuario, con correo nombre.apellido@dominio y una clave inicial. Con
   * confirmar=false solo devuelve la vista previa (que correos saldrian), asi
   * RRHH revisa antes. Cada cuenta nace como Trabajador y queda auditada; al
   * final se recalculan los roles por el organigrama (ADR-024): quien tiene
   * gente a cargo pasa a Jefe de area.
   */
  async crearFaltantes(
    actor: UsuarioSesion,
    input: { dominio: string; clave: string; confirmar?: boolean },
  ) {
    const db = this.prisma.client;
    const dominio = input.dominio.trim().toLowerCase();
    const [empleados, usuarios] = await Promise.all([
      db.empleado.findMany({
        where: { empresaId: actor.empresaId, activo: true, usuario: null },
        select: {
          id: true,
          nombre: true,
          sucursal: { select: { codigo: true } },
          ficha: { select: { nombres: true, apellidoPaterno: true } },
        },
        orderBy: { nombre: 'asc' },
      }),
      db.usuario.findMany({ where: { empresaId: actor.empresaId }, select: { email: true } }),
    ]);
    const usados = new Set(usuarios.map((u) => u.email.toLowerCase()));
    const plan = empleados.map((e) => {
      const partes = partesDeNombre(e.nombre, e.ficha?.nombres, e.ficha?.apellidoPaterno);
      const base = partes.join('.') || `empleado${e.id}`;
      // Dos "Luis Quispe" no pueden compartir correo: el segundo lleva numero.
      let email = `${base}@${dominio}`;
      for (let n = 2; usados.has(email); n++) email = `${base}${n}@${dominio}`;
      usados.add(email);
      return {
        empleadoId: e.id,
        nombre: e.nombre,
        sucursal: e.sucursal.codigo,
        email,
        nombreCompleto: nombreLegible(e.nombre, e.ficha?.nombres, e.ficha?.apellidoPaterno),
      };
    });
    if (!input.confirmar) return { creados: [], plan };

    const creados: typeof plan = [];
    for (const p of plan) {
      const usuario = await db.usuario.create({
        data: {
          empresaId: actor.empresaId,
          email: p.email,
          passwordHash: await argonHash(input.clave),
          rol: 'trabajador',
          nombreCompleto: p.nombreCompleto,
          empleadoId: p.empleadoId,
          debeCambiarClave: true,
        },
        select: { id: true },
      });
      await this.auditar(actor, 'usuario.crear', usuario.id, null, {
        email: p.email,
        rol: 'trabajador',
        empleadoId: p.empleadoId,
        origen: 'cuentas faltantes',
      });
      creados.push(p);
    }
    const cambiosRol = await this.areas.sincronizarRoles(actor.empresaId, actor.id);
    return { creados, plan, cambiosRol };
  }

  /** Cuántos admin activos hay: para no dejar la empresa sin administrador. */
  async adminsActivos(empresaId: number): Promise<number> {
    return this.prisma.client.usuario.count({
      where: { empresaId, rol: 'admin', activo: true },
    });
  }

  async crear(actor: UsuarioSesion, input: CrearUsuarioInput) {
    const db = this.prisma.client;
    const email = input.email.toLowerCase();
    const yaExiste = await db.usuario.findFirst({
      where: { empresaId: actor.empresaId, email },
    });
    if (yaExiste) throw new ConflictException('Ya existe un usuario con ese email');
    await this.validarEmpleado(actor.empresaId, input.empleadoId ?? null, null);

    try {
      const usuario = await db.usuario.create({
        data: {
          empresaId: actor.empresaId,
          email,
          passwordHash: await argonHash(input.password),
          rol: input.rol,
          nombreCompleto: input.nombreCompleto ?? null,
          empleadoId: input.empleadoId ?? null,
          canEditMarks: input.canEditMarks ?? false,
          // La clave la puso el admin: la persona elige la suya al entrar (ADR-093).
          debeCambiarClave: true,
        },
        select: SELECT,
      });
      await this.auditar(actor, 'usuario.crear', usuario.id, null, { email, rol: input.rol });
    await this.areas.sincronizarRoles(actor.empresaId, actor.id);
      return usuario;
    } catch (e) {
      throw this.traducirError(e);
    }
  }

  async editar(actor: UsuarioSesion, id: number, input: EditarUsuarioInput) {
    const db = this.prisma.client;
    // Con SELECT: el hash de la clave no tiene que terminar en la auditoria.
    const previo = await db.usuario.findFirst({
      where: { id, empresaId: actor.empresaId },
      select: { ...SELECT, areasJefe: { select: { area: { select: { nombre: true } } } } },
    });
    if (!previo) throw new NotFoundException();

    // El rol acompana al organigrama: quien dirige areas no puede quedar como trabajador.
    if (input.rol === 'trabajador' && (await this.areas.supervisores(actor.empresaId)).has(id)) {
      const nombres = previo.areasJefe.map((j) => j.area.nombre).join(', ');
      throw new BadRequestException(
        nombres
          ? `Es jefe de ${nombres}. Quitalo de esas areas en el organigrama y el rol cambia solo.`
          : 'Tiene gente a cargo en el organigrama por su cargo. Cambia el organigrama y el rol cambia solo.',
      );
    }

    // No dejar la empresa sin administrador
    const quitaAdmin =
      previo.rol === 'admin' &&
      ((input.rol !== undefined && input.rol !== 'admin') || input.activo === false);
    if (quitaAdmin && (await this.adminsActivos(actor.empresaId)) <= 1) {
      throw new BadRequestException(
        'No puedes quitar o desactivar al ultimo administrador activo. Crea otro admin primero.',
      );
    }
    if (input.empleadoId !== undefined) {
      await this.validarEmpleado(actor.empresaId, input.empleadoId, id);
    }
    // La persona del ERP es de una cuenta sin ficha (ADR-102); con ficha, la da su emparejamiento.
    const conFicha = input.empleadoId !== undefined ? input.empleadoId !== null : previo.empleadoId !== null;
    if (input.erpEmpleado && conFicha) {
      throw new BadRequestException('Esta cuenta tiene ficha: su persona del ERP se elige en Integraciones → Personas');
    }

    try {
      const usuario = await db.usuario.update({
        where: { id },
        data: {
          rol: input.rol,
          nombreCompleto: input.nombreCompleto,
          empleadoId: input.empleadoId,
          // Al darle una ficha, la persona del ERP queda en la ficha.
          erpEmpleado: input.empleadoId ? null : input.erpEmpleado,
          canEditMarks: input.canEditMarks,
          activo: input.activo,
        },
        select: SELECT,
      });
      // si se desactiva, se cierran sus sesiones
      if (input.activo === false) {
        await db.sesion.deleteMany({ where: { usuarioId: id } });
      }
      const antes: Record<string, unknown> = { ...previo };
      delete antes['areasJefe'];
      await this.auditar(actor, 'usuario.editar', id, antes, usuario);
      // Vincular o desvincular un registro cambia quien tiene gente a cargo (ADR-024).
      await this.areas.sincronizarRoles(actor.empresaId, actor.id);
      return usuario;
    } catch (e) {
      throw this.traducirError(e);
    }
  }

  /** Reset por admin: fija una contrasena nueva sin conocer la anterior. */
  async resetPassword(
    actor: UsuarioSesion,
    id: number,
    password: string,
  ): Promise<{ ok: boolean }> {
    const db = this.prisma.client;
    const usuario = await db.usuario.findFirst({ where: { id, empresaId: actor.empresaId } });
    if (!usuario) throw new NotFoundException();
    await db.$transaction([
      // Clave puesta por el admin: la persona elige la suya al entrar (ADR-093).
      db.usuario.update({ where: { id }, data: { passwordHash: await argonHash(password), debeCambiarClave: true } }),
      db.sesion.deleteMany({ where: { usuarioId: id } }), // fuerza re-login
    ]);
    await this.auditar(actor, 'usuario.reset_password', id, null, { email: usuario.email });
    return { ok: true };
  }

  /** Empleados sin cuenta web (para el selector de vinculacion). */
  empleadosSinCuenta(empresaId: number, incluirId: number | null) {
    return this.prisma.client.empleado.findMany({
      where: {
        empresaId,
        activo: true,
        OR: [{ usuario: null }, ...(incluirId ? [{ id: incluirId }] : [])],
      },
      select: { id: true, nombre: true, pin: true, sucursal: { select: { codigo: true } } },
      orderBy: { nombre: 'asc' },
    });
  }

  private async validarEmpleado(
    empresaId: number,
    empleadoId: number | null,
    usuarioIdActual: number | null,
  ): Promise<void> {
    if (!empleadoId) return;
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      include: { usuario: { select: { id: true } } },
    });
    if (!empleado) throw new BadRequestException('El empleado seleccionado no existe');
    if (empleado.usuario && empleado.usuario.id !== usuarioIdActual) {
      throw new ConflictException('Ese empleado ya esta vinculado a otra cuenta');
    }
  }

  private traducirError(e: unknown): Error {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException('Email o empleado ya en uso');
    }
    return e as Error;
  }

  private auditar(
    actor: UsuarioSesion,
    accion: string,
    id: number,
    antes: unknown,
    despues: unknown,
  ) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: actor.empresaId,
        usuarioId: actor.id,
        accion,
        entidad: 'usuario',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}

/** Sin tildes, en minusculas y solo letras y numeros: "Wilmer..loayza" → ["wilmer", "loayza"]. */
function trozos(texto: string): string[] {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * nombre.apellido para el correo: de la ficha si tiene nombres y apellido;
 * si no, del nombre del biometrico: primer trozo y ultimo trozo ("Limbert
 * Joel.Laurel" → limbert.laurel). Con un solo trozo, ese ("Guadalupe").
 */
function partesDeNombre(nombre: string, nombres?: string | null, apellido?: string | null): string[] {
  const n = nombres ? trozos(nombres)[0] : undefined;
  const a = apellido ? trozos(apellido)[0] : undefined;
  if (n && a) return [n, a];
  const t = trozos(nombre);
  if (t.length === 0) return [];
  if (t.length === 1) return [t[0]!];
  return [t[0]!, t[t.length - 1]!];
}

/** "Wilmer..loayza" → "Wilmer Loayza", para el nombre completo de la cuenta. */
function nombreLegible(nombre: string, nombres?: string | null, apellido?: string | null): string {
  const base = nombres && apellido ? `${nombres} ${apellido}` : nombre;
  return base
    .split(/[\s.,_-]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}
