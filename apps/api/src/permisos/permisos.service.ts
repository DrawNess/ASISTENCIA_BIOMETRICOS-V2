import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import type { EstadoPermiso, Prisma, TipoPermiso } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';

export interface SolicitudInput {
  tipo: TipoPermiso;
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  motivo: string;
  /** rrhh/admin pueden registrar por otro empleado (alta directa) */
  empleadoId?: number;
}

const INCLUIR = {
  empleado: {
    select: {
      id: true,
      nombre: true,
      pin: true,
      areaId: true,
      sucursal: { select: { codigo: true } },
    },
  },
  solicitadoPor: { select: { nombreCompleto: true, email: true } },
  aprobadoJefePor: { select: { nombreCompleto: true, email: true } },
  aprobadoRrhhPor: { select: { nombreCompleto: true, email: true } },
} satisfies Prisma.PermisoInclude;

/**
 * Flujo de dos etapas (ADR-010):
 * solicitado -> (jefe de area) aprobado_jefe -> (RRHH) aprobado
 * con rechazo en cualquier etapa y cancelacion del solicitante.
 */
@Injectable()
export class PermisosService {
  constructor(private readonly prisma: PrismaService) {}

  async solicitar(u: UsuarioSesion, input: SolicitudInput) {
    const db = this.prisma.client;
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    const empleadoId = esGestor && input.empleadoId ? input.empleadoId : u.empleadoId;
    if (!empleadoId) {
      throw new BadRequestException(
        'Tu cuenta no esta vinculada a un empleado. Pide a RRHH que la vincule.',
      );
    }
    if (input.fechaDesde > input.fechaHasta) {
      throw new BadRequestException('El rango de fechas es invalido');
    }

    const solape = await db.permiso.findFirst({
      where: {
        empleadoId,
        estado: { in: ['solicitado', 'aprobado_jefe', 'aprobado'] },
        fechaDesde: { lte: fecha(input.fechaHasta) },
        fechaHasta: { gte: fecha(input.fechaDesde) },
      },
    });
    if (solape) {
      throw new BadRequestException('Ya existe un permiso vigente o en tramite para esas fechas');
    }

    // alta directa de RRHH/admin para otro empleado: nace aprobado (caso V1);
    // solicitud de un jefe de area: salta su propia etapa
    const estado: EstadoPermiso =
      esGestor && input.empleadoId && input.empleadoId !== u.empleadoId
        ? 'aprobado'
        : u.rol === 'jefe_area'
          ? 'aprobado_jefe'
          : 'solicitado';

    const permiso = await db.permiso.create({
      data: {
        empresaId: u.empresaId,
        empleadoId,
        tipo: input.tipo,
        fechaDesde: fecha(input.fechaDesde),
        fechaHasta: fecha(input.fechaHasta),
        medioDia: input.medioDia,
        motivo: input.motivo,
        estado,
        solicitadoPorId: u.id,
        ...(estado === 'aprobado' ? { aprobadoRrhhPorId: u.id, aprobadoRrhhEn: new Date() } : {}),
      },
      include: INCLUIR,
    });

    await this.auditar(u, permiso.id, `permiso.crear_${estado}`, { motivo: input.motivo });
    if (estado === 'solicitado') {
      await this.notificarJefes(
        permiso.empleado.areaId,
        u.empresaId,
        permiso.id,
        permiso.tipo,
        permiso.empleado.nombre,
      );
    }
    if (estado === 'aprobado_jefe') {
      await this.notificarRrhh(u.empresaId, permiso.id, permiso.tipo, permiso.empleado.nombre);
    }
    return permiso;
  }

  async mios(u: UsuarioSesion) {
    if (!u.empleadoId) return [];
    return this.conEtapa(
      await this.prisma.client.permiso.findMany({
        where: { empleadoId: u.empleadoId },
        include: INCLUIR,
        orderBy: { id: 'desc' },
        take: 50,
      }),
    );
  }

  /**
   * Anota si el area del empleado tiene jefe, para que la lista pueda dibujar
   * el camino real: sin jefe la etapa 1 no existe y la solicitud arranca
   * directamente en RRHH.
   */
  private async conEtapa<T extends { empleado: { areaId: number | null } }>(
    lista: T[],
  ): Promise<Array<T & { tieneJefe: boolean }>> {
    const areas = lista.map((p) => p.empleado.areaId).filter((a): a is number => a !== null);
    if (areas.length === 0) return lista.map((p) => ({ ...p, tieneJefe: false }));
    const conJefe = new Set(
      (
        await this.prisma.client.areaJefe.findMany({
          where: { areaId: { in: [...new Set(areas)] } },
          select: { areaId: true },
        })
      ).map((a) => a.areaId),
    );
    return lista.map((p) => ({
      ...p,
      tieneJefe: p.empleado.areaId !== null && conJefe.has(p.empleado.areaId),
    }));
  }

  /** Bandeja segun rol: jefe = solicitados de sus areas; rrhh/admin = etapa final. */
  async bandeja(u: UsuarioSesion) {
    const db = this.prisma.client;
    if (u.rol === 'jefe_area') {
      const areas = await this.areasDeJefe(u.id);
      return this.conEtapa(
        await db.permiso.findMany({
          where: {
            empresaId: u.empresaId,
            estado: 'solicitado',
            empleado: { areaId: { in: areas } },
          },
          include: INCLUIR,
          orderBy: { id: 'asc' },
        }),
      );
    }
    if (u.rol === 'rrhh' || u.rol === 'admin') {
      const areasConJefe = await db.areaJefe.findMany({ select: { areaId: true } });
      const ids = [...new Set(areasConJefe.map((a) => a.areaId))];
      return this.conEtapa(
        await db.permiso.findMany({
          where: {
            empresaId: u.empresaId,
            OR: [
              { estado: 'aprobado_jefe' },
              // sin jefe que apruebe la etapa 1: cae directo a RRHH
              {
                estado: 'solicitado',
                empleado: { OR: [{ areaId: null }, { areaId: { notIn: ids } }] },
              },
            ],
          },
          include: INCLUIR,
          orderBy: { id: 'asc' },
        }),
      );
    }
    return [];
  }

  async aprobar(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    if (permiso.estado === 'solicitado') {
      await this.autorizarEtapaJefe(u, permiso.empleado.areaId);
      const r = await this.prisma.client.permiso.update({
        where: { id },
        data: { estado: 'aprobado_jefe', aprobadoJefePorId: u.id, aprobadoJefeEn: new Date() },
        include: INCLUIR,
      });
      await this.auditar(u, id, 'permiso.aprobar_jefe');
      await this.notificarRrhh(u.empresaId, id, permiso.tipo, permiso.empleado.nombre);
      await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_avanza', permiso.tipo);
      return r;
    }
    if (permiso.estado === 'aprobado_jefe') {
      if (u.rol !== 'rrhh' && u.rol !== 'admin')
        throw new ForbiddenException('Etapa final: solo RRHH');
      const r = await this.prisma.client.permiso.update({
        where: { id },
        data: { estado: 'aprobado', aprobadoRrhhPorId: u.id, aprobadoRrhhEn: new Date() },
        include: INCLUIR,
      });
      await this.auditar(u, id, 'permiso.aprobar_rrhh');
      await this.notificarSolicitante(
        permiso.solicitadoPorId,
        id,
        'permiso_aprobado',
        permiso.tipo,
      );
      return r;
    }
    throw new BadRequestException(`El permiso esta en estado ${permiso.estado}`);
  }

  async rechazar(u: UsuarioSesion, id: number, motivo: string) {
    const permiso = await this.obtener(u, id);
    if (permiso.estado !== 'solicitado' && permiso.estado !== 'aprobado_jefe') {
      throw new BadRequestException(`El permiso esta en estado ${permiso.estado}`);
    }
    const etapa = permiso.estado === 'solicitado' ? 'jefe' : 'rrhh';
    if (etapa === 'jefe') await this.autorizarEtapaJefe(u, permiso.empleado.areaId);
    else if (u.rol !== 'rrhh' && u.rol !== 'admin')
      throw new ForbiddenException('Etapa final: solo RRHH');

    const r = await this.prisma.client.permiso.update({
      where: { id },
      data: {
        estado: 'rechazado',
        etapaRechazo: etapa,
        rechazoMotivo: motivo,
        ...(etapa === 'jefe'
          ? { aprobadoJefePorId: u.id, aprobadoJefeEn: new Date() }
          : { aprobadoRrhhPorId: u.id, aprobadoRrhhEn: new Date() }),
      },
      include: INCLUIR,
    });
    await this.auditar(u, id, `permiso.rechazar_${etapa}`, { motivo });
    await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_rechazado', permiso.tipo);
    return r;
  }

  async cancelar(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    if (permiso.solicitadoPorId !== u.id)
      throw new ForbiddenException('Solo el solicitante puede cancelar');
    if (permiso.estado === 'rechazado' || permiso.estado === 'cancelado') {
      throw new BadRequestException('El permiso ya esta cerrado');
    }
    const r = await this.prisma.client.permiso.update({
      where: { id },
      data: { estado: 'cancelado' },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'permiso.cancelar');
    return r;
  }

  /**
   * Por quien va a pasar la solicitud, para mostrarlo ANTES de enviarla: quien
   * pide no deberia tener que adivinar a que buzon cae su permiso.
   * rrhh/admin pueden consultar la de otro empleado (alta directa).
   */
  async cadenaDe(u: UsuarioSesion, empleadoId?: number) {
    const db = this.prisma.client;
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    const id = esGestor && empleadoId ? empleadoId : u.empleadoId;
    const rrhh = await db.usuario.findMany({
      where: { empresaId: u.empresaId, rol: { in: ['rrhh', 'admin'] }, activo: true },
      select: { nombreCompleto: true, email: true },
      orderBy: { id: 'asc' },
    });
    if (!id) return { empleado: null, area: null, jefes: [], rrhh };
    const empleado = await db.empleado.findFirst({
      where: { id, empresaId: u.empresaId },
      select: {
        id: true,
        nombre: true,
        areaId: true,
        area: { select: { id: true, nombre: true, color: true } },
      },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    const jefes = empleado.areaId
      ? await db.areaJefe.findMany({
          where: { areaId: empleado.areaId },
          include: { usuario: { select: { nombreCompleto: true, email: true } } },
        })
      : [];
    return {
      empleado: { id: empleado.id, nombre: empleado.nombre },
      area: empleado.area,
      jefes: jefes.map((j) => ({ ...j.usuario, esSuplente: j.esSuplente })),
      rrhh,
    };
  }

  /**
   * Detalle completo para la pagina del permiso: la solicitud, su hilo y la
   * cadena de aprobacion con nombres. La cadena va aunque el permiso todavia
   * no haya avanzado, para que el solicitante vea de antemano por quien pasa.
   */
  async detalle(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    await this.exigirVerHilo(
      u,
      permiso.empleadoId,
      permiso.empleado.areaId,
      permiso.solicitadoPorId,
    );
    const db = this.prisma.client;
    const [mensajes, area, jefes, rrhh] = await Promise.all([
      db.permisoMensaje.findMany({
        where: { permisoId: id },
        orderBy: { creado: 'asc' },
        include: { usuario: { select: { nombreCompleto: true, email: true, rol: true } } },
      }),
      permiso.empleado.areaId
        ? db.area.findUnique({
            where: { id: permiso.empleado.areaId },
            select: { id: true, nombre: true, color: true },
          })
        : null,
      permiso.empleado.areaId
        ? db.areaJefe.findMany({
            where: { areaId: permiso.empleado.areaId },
            include: { usuario: { select: { nombreCompleto: true, email: true } } },
          })
        : [],
      db.usuario.findMany({
        where: { empresaId: u.empresaId, rol: { in: ['rrhh', 'admin'] }, activo: true },
        select: { nombreCompleto: true, email: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    return {
      ...permiso,
      mensajes,
      cadena: {
        area,
        // Sin jefe de area la etapa 1 no existe: el permiso va directo a RRHH.
        jefes: jefes.map((j) => ({ ...j.usuario, esSuplente: j.esSuplente })),
        rrhh,
      },
    };
  }

  /** Mensaje del hilo (estilo correo). Solo escriben los de la cadena. */
  async agregarMensaje(u: UsuarioSesion, id: number, cuerpo: string) {
    const permiso = await this.obtener(u, id);
    await this.exigirVerHilo(
      u,
      permiso.empleadoId,
      permiso.empleado.areaId,
      permiso.solicitadoPorId,
    );
    const mensaje = await this.prisma.client.permisoMensaje.create({
      data: { permisoId: id, usuarioId: u.id, cuerpo },
      include: { usuario: { select: { nombreCompleto: true, email: true, rol: true } } },
    });
    await this.auditar(u, id, 'permiso.mensaje');
    return mensaje;
  }

  /** Contadores para badges del shell. */
  async resumen(u: UsuarioSesion): Promise<{ bandeja: number; noLeidas: number }> {
    const bandeja = (await this.bandeja(u)).length;
    const noLeidas = await this.prisma.client.notificacionOutbox.count({
      where: { usuarioId: u.id, canal: 'inapp', leida: null },
    });
    return { bandeja, noLeidas };
  }

  async notificaciones(u: UsuarioSesion) {
    return this.prisma.client.notificacionOutbox.findMany({
      where: { usuarioId: u.id, canal: 'inapp' },
      orderBy: { id: 'desc' },
      take: 20,
    });
  }

  async marcarLeidas(u: UsuarioSesion): Promise<void> {
    await this.prisma.client.notificacionOutbox.updateMany({
      where: { usuarioId: u.id, canal: 'inapp', leida: null },
      data: { leida: new Date() },
    });
  }

  // ---------- privados ----------

  private async obtener(u: UsuarioSesion, id: number) {
    const permiso = await this.prisma.client.permiso.findFirst({
      where: { id, empresaId: u.empresaId },
      include: INCLUIR,
    });
    if (!permiso) throw new NotFoundException();
    return permiso;
  }

  /**
   * El hilo es privado: solo la linea que interviene en el permiso — el
   * empleado, quien lo solicito por el, el jefe de su area y rrhh/admin.
   * Un jefe de OTRA area no lo ve, aunque tenga el rol.
   */
  private async exigirVerHilo(
    u: UsuarioSesion,
    empleadoId: number,
    areaId: number | null,
    solicitadoPorId: number,
  ): Promise<void> {
    if (u.rol === 'rrhh' || u.rol === 'admin') return;
    if (u.empleadoId === empleadoId || u.id === solicitadoPorId) return;
    if (u.rol === 'jefe_area' && areaId !== null) {
      const areas = await this.areasDeJefe(u.id);
      if (areas.includes(areaId)) return;
    }
    throw new ForbiddenException('Este permiso no es tuyo ni de tu area');
  }

  private async autorizarEtapaJefe(u: UsuarioSesion, areaId: number | null): Promise<void> {
    if (u.rol === 'admin' || u.rol === 'rrhh') return; // pueden destrabar la etapa 1
    if (u.rol !== 'jefe_area') throw new ForbiddenException();
    const areas = await this.areasDeJefe(u.id);
    if (!areaId || !areas.includes(areaId)) {
      throw new ForbiddenException('Este permiso no es de tu area');
    }
  }

  private async areasDeJefe(usuarioId: number): Promise<number[]> {
    const filas = await this.prisma.client.areaJefe.findMany({ where: { usuarioId } });
    return filas.map((f) => f.areaId);
  }

  // Los payloads llevan tipo y empleado para que el aviso diga de que se trata.

  private async notificarJefes(
    areaId: number | null,
    empresaId: number,
    permisoId: number,
    tipo: string,
    empleado: string,
  ): Promise<void> {
    if (!areaId) {
      await this.notificarRrhh(empresaId, permisoId, tipo, empleado);
      return;
    }
    const jefes = await this.prisma.client.areaJefe.findMany({ where: { areaId } });
    if (jefes.length === 0) {
      await this.notificarRrhh(empresaId, permisoId, tipo, empleado);
      return;
    }
    await this.prisma.client.notificacionOutbox.createMany({
      data: jefes.map((j) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: j.usuarioId,
        destinatario: String(j.usuarioId),
        plantilla: 'permiso_pendiente',
        payload: { permisoId, tipo, de: empleado },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async notificarRrhh(
    empresaId: number,
    permisoId: number,
    tipo: string,
    empleado: string,
  ): Promise<void> {
    const rrhh = await this.prisma.client.usuario.findMany({
      where: { empresaId, rol: { in: ['rrhh', 'admin'] }, activo: true },
      select: { id: true },
    });
    await this.prisma.client.notificacionOutbox.createMany({
      data: rrhh.map((r) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: r.id,
        destinatario: String(r.id),
        plantilla: 'permiso_pendiente_rrhh',
        payload: { permisoId, tipo, de: empleado },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async notificarSolicitante(
    usuarioId: number,
    permisoId: number,
    plantilla: string,
    tipo: string,
  ): Promise<void> {
    const usuario = await this.prisma.client.usuario.findUnique({ where: { id: usuarioId } });
    if (!usuario) return;
    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId: usuario.empresaId,
        canal: 'inapp',
        usuarioId,
        destinatario: String(usuarioId),
        plantilla,
        payload: { permisoId, tipo },
        estado: 'enviado',
        enviadoEn: new Date(),
      },
    });
  }

  private auditar(u: UsuarioSesion, permisoId: number, accion: string, detalle?: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'permiso',
        entidadId: String(permisoId),
        despues: detalle ? JSON.parse(JSON.stringify(detalle)) : undefined,
      },
    });
  }
}

function fecha(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
