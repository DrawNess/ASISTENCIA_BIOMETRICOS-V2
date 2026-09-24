import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';

export interface CrearTareaInput {
  titulo: string;
  descripcion?: string | null;
  prioridad?: 'baja' | 'media' | 'alta' | 'urgente';
  /** YYYY-MM-DD; date-only para que no se corra de dia por zona horaria. */
  fechaLimite?: string | null;
  /** Sin asignado = tarea propia (quick-add). */
  asignadoId?: number;
  /** Varias personas: se crea una tarea por cada una (cada quien completa la suya). */
  asignadosIds?: number[];
}

export interface EditarTareaInput {
  titulo?: string;
  descripcion?: string | null;
  prioridad?: 'baja' | 'media' | 'alta' | 'urgente';
  fechaLimite?: string | null;
  asignadoId?: number;
}

const INCLUIR = {
  asignado: { select: { id: true, nombreCompleto: true, email: true } },
  creadaPor: { select: { id: true, nombreCompleto: true, email: true } },
  area: { select: { id: true, nombre: true, color: true } },
} as const;

@Injectable()
export class TareasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
  ) {}

  /**
   * Con varios asignados se crea una tarea POR PERSONA: si fuera una sola
   * compartida, "completada" no significaria nada (quien la hizo?).
   */
  async crearVarias(u: UsuarioSesion, input: CrearTareaInput) {
    const ids = [...new Set(input.asignadosIds ?? [])];
    if (ids.length === 0) return [await this.crear(u, input)];
    const creadas = [];
    for (const asignadoId of ids) {
      creadas.push(await this.crear(u, { ...input, asignadosIds: undefined, asignadoId }));
    }
    return creadas;
  }

  /**
   * Crear tarea. Propia si no trae asignado; para asignarle a otro hace falta
   * ser rrhh/admin, o jefe del area de esa persona.
   */
  async crear(u: UsuarioSesion, input: CrearTareaInput) {
    const asignadoId = input.asignadoId ?? u.id;
    if (asignadoId !== u.id) await this.exigirPoderAsignar(u, asignadoId);

    const tarea = await this.prisma.client.tarea.create({
      data: {
        empresaId: u.empresaId,
        titulo: input.titulo,
        descripcion: input.descripcion ?? null,
        prioridad: input.prioridad ?? 'media',
        fechaLimite: fecha(input.fechaLimite),
        asignadoId,
        creadaPorId: u.id,
        areaId: await this.areaDe(asignadoId),
      },
      include: INCLUIR,
    });

    if (asignadoId !== u.id) {
      await this.notificar(u, asignadoId, 'tarea_asignada', tarea.id, tarea.titulo);
    }
    await this.auditar(u, asignadoId === u.id ? 'tarea.crear' : 'tarea.asignar', tarea.id, null, {
      titulo: tarea.titulo,
      asignadoId,
      fechaLimite: input.fechaLimite ?? null,
    });
    return tarea;
  }

  /** Mis tareas (las que me asignaron o me cree), pendientes primero. */
  mias(u: UsuarioSesion, estado?: string) {
    return this.prisma.client.tarea.findMany({
      where: {
        empresaId: u.empresaId,
        asignadoId: u.id,
        estado: estadoValido(estado) ?? { not: 'cancelada' },
      },
      include: INCLUIR,
      orderBy: [{ estado: 'asc' }, { fechaLimite: { sort: 'asc', nulls: 'last' } }, { id: 'desc' }],
    });
  }

  /** Tareas del equipo: jefe ve sus areas; rrhh/admin todas. */
  async equipo(u: UsuarioSesion, areaId?: number, estado?: string) {
    let areas: number[] | null = null; // null = sin restriccion (rrhh/admin)
    if (u.rol === 'jefe_area') {
      areas = await this.areasDeJefe(u);
      if (areas.length === 0) throw new ForbiddenException('No sos jefe de ningun area');
    } else if (u.rol !== 'rrhh' && u.rol !== 'admin') {
      throw new ForbiddenException('Solo jefes y RRHH ven las tareas del equipo');
    }
    if (areaId && areas && !areas.includes(areaId)) {
      throw new ForbiddenException('Esa area no esta a tu cargo');
    }
    return this.prisma.client.tarea.findMany({
      where: {
        empresaId: u.empresaId,
        estado: estadoValido(estado) ?? { not: 'cancelada' },
        ...(areaId ? { areaId } : areas ? { areaId: { in: areas } } : {}),
      },
      include: INCLUIR,
      orderBy: [{ estado: 'asc' }, { fechaLimite: { sort: 'asc', nulls: 'last' } }, { id: 'desc' }],
    });
  }

  /** A quienes puedo asignarles tareas (para el select del formulario). */
  async asignables(u: UsuarioSesion) {
    if (u.rol === 'rrhh' || u.rol === 'admin') {
      return this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId, activo: true },
        select: { id: true, nombreCompleto: true, email: true },
        orderBy: { nombreCompleto: 'asc' },
      });
    }
    if (u.rol === 'jefe_area') {
      const areas = await this.areasDeJefe(u);
      if (areas.length === 0) return [];
      return this.prisma.client.usuario.findMany({
        where: {
          empresaId: u.empresaId,
          activo: true,
          empleado: { areaId: { in: areas } },
        },
        select: { id: true, nombreCompleto: true, email: true },
        orderBy: { nombreCompleto: 'asc' },
      });
    }
    return [];
  }

  /** Editar: el creador toca todo; el asignado, solo descripcion. */
  async editar(u: UsuarioSesion, id: number, input: EditarTareaInput) {
    const tarea = await this.obtener(u, id);
    const esCreador = tarea.creadaPorId === u.id;
    const esAsignado = tarea.asignadoId === u.id;
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    if (!esCreador && !esAsignado && !esGestor) {
      throw new ForbiddenException('Esta tarea no es tuya');
    }

    const data: Record<string, unknown> = {};
    if (esCreador || esGestor) {
      if (input.titulo !== undefined) data['titulo'] = input.titulo;
      if (input.prioridad !== undefined) data['prioridad'] = input.prioridad;
      if (input.fechaLimite !== undefined) data['fechaLimite'] = fecha(input.fechaLimite);
      if (input.asignadoId !== undefined && input.asignadoId !== tarea.asignadoId) {
        if (input.asignadoId !== u.id) await this.exigirPoderAsignar(u, input.asignadoId);
        data['asignadoId'] = input.asignadoId;
        data['areaId'] = await this.areaDe(input.asignadoId);
      }
    }
    if (input.descripcion !== undefined) data['descripcion'] = input.descripcion;
    if (Object.keys(data).length === 0) return tarea;

    const actualizada = await this.prisma.client.tarea.update({
      where: { id },
      data,
      include: INCLUIR,
    });
    if (data['asignadoId']) {
      await this.notificar(u, actualizada.asignadoId, 'tarea_asignada', id, actualizada.titulo);
    }
    await this.auditar(u, 'tarea.editar', id, resumen(tarea), resumen(actualizada));
    return actualizada;
  }

  async completar(u: UsuarioSesion, id: number) {
    return this.cambiarEstado(u, id, 'completada');
  }

  async reabrir(u: UsuarioSesion, id: number) {
    return this.cambiarEstado(u, id, 'pendiente');
  }

  async cancelar(u: UsuarioSesion, id: number) {
    return this.cambiarEstado(u, id, 'cancelada');
  }

  private async cambiarEstado(
    u: UsuarioSesion,
    id: number,
    estado: 'pendiente' | 'completada' | 'cancelada',
  ) {
    const tarea = await this.obtener(u, id);
    const puede =
      tarea.asignadoId === u.id ||
      tarea.creadaPorId === u.id ||
      u.rol === 'rrhh' ||
      u.rol === 'admin';
    if (!puede) throw new ForbiddenException('Esta tarea no es tuya');
    // cancelar es del que la creo (o gestion): el asignado no anula el pedido
    if (estado === 'cancelada' && tarea.creadaPorId !== u.id && u.rol === 'trabajador') {
      throw new ForbiddenException('Solo quien la creo puede cancelarla');
    }
    const actualizada = await this.prisma.client.tarea.update({
      where: { id },
      data: { estado, completadaEn: estado === 'completada' ? new Date() : null },
      include: INCLUIR,
    });
    await this.auditar(u, `tarea.${estado}`, id, { estado: tarea.estado }, { estado });
    return actualizada;
  }

  /** Suma un pomodoro completado enfocado en esta tarea (widget del Inicio). */
  async pomodoro(u: UsuarioSesion, id: number) {
    const tarea = await this.obtener(u, id);
    if (tarea.asignadoId !== u.id) {
      throw new ForbiddenException('Solo el asignado suma pomodoros');
    }
    return this.prisma.client.tarea.update({
      where: { id },
      data: { pomodoros: { increment: 1 } },
      include: INCLUIR,
    });
  }

  // ---------- helpers ----------

  private async obtener(u: UsuarioSesion, id: number) {
    const tarea = await this.prisma.client.tarea.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!tarea) throw new NotFoundException('Tarea no encontrada');
    return tarea;
  }

  private async exigirPoderAsignar(u: UsuarioSesion, asignadoId: number): Promise<void> {
    const destino = await this.prisma.client.usuario.findFirst({
      where: { id: asignadoId, empresaId: u.empresaId, activo: true },
      select: { id: true, empleado: { select: { areaId: true } } },
    });
    if (!destino) throw new BadRequestException('Ese usuario no existe o esta inactivo');
    if (u.rol === 'rrhh' || u.rol === 'admin') return;
    if (u.rol === 'jefe_area') {
      const areas = await this.areasDeJefe(u);
      const areaDestino = destino.empleado?.areaId ?? null;
      if (areaDestino && areas.includes(areaDestino)) return;
      throw new ForbiddenException('Solo podes asignar tareas a tu equipo');
    }
    throw new ForbiddenException('No podes asignar tareas a otros');
  }

  /** Area del asignado (snapshot para "tareas de mi equipo"). */
  private async areaDe(usuarioId: number): Promise<number | null> {
    const usuario = await this.prisma.client.usuario.findUnique({
      where: { id: usuarioId },
      select: { empleado: { select: { areaId: true } } },
    });
    return usuario?.empleado?.areaId ?? null;
  }

  /** Las areas que dirige y todas las que cuelgan de ellas (ADR-023). */
  private areasDeJefe(u: UsuarioSesion): Promise<number[]> {
    return this.areas.subarbolDeJefe(u.empresaId, u.id);
  }

  /** El payload lleva titulo y quien asigna para que el aviso diga de que es. */
  private async notificar(
    u: UsuarioSesion,
    usuarioId: number,
    plantilla: string,
    tareaId: number,
    titulo: string,
  ): Promise<void> {
    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId: u.empresaId,
        canal: 'inapp',
        usuarioId,
        destinatario: String(usuarioId),
        plantilla,
        payload: { tareaId, titulo, de: u.nombreCompleto || u.email },
        estado: 'enviado',
        enviadoEn: new Date(),
      },
    });
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'tarea',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}

function fecha(v?: string | null): Date | null {
  return v ? new Date(`${v}T00:00:00Z`) : null;
}

function estadoValido(v?: string): 'pendiente' | 'completada' | 'cancelada' | undefined {
  return v === 'pendiente' || v === 'completada' || v === 'cancelada' ? v : undefined;
}

function resumen(t: { titulo: string; asignadoId: number; prioridad: string }): unknown {
  return { titulo: t.titulo, asignadoId: t.asignadoId, prioridad: t.prioridad };
}
