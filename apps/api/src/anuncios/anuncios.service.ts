import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface AnuncioInput {
  titulo: string;
  cuerpo: string;
  areaId?: number | null;
  fijado?: boolean;
}

/**
 * Tablon de anuncios. Publican rrhh/admin (a toda la empresa o a un area) y
 * los jefes (solo a sus areas). Cada usuario ve los de toda la empresa mas
 * los de su area; el visto alimenta el contador y el badge de nuevo.
 */
@Injectable()
export class AnunciosService {
  constructor(private readonly prisma: PrismaService) {}

  async crear(u: UsuarioSesion, input: AnuncioInput) {
    const areaId = await this.validarDestino(u, input.areaId ?? null);
    const anuncio = await this.prisma.client.anuncio.create({
      data: {
        empresaId: u.empresaId,
        titulo: input.titulo,
        cuerpo: input.cuerpo,
        autorId: u.id,
        areaId,
        fijado: input.fijado ?? false,
      },
      include: INCLUIR,
    });
    await this.notificar(u, anuncio.id, anuncio.titulo, areaId);
    await this.auditar(u, 'anuncio.crear', anuncio.id, null, {
      titulo: anuncio.titulo,
      areaId,
    });
    return anuncio;
  }

  async editar(u: UsuarioSesion, id: number, input: Partial<AnuncioInput> & { archivado?: boolean }) {
    const anuncio = await this.prisma.client.anuncio.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    if (anuncio.autorId !== u.id && !esGestor) {
      throw new ForbiddenException('Este anuncio no es tuyo');
    }
    const data: Record<string, unknown> = {};
    if (input.titulo !== undefined) data['titulo'] = input.titulo;
    if (input.cuerpo !== undefined) data['cuerpo'] = input.cuerpo;
    if (input.fijado !== undefined) data['fijado'] = input.fijado;
    if (input.archivado !== undefined) data['archivado'] = input.archivado;
    if (input.areaId !== undefined) {
      data['areaId'] = await this.validarDestino(u, input.areaId);
    }
    const actualizado = await this.prisma.client.anuncio.update({
      where: { id },
      data,
      include: INCLUIR,
    });
    await this.auditar(u, 'anuncio.editar', id, { titulo: anuncio.titulo }, {
      titulo: actualizado.titulo,
      fijado: actualizado.fijado,
      archivado: actualizado.archivado,
    });
    return actualizado;
  }

  /** Los anuncios que me tocan: toda la empresa + mi area (fijados primero). */
  async listar(u: UsuarioSesion) {
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    const misAreas = await this.areasDe(u);
    const anuncios = await this.prisma.client.anuncio.findMany({
      where: {
        empresaId: u.empresaId,
        archivado: false,
        ...(esGestor
          ? {}
          : { OR: [{ areaId: null }, { areaId: { in: misAreas } }, { autorId: u.id }] }),
      },
      include: { ...INCLUIR, _count: { select: { vistos: true } } },
      orderBy: [{ fijado: 'desc' }, { id: 'desc' }],
      take: 50,
    });

    const vistos = await this.prisma.client.anuncioVisto.findMany({
      where: { usuarioId: u.id, anuncioId: { in: anuncios.map((a) => a.id) } },
      select: { anuncioId: true },
    });
    const vistosIds = new Set(vistos.map((v) => v.anuncioId));

    return anuncios.map((a) => ({
      id: a.id,
      titulo: a.titulo,
      cuerpo: a.cuerpo,
      fijado: a.fijado,
      creado: a.creado,
      autor: a.autor,
      area: a.area,
      vistosTotal: a._count.vistos,
      loVi: vistosIds.has(a.id),
      mio: a.autorId === u.id || esGestor,
    }));
  }

  /** Marcar como vistos (al entrar al tablon). Ignora repetidos. */
  async marcarVistos(u: UsuarioSesion, ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const validos = await this.prisma.client.anuncio.findMany({
      where: { id: { in: ids }, empresaId: u.empresaId },
      select: { id: true },
    });
    if (validos.length === 0) return;
    await this.prisma.client.anuncioVisto.createMany({
      data: validos.map((a) => ({ anuncioId: a.id, usuarioId: u.id })),
      skipDuplicates: true,
    });
  }

  /** A donde puedo publicar: toda la empresa (gestion) o mis areas (jefe). */
  async destinos(u: UsuarioSesion) {
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    if (esGestor) {
      const areas = await this.prisma.client.area.findMany({
        where: { empresaId: u.empresaId },
        select: { id: true, nombre: true },
        orderBy: { nombre: 'asc' },
      });
      return { empresa: true, areas };
    }
    if (u.rol === 'jefe_area') {
      const filas = await this.prisma.client.areaJefe.findMany({
        where: { usuarioId: u.id },
        include: { area: { select: { id: true, nombre: true } } },
      });
      return { empresa: false, areas: filas.map((f) => f.area) };
    }
    return { empresa: false, areas: [] };
  }

  // ---------- helpers ----------

  /** areaId null = toda la empresa (solo gestion); jefe solo a sus areas. */
  private async validarDestino(u: UsuarioSesion, areaId: number | null): Promise<number | null> {
    const esGestor = u.rol === 'rrhh' || u.rol === 'admin';
    if (esGestor) {
      if (areaId === null) return null;
      const area = await this.prisma.client.area.findFirst({
        where: { id: areaId, empresaId: u.empresaId },
      });
      if (!area) throw new NotFoundException('Area no encontrada');
      return areaId;
    }
    if (u.rol !== 'jefe_area') {
      throw new ForbiddenException('Solo jefes, RRHH o admin publican anuncios');
    }
    if (areaId === null) {
      throw new ForbiddenException('Como jefe publicas para tu area, no para toda la empresa');
    }
    const jefe = await this.prisma.client.areaJefe.findFirst({
      where: { usuarioId: u.id, areaId },
    });
    if (!jefe) throw new ForbiddenException('Esa area no es tuya');
    return areaId;
  }

  /** Mis areas para visibilidad: la de mi ficha + las que dirijo. */
  private async areasDe(u: UsuarioSesion): Promise<number[]> {
    const [yo, jefaturas] = await Promise.all([
      this.prisma.client.usuario.findUnique({
        where: { id: u.id },
        select: { empleado: { select: { areaId: true } } },
      }),
      this.prisma.client.areaJefe.findMany({ where: { usuarioId: u.id } }),
    ]);
    const areas = jefaturas.map((j) => j.areaId);
    if (yo?.empleado?.areaId) areas.push(yo.empleado.areaId);
    return [...new Set(areas)];
  }

  /** Avisar a los destinatarios (menos al autor). */
  private async notificar(
    u: UsuarioSesion,
    anuncioId: number,
    titulo: string,
    areaId: number | null,
  ): Promise<void> {
    let destinatarios: number[];
    if (areaId === null) {
      const usuarios = await this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId, activo: true },
        select: { id: true },
      });
      destinatarios = usuarios.map((x) => x.id);
    } else {
      const [delArea, jefes] = await Promise.all([
        this.prisma.client.usuario.findMany({
          where: { empresaId: u.empresaId, activo: true, empleado: { areaId } },
          select: { id: true },
        }),
        this.prisma.client.areaJefe.findMany({ where: { areaId }, select: { usuarioId: true } }),
      ]);
      destinatarios = [...new Set([...delArea.map((x) => x.id), ...jefes.map((x) => x.usuarioId)])];
    }
    const aAvisar = destinatarios.filter((id) => id !== u.id);
    if (aAvisar.length === 0) return;
    await this.prisma.client.notificacionOutbox.createMany({
      data: aAvisar.map((usuarioId) => ({
        empresaId: u.empresaId,
        canal: 'inapp' as const,
        usuarioId,
        destinatario: String(usuarioId),
        plantilla: 'anuncio_nuevo',
        payload: { anuncioId, titulo, de: u.nombreCompleto || u.email },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'anuncio',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}

const INCLUIR = {
  autor: { select: { id: true, nombreCompleto: true, email: true } },
  area: { select: { id: true, nombre: true, color: true } },
} as const;
