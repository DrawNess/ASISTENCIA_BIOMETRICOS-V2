import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';

export interface FotoInput {
  mime: string;
  base64: string;
}

export interface AnuncioInput {
  titulo: string;
  cuerpo: string;
  areaId?: number | null;
  fijado?: boolean;
  fotos?: FotoInput[];
  /** Anuncio de evento: fecha ISO y lugar (opcionales). */
  eventoFecha?: string | null;
  eventoLugar?: string | null;
}

const MIMES_FOTO = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FOTO_BYTES = 3 * 1024 * 1024;

/**
 * Tablon de anuncios. Publican rrhh/admin (a toda la empresa o a un area) y
 * los jefes (solo a sus areas). Cada usuario ve los de toda la empresa mas
 * los de su area; el visto alimenta el contador y el badge de nuevo.
 */
@Injectable()
export class AnunciosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
  ) {}

  async crear(u: UsuarioSesion, input: AnuncioInput) {
    const areaId = await this.validarDestino(u, input.areaId ?? null);
    const fotos = decodificarFotos(input.fotos ?? []);
    const anuncio = await this.prisma.client.anuncio.create({
      data: {
        empresaId: u.empresaId,
        titulo: input.titulo,
        cuerpo: input.cuerpo,
        autorId: u.id,
        areaId,
        fijado: input.fijado ?? false,
        eventoFecha: input.eventoFecha ? new Date(input.eventoFecha) : null,
        eventoLugar: input.eventoLugar ?? null,
        fotos: {
          create: fotos.map((f, orden) => ({ mime: f.mime, datos: f.datos, orden })),
        },
      },
      include: INCLUIR,
    });
    await this.notificar(u, anuncio.id, anuncio.titulo, areaId);
    await this.auditar(u, 'anuncio.crear', anuncio.id, null, {
      titulo: anuncio.titulo,
      areaId,
      fotos: fotos.length,
    });
    return anuncio;
  }

  async editar(u: UsuarioSesion, id: number, input: Partial<AnuncioInput> & { archivado?: boolean }) {
    const anuncio = await this.prisma.client.anuncio.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    const esGestor = tiene(u, 'anuncios.empresa');
    if (anuncio.autorId !== u.id && !esGestor) {
      throw new ForbiddenException('Este anuncio no es tuyo');
    }
    const data: Record<string, unknown> = {};
    if (input.titulo !== undefined) data['titulo'] = input.titulo;
    if (input.cuerpo !== undefined) data['cuerpo'] = input.cuerpo;
    if (input.fijado !== undefined) data['fijado'] = input.fijado;
    if (input.archivado !== undefined) data['archivado'] = input.archivado;
    if (input.eventoFecha !== undefined) {
      data['eventoFecha'] = input.eventoFecha ? new Date(input.eventoFecha) : null;
    }
    if (input.eventoLugar !== undefined) data['eventoLugar'] = input.eventoLugar;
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
    const esGestor = tiene(u, 'anuncios.empresa');
    const misAreas = await this.areasDe(u);
    const anuncios = await this.prisma.client.anuncio.findMany({
      where: {
        empresaId: u.empresaId,
        archivado: false,
        ...(esGestor
          ? {}
          : { OR: [{ areaId: null }, { areaId: { in: misAreas } }, { autorId: u.id }] }),
      },
      include: {
        ...INCLUIR,
        fotos: { select: { id: true }, orderBy: { orden: 'asc' } },
        _count: { select: { vistos: true, meGusta: true, comentarios: true } },
      },
      orderBy: [{ fijado: 'desc' }, { id: 'desc' }],
      take: 50,
    });

    const ids = anuncios.map((a) => a.id);
    const [vistos, misLikes] = await Promise.all([
      this.prisma.client.anuncioVisto.findMany({
        where: { usuarioId: u.id, anuncioId: { in: ids } },
        select: { anuncioId: true },
      }),
      this.prisma.client.anuncioMeGusta.findMany({
        where: { anuncioId: { in: ids } },
        select: { anuncioId: true, usuarioId: true, emoji: true },
      }),
    ]);
    const vistosIds = new Set(vistos.map((v) => v.anuncioId));
    // Reacciones por anuncio: cuantas de cada emoji, y cual es la mia.
    const reaccionesDe = new Map<number, Map<string, number>>();
    const miReaccion = new Map<number, string>();
    for (const r of misLikes) {
      const m = reaccionesDe.get(r.anuncioId) ?? new Map<string, number>();
      m.set(r.emoji, (m.get(r.emoji) ?? 0) + 1);
      reaccionesDe.set(r.anuncioId, m);
      if (r.usuarioId === u.id) miReaccion.set(r.anuncioId, r.emoji);
    }
    const likesIds = new Set(misLikes.filter((r) => r.usuarioId === u.id).map((v) => v.anuncioId));

    return anuncios.map((a) => ({
      id: a.id,
      titulo: a.titulo,
      cuerpo: a.cuerpo,
      fijado: a.fijado,
      creado: a.creado,
      eventoFecha: a.eventoFecha,
      eventoLugar: a.eventoLugar,
      autor: a.autor,
      area: a.area,
      fotos: a.fotos.map((f) => f.id),
      vistosTotal: a._count.vistos,
      meGusta: a._count.meGusta,
      comentarios: a._count.comentarios,
      yoMeGusta: likesIds.has(a.id),
      reacciones: ordenarReacciones(reaccionesDe.get(a.id)),
      miReaccion: miReaccion.get(a.id) ?? null,
      loVi: vistosIds.has(a.id),
      mio: a.autorId === u.id || esGestor,
    }));
  }

  /** Bytes de una foto (validando que sea de la empresa del usuario). */
  async foto(u: UsuarioSesion, fotoId: number) {
    const foto = await this.prisma.client.anuncioFoto.findFirst({
      where: { id: fotoId, anuncio: { empresaId: u.empresaId } },
      select: { mime: true, datos: true },
    });
    if (!foto) throw new NotFoundException('Foto no encontrada');
    return foto;
  }

  /** Me gusta / ya no me gusta. */
  /**
   * Reaccionar con un emoji (ADR-031): una reaccion por persona. Repetir el
   * mismo emoji la quita; otro emoji la cambia. Devuelve el conteo por emoji.
   */
  async reaccionar(u: UsuarioSesion, anuncioId: number, emoji: string) {
    if (!EMOJIS.includes(emoji)) throw new BadRequestException('Emoji no permitido');
    await this.visible(u, anuncioId);
    const clave = { anuncioId_usuarioId: { anuncioId, usuarioId: u.id } };
    const existente = await this.prisma.client.anuncioMeGusta.findUnique({ where: clave });
    let mia: string | null;
    if (existente && existente.emoji === emoji) {
      await this.prisma.client.anuncioMeGusta.delete({ where: clave });
      mia = null;
    } else {
      await this.prisma.client.anuncioMeGusta.upsert({
        where: clave,
        create: { anuncioId, usuarioId: u.id, emoji },
        update: { emoji, creado: new Date() },
      });
      mia = emoji;
    }
    const filas = await this.prisma.client.anuncioMeGusta.groupBy({
      by: ['emoji'],
      where: { anuncioId },
      _count: { _all: true },
    });
    const conteo = new Map(filas.map((f) => [f.emoji, f._count._all]));
    const reacciones = ordenarReacciones(conteo);
    return {
      reacciones,
      miReaccion: mia,
      meGusta: reacciones.reduce((n, r) => n + r.total, 0),
      yoMeGusta: mia !== null,
    };
  }

  /** Compatibilidad: el "me gusta" viejo es reaccionar con 👍. */
  alternarMeGusta(u: UsuarioSesion, anuncioId: number) {
    return this.reaccionar(u, anuncioId, '👍');
  }

  listarComentarios(u: UsuarioSesion, anuncioId: number) {
    return this.prisma.client.anuncioComentario.findMany({
      where: { anuncioId, anuncio: { empresaId: u.empresaId } },
      include: { usuario: { select: { id: true, nombreCompleto: true, email: true } } },
      orderBy: { id: 'asc' },
      take: 200,
    });
  }

  async comentar(u: UsuarioSesion, anuncioId: number, cuerpo: string) {
    const anuncio = await this.visible(u, anuncioId);
    const comentario = await this.prisma.client.anuncioComentario.create({
      data: { anuncioId, usuarioId: u.id, cuerpo },
      include: { usuario: { select: { id: true, nombreCompleto: true, email: true } } },
    });
    if (anuncio.autorId !== u.id) {
      await this.prisma.client.notificacionOutbox.create({
        data: {
          empresaId: u.empresaId,
          canal: 'inapp',
          usuarioId: anuncio.autorId,
          destinatario: String(anuncio.autorId),
          plantilla: 'anuncio_comentario',
          payload: { anuncioId, titulo: anuncio.titulo, de: u.nombreCompleto || u.email },
          estado: 'enviado',
          enviadoEn: new Date(),
        },
      });
    }
    return comentario;
  }

  async borrarComentario(u: UsuarioSesion, anuncioId: number, comentarioId: number) {
    const comentario = await this.prisma.client.anuncioComentario.findFirst({
      where: { id: comentarioId, anuncioId, anuncio: { empresaId: u.empresaId } },
    });
    if (!comentario) throw new NotFoundException('Comentario no encontrado');
    const esGestor = tiene(u, 'anuncios.empresa');
    if (comentario.usuarioId !== u.id && !esGestor) {
      throw new ForbiddenException('Este comentario no es tuyo');
    }
    await this.prisma.client.anuncioComentario.delete({ where: { id: comentarioId } });
  }

  /** El anuncio existe y no esta archivado (para interactuar con el). */
  private async visible(u: UsuarioSesion, id: number) {
    const anuncio = await this.prisma.client.anuncio.findFirst({
      where: { id, empresaId: u.empresaId, archivado: false },
      select: { id: true, autorId: true, titulo: true },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    return anuncio;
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
    const esGestor = tiene(u, 'anuncios.empresa');
    if (esGestor) {
      const areas = await this.prisma.client.area.findMany({
        where: { empresaId: u.empresaId },
        select: { id: true, nombre: true },
        orderBy: { nombre: 'asc' },
      });
      return { empresa: true, areas };
    }
    if (tiene(u, 'anuncios.equipo')) {
      // Las areas donde tiene gente a cargo segun el organigrama (ADR-024).
      const ids = (await this.areas.equipoDe(u.empresaId, u.id)).areaIds;
      const areas = await this.prisma.client.area.findMany({
        where: { id: { in: ids }, empresaId: u.empresaId },
        select: { id: true, nombre: true },
        orderBy: { nombre: 'asc' },
      });
      return { empresa: false, areas };
    }
    return { empresa: false, areas: [] };
  }

  // ---------- helpers ----------

  /** areaId null = toda la empresa (solo gestion); jefe solo a sus areas. */
  private async validarDestino(u: UsuarioSesion, areaId: number | null): Promise<number | null> {
    const esGestor = tiene(u, 'anuncios.empresa');
    if (esGestor) {
      if (areaId === null) return null;
      const area = await this.prisma.client.area.findFirst({
        where: { id: areaId, empresaId: u.empresaId },
      });
      if (!area) throw new NotFoundException('Area no encontrada');
      return areaId;
    }
    if (!tiene(u, 'anuncios.equipo')) {
      throw new ForbiddenException('No podes publicar anuncios');
    }
    if (areaId === null) {
      throw new ForbiddenException('Como jefe publicas para tu area, no para toda la empresa');
    }
    const alcance = (await this.areas.equipoDe(u.empresaId, u.id)).areaIds;
    if (!alcance.includes(areaId)) throw new ForbiddenException('En esa area no tenes gente a cargo');
    return areaId;
  }

  /**
   * Mis areas para visibilidad: la de mi ficha y las de arriba (un anuncio
   * para Comercial le llega a Ventas), mas todo lo que dirijo (ADR-023).
   */
  private async areasDe(u: UsuarioSesion): Promise<number[]> {
    const [propias, equipo] = await Promise.all([
      this.areas.alcanceDe(u.empresaId, u.id),
      this.areas.equipoDe(u.empresaId, u.id),
    ]);
    return [...new Set([...propias, ...equipo.areaIds])];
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
      // Le llega a toda la gente del area (las areas son planas, ADR-024).
      const delArea = await this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId, activo: true, empleado: { areaId } },
        select: { id: true },
      });
      destinatarios = delArea.map((x) => x.id);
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

/** base64 -> Buffer validando cantidad, formato y peso. */
function decodificarFotos(fotos: FotoInput[]): Array<{ mime: string; datos: Buffer }> {
  if (fotos.length > 4) throw new BadRequestException('Hasta 4 fotos por anuncio');
  return fotos.map((f) => {
    if (!MIMES_FOTO.has(f.mime)) {
      throw new BadRequestException('Formato de foto no soportado (JPG, PNG o WebP)');
    }
    const datos = Buffer.from(f.base64, 'base64');
    if (datos.length === 0 || datos.length > MAX_FOTO_BYTES) {
      throw new BadRequestException('Cada foto puede pesar hasta 3 MB');
    }
    return { mime: f.mime, datos };
  });
}

/** Los emojis que se pueden usar para reaccionar, en el orden del selector. */
export const EMOJIS = ['👍', '❤️', '🎉', '👏', '😂', '🙌'];

/** Conteo por emoji, de mas a menos, solo los que tienen alguien. */
function ordenarReacciones(conteo: Map<string, number> | undefined): Array<{ emoji: string; total: number }> {
  return [...(conteo ?? new Map<string, number>()).entries()]
    .filter(([, total]) => total > 0)
    .map(([emoji, total]) => ({ emoji, total }))
    .sort((a, b) => b.total - a.total || EMOJIS.indexOf(a.emoji) - EMOJIS.indexOf(b.emoji));
}
