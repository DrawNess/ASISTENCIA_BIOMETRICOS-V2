import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import type { Prisma } from '@asistencia/db';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene, MAX_TEXTO_FONDO } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';
import { EventosService } from '../agenda/eventos.service';
import { RecordatoriosService } from '../agenda/recordatorios.service';
import { conFoto, USUARIO_CON_FOTO } from '../fichas/foto-perfil';

export interface Encuadre {
  x: number;
  y: number;
  zoom: number;
}

export interface FotoInput {
  mime: string;
  base64: string;
  /** Version chica (JPEG ~1080 px) que arma el navegador; opcional. */
  miniatura?: string;
  /** Como se ve en las tarjetas (formato unico 16:9); por defecto, centrada. */
  encuadre?: Encuadre;
}

export interface AnuncioInput {
  titulo: string;
  cuerpo: string;
  areaId?: number | null;
  fijado?: boolean;
  /** Fotos nuevas (al crear o al editar, sumando las que quedan hasta 4). */
  fotos?: FotoInput[];
  /** Al editar: ids de fotos existentes que se sacan. */
  fotosQuitar?: number[];
  /** Al editar: nuevo encuadre de fotos que ya estaban. */
  encuadres?: Array<Encuadre & { id: number }>;
  /** Anuncio de evento: fecha ISO y lugar (opcionales). */
  eventoFecha?: string | null;
  eventoLugar?: string | null;
  /** El evento puede ir entre dos fechas: el ultimo dia (ISO, opcional). */
  eventoHasta?: string | null;
  /** Lectura obligatoria (ADR-075): cada persona confirma que lo leyo. */
  lecturaObligatoria?: boolean;
  /** "Texto con fondo" (ADR-078): fondo de la marca o #rrggbb, y color del texto; null lo quita. */
  fondo?: string | null;
  colorTexto?: string | null;
  /** Encuesta (ADR-075): 2 a 5 opciones y hasta cuando se vota (ISO, opcional). Solo al crear. */
  encuesta?: { opciones: string[]; cierra?: string | null } | null;
}

export const FILTROS_ANUNCIOS = ['todos', 'noLeidos', 'fijados', 'eventos', 'proximos', 'mios', 'archivados', 'guardados'] as const;
export type FiltroAnuncios = (typeof FILTROS_ANUNCIOS)[number];

export interface ListarAnunciosOpciones {
  filtro?: FiltroAnuncios;
  /** Texto a buscar en titulo o contenido. */
  q?: string;
  /** Paginado: cuantos saltar y cuantos traer. */
  desde?: number;
  limite?: number;
  /** Solo los de un area (0 = los de toda la empresa). */
  area?: number;
}

const MIMES_FOTO = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FOTO_BYTES = 3 * 1024 * 1024;
const MAX_FOTOS = 4;
const MAX_MINIATURA_BYTES = 1024 * 1024;
/** Entre un recordatorio de lectura y el siguiente del mismo anuncio. */
const ESPERA_RECORDATORIO_MS = 60 * 60 * 1000;
const ZONA_POR_DEFECTO = 'America/La_Paz';

/**
 * Tablon de anuncios. Publican quienes tienen anuncios.empresa (a toda la
 * empresa o a un area) y los jefes con anuncios.equipo (a las areas donde
 * tienen gente). Cada usuario ve los de toda la empresa, los de sus areas y
 * los propios. "Visto" cuenta cuando la tarjeta estuvo de verdad en pantalla
 * (lo marca la web), y con eso quien publica sabe quien lo leyo y quien falta.
 */
@Injectable()
export class AnunciosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
    private readonly eventos: EventosService,
    private readonly recordatorios: RecordatoriosService,
  ) {}

  async crear(u: UsuarioSesion, input: AnuncioInput) {
    const areaId = await this.validarDestino(u, input.areaId ?? null);
    const fotos = decodificarFotos(input.fotos ?? []);
    if (fotos.length > MAX_FOTOS) throw new BadRequestException('Hasta 4 fotos por anuncio');
    validarFondo(input.fondo ?? null, input.cuerpo, fotos.length);
    const anuncio = await this.prisma.client.anuncio.create({
      data: {
        empresaId: u.empresaId,
        titulo: input.titulo,
        cuerpo: input.cuerpo,
        autorId: u.id,
        areaId,
        fijado: input.fijado ?? false,
        fondo: input.fondo ?? null,
        colorTexto: input.fondo ? (input.colorTexto ?? null) : null,
        ...fechasDeEvento(input.eventoFecha ?? null, input.eventoHasta ?? null),
        eventoLugar: input.eventoLugar ?? null,
        lecturaObligatoria: input.lecturaObligatoria ?? false,
        encuestaCierra: input.encuesta?.cierra ? new Date(input.encuesta.cierra) : null,
        fotos: {
          create: fotos.map((f, orden) => ({ mime: f.mime, datos: f.datos, miniatura: f.miniatura, orden, ...columnasEncuadre(f.encuadre) })),
        },
        ...(input.encuesta
          ? { opciones: { create: input.encuesta.opciones.map((texto, orden) => ({ texto: texto.trim(), orden })) } }
          : {}),
      },
      include: INCLUIR,
    });
    await this.notificar(u, anuncio.id, anuncio.titulo, areaId);
    await this.auditar(u, 'anuncio.crear', anuncio.id, null, {
      titulo: anuncio.titulo,
      areaId,
      fotos: fotos.length,
      ...(input.encuesta ? { encuesta: input.encuesta.opciones.length } : {}),
      ...(input.lecturaObligatoria ? { lecturaObligatoria: true } : {}),
    });
    return anuncio;
  }

  // ---------- encuesta, lectura obligatoria y guardados (ADR-075) ----------

  /** Votar en la encuesta: un voto por persona; se puede cambiar hasta el cierre. */
  async votar(u: UsuarioSesion, anuncioId: number, opcionId: number) {
    const a = await this.visibleParaMi(u, anuncioId, false);
    const opcion = await this.prisma.client.anuncioOpcion.findFirst({ where: { id: opcionId, anuncioId } });
    if (!opcion) throw new BadRequestException('Esa opción no es de esta encuesta');
    if (a.encuestaCierra && a.encuestaCierra < new Date()) throw new BadRequestException('La encuesta ya cerró');
    await this.prisma.client.anuncioVoto.upsert({
      where: { anuncioId_usuarioId: { anuncioId, usuarioId: u.id } },
      create: { anuncioId, usuarioId: u.id, opcionId },
      update: { opcionId, cuando: new Date() },
    });
    return this.encuestaDe(anuncioId, u.id);
  }

  /** "Confirmar lectura" de un anuncio de lectura obligatoria. */
  async confirmarLectura(u: UsuarioSesion, anuncioId: number) {
    const a = await this.visibleParaMi(u, anuncioId, false);
    if (!a.lecturaObligatoria) throw new BadRequestException('Este anuncio no pide confirmar la lectura');
    await this.prisma.client.anuncioLectura.upsert({
      where: { anuncioId_usuarioId: { anuncioId, usuarioId: u.id } },
      create: { anuncioId, usuarioId: u.id },
      update: {},
    });
    await this.marcarVistos(u, [anuncioId]);
    const [leidos, total] = await Promise.all([
      this.prisma.client.anuncioLectura.count({ where: { anuncioId } }),
      this.audienciaDe(u.empresaId, a.autorId, a.areaId),
    ]);
    return { yoLei: true, leidos, total };
  }

  /** Guardar para despues; de nuevo lo quita. */
  async alternarGuardado(u: UsuarioSesion, anuncioId: number) {
    await this.visibleParaMi(u, anuncioId, true);
    const clave = { anuncioId_usuarioId: { anuncioId, usuarioId: u.id } };
    const ya = await this.prisma.client.anuncioGuardado.findUnique({ where: clave });
    if (ya) {
      await this.prisma.client.anuncioGuardado.delete({ where: clave });
      return { guardado: false };
    }
    await this.prisma.client.anuncioGuardado.create({ data: { anuncioId, usuarioId: u.id } });
    return { guardado: true };
  }

  private async encuestaDe(anuncioId: number, usuarioId: number) {
    const [a, opciones, votos, mio] = await Promise.all([
      this.prisma.client.anuncio.findUnique({ where: { id: anuncioId }, select: { encuestaCierra: true } }),
      this.prisma.client.anuncioOpcion.findMany({ where: { anuncioId }, orderBy: { orden: 'asc' } }),
      this.prisma.client.anuncioVoto.groupBy({ by: ['opcionId'], where: { anuncioId }, _count: { _all: true } }),
      this.prisma.client.anuncioVoto.findUnique({ where: { anuncioId_usuarioId: { anuncioId, usuarioId } } }),
    ]);
    return armarEncuesta(opciones, votos.map((v) => ({ opcionId: v.opcionId, n: v._count._all })), mio?.opcionId ?? null, a?.encuestaCierra ?? null);
  }

  /** A cuantos les toca un anuncio (sin el autor): toda la empresa o su area. */
  private async audienciaDe(empresaId: number, autorId: number, areaId: number | null): Promise<number> {
    return this.prisma.client.usuario.count({
      where: { empresaId, activo: true, id: { not: autorId }, ...(areaId === null ? {} : { empleado: { areaId } }) },
    });
  }

  async editar(u: UsuarioSesion, id: number, input: Partial<AnuncioInput> & { archivado?: boolean }) {
    const anuncio = await this.prisma.client.anuncio.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { fotos: { select: { id: true, orden: true } } },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    if (!this.puedoGestionar(u, anuncio)) throw new ForbiddenException('Este anuncio no es tuyo');

    const data: Prisma.AnuncioUpdateInput = {};
    if (input.titulo !== undefined) data.titulo = input.titulo;
    if (input.cuerpo !== undefined) data.cuerpo = input.cuerpo;
    if (input.fijado !== undefined) data.fijado = input.fijado;
    if (input.archivado !== undefined) data.archivado = input.archivado;
    if (input.eventoFecha !== undefined || input.eventoHasta !== undefined) {
      // Las dos fechas se validan juntas: la que no viene se conserva.
      const fecha = input.eventoFecha !== undefined ? input.eventoFecha : anuncio.eventoFecha?.toISOString();
      const hasta = input.eventoHasta !== undefined ? input.eventoHasta : anuncio.eventoHasta?.toISOString();
      Object.assign(data, fechasDeEvento(fecha ?? null, hasta ?? null));
    }
    if (input.eventoLugar !== undefined) data.eventoLugar = input.eventoLugar;
    if (input.lecturaObligatoria !== undefined) data.lecturaObligatoria = input.lecturaObligatoria;
    if (input.fondo !== undefined) {
      // Con fondo no van fotos ni video, y el mensaje es corto (ADR-078).
      const quedanFotos = anuncio.fotos.filter((f) => !(input.fotosQuitar ?? []).includes(f.id)).length + (input.fotos?.length ?? 0);
      validarFondo(input.fondo, input.cuerpo ?? anuncio.cuerpo, quedanFotos);
      data.fondo = input.fondo;
      data.colorTexto = input.fondo ? (input.colorTexto ?? null) : null;
    } else if (input.colorTexto !== undefined && anuncio.fondo) {
      data.colorTexto = input.colorTexto;
    }
    if (input.encuesta !== undefined) {
      // La encuesta se puede cambiar mientras nadie haya votado; el cierre, siempre.
      const votos = await this.prisma.client.anuncioVoto.count({ where: { anuncioId: id } });
      if (input.encuesta === null) {
        if (votos > 0) throw new BadRequestException('La encuesta ya tiene votos: no se puede quitar');
        data.opciones = { deleteMany: {} };
        data.encuestaCierra = null;
      } else {
        if (votos === 0) data.opciones = { deleteMany: {}, create: input.encuesta.opciones.map((texto, orden) => ({ texto: texto.trim(), orden })) };
        data.encuestaCierra = input.encuesta.cierra ? new Date(input.encuesta.cierra) : null;
      }
    }
    if (input.areaId !== undefined) {
      const areaId = await this.validarDestino(u, input.areaId);
      data.area = areaId === null ? { disconnect: true } : { connect: { id: areaId } };
    }

    // Fotos: se sacan las marcadas y se suman las nuevas, siempre hasta 4.
    const quitar = new Set((input.fotosQuitar ?? []).filter((f) => anuncio.fotos.some((x) => x.id === f)));
    const nuevas = decodificarFotos(input.fotos ?? []);
    if (quitar.size > 0 || nuevas.length > 0) {
      const quedan = anuncio.fotos.filter((f) => !quitar.has(f.id));
      if (quedan.length + nuevas.length > MAX_FOTOS) {
        throw new BadRequestException('Hasta 4 fotos por anuncio');
      }
      const ultimo = Math.max(-1, ...anuncio.fotos.map((f) => f.orden));
      data.fotos = {
        ...(quitar.size > 0 ? { deleteMany: { id: { in: [...quitar] } } } : {}),
        ...(nuevas.length > 0
          ? { create: nuevas.map((f, i) => ({ mime: f.mime, datos: f.datos, miniatura: f.miniatura, orden: ultimo + 1 + i, ...columnasEncuadre(f.encuadre) })) }
          : {}),
      };
    }

    // Reencuadre de fotos que se quedan (solo las de este anuncio)
    const reencuadres = (input.encuadres ?? []).filter((e) => anuncio.fotos.some((f) => f.id === e.id) && !quitar.has(e.id));

    const actualizado = await this.prisma.client.$transaction(async (tx) => {
      for (const e of reencuadres) {
        await tx.anuncioFoto.update({ where: { id: e.id }, data: columnasEncuadre(e) });
      }
      return tx.anuncio.update({ where: { id }, data, include: INCLUIR });
    });
    await this.sincronizarAgendas(u, anuncio, actualizado);
    await this.auditar(u, 'anuncio.editar', id, { titulo: anuncio.titulo, fijado: anuncio.fijado, archivado: anuncio.archivado }, {
      titulo: actualizado.titulo,
      fijado: actualizado.fijado,
      archivado: actualizado.archivado,
      ...(quitar.size > 0 || nuevas.length > 0 ? { fotosQuitadas: quitar.size, fotosNuevas: nuevas.length } : {}),
    });
    return actualizado;
  }

  /**
   * Lo borra para todos, con sus fotos, reacciones, comentarios, votos y lecturas (archivar solo lo
   * esconde). Tambien se van los avisos de la campana que lo nombran, que abririan un anuncio que ya
   * no existe, y las agendas que sumaron su evento se cancelan como si le quitaran la fecha.
   */
  async borrar(u: UsuarioSesion, id: number): Promise<void> {
    const anuncio = await this.prisma.client.anuncio.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { _count: { select: { fotos: true, vistos: true, meGusta: true, comentarios: true, votos: true, lecturas: true } } },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    if (!this.puedoGestionar(u, anuncio)) throw new ForbiddenException('Este anuncio no es tuyo');

    await this.sincronizarAgendas(u, anuncio, { ...anuncio, eventoFecha: null, eventoHasta: null });
    const avisos = await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.notificacionOutbox.deleteMany({
        where: {
          empresaId: u.empresaId,
          plantilla: { in: ['anuncio_nuevo', 'anuncio_comentario', 'anuncio_recordatorio'] },
          payload: { path: ['anuncioId'], equals: id },
        },
      });
      await tx.anuncio.delete({ where: { id } });
      return count;
    });
    const { _count: cuenta, ...a } = anuncio;
    await this.auditar(
      u,
      'anuncio.borrar',
      id,
      { titulo: a.titulo, cuerpo: a.cuerpo, autorId: a.autorId, areaId: a.areaId, creado: a.creado, eventoFecha: a.eventoFecha, archivado: a.archivado, ...cuenta },
      { avisosBorrados: avisos },
    );
  }

  /**
   * Los anuncios que me tocan, con filtro, busqueda y paginado. Sin opciones
   * devuelve los ultimos 50 (fijados primero), como siempre.
   */
  async listar(u: UsuarioSesion, opciones: ListarAnunciosOpciones = {}) {
    const filtro = opciones.filtro ?? 'todos';
    const base = await this.whereListado(u, filtro, opciones.q);
    const where: Prisma.AnuncioWhereInput =
      opciones.area === undefined ? base : { AND: [base, { areaId: opciones.area === 0 ? null : opciones.area }] };
    const orderBy: Prisma.AnuncioOrderByWithRelationInput[] =
      filtro === 'proximos'
        ? [{ eventoFecha: 'asc' }]
        : filtro === 'archivados'
          ? [{ actualizado: 'desc' }]
          : [{ fijado: 'desc' }, { id: 'desc' }];
    const anuncios = await this.prisma.client.anuncio.findMany({
      where,
      include: INCLUIR_LISTA,
      orderBy,
      skip: opciones.desde ?? 0,
      take: Math.min(opciones.limite ?? 50, 60),
    });
    return this.aDtos(u, anuncios);
  }

  /**
   * Cuantos hay en cada filtro y en cada area (los filtros de la pagina). Las
   * areas son las de los anuncios que me tocan; "Toda la empresa" va primero.
   */
  async resumen(u: UsuarioSesion) {
    // Las areas de la persona se buscan una vez, no una por conteo
    const alcance = await this.alcance(u);
    const contar = async (filtro: FiltroAnuncios) =>
      this.prisma.client.anuncio.count({ where: await this.whereListado(u, filtro, undefined, alcance) });
    const [todos, noLeidos, fijados, eventos, mios, archivados, guardados, grupos] = await Promise.all([
      contar('todos'),
      contar('noLeidos'),
      contar('fijados'),
      contar('eventos'),
      contar('mios'),
      contar('archivados'),
      contar('guardados'),
      this.whereListado(u, 'todos', undefined, alcance).then((where) =>
        this.prisma.client.anuncio.groupBy({ by: ['areaId'], where, _count: { _all: true } }),
      ),
    ]);
    const ids = grupos.map((g) => g.areaId).filter((x): x is number => x !== null);
    const areas = ids.length
      ? await this.prisma.client.area.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true, color: true } })
      : [];
    const porArea = grupos
      .map((g) => {
        const a = areas.find((x) => x.id === g.areaId);
        return { id: g.areaId ?? 0, nombre: a?.nombre ?? 'Toda la empresa', color: a?.color ?? null, total: g._count._all };
      })
      .sort((a, b) => (a.id === 0 ? -1 : b.id === 0 ? 1 : a.nombre.localeCompare(b.nombre)));
    return { todos, noLeidos, fijados, eventos, mios, archivados, guardados, porArea };
  }

  /** Un anuncio con todo: para el detalle y los enlaces directos (?id=). */
  async detalle(u: UsuarioSesion, id: number) {
    await this.visibleParaMi(u, id, true);
    const anuncio = await this.prisma.client.anuncio.findUniqueOrThrow({ where: { id }, include: INCLUIR_LISTA });
    const [dto] = await this.aDtos(u, [anuncio]);
    const reacciones = await this.prisma.client.anuncioMeGusta.findMany({
      where: { anuncioId: id },
      select: { emoji: true, usuario: { select: { nombreCompleto: true, email: true } } },
      orderBy: { creado: 'asc' },
    });
    const nombresPorEmoji = new Map<string, string[]>();
    for (const r of reacciones) {
      const lista = nombresPorEmoji.get(r.emoji) ?? [];
      lista.push(r.usuario.nombreCompleto || r.usuario.email);
      nombresPorEmoji.set(r.emoji, lista);
    }
    return {
      ...dto!,
      quienReacciono: [...nombresPorEmoji.entries()].map(([emoji, nombres]) => ({ emoji, nombres })),
    };
  }

  /**
   * Quien lo leyo y quien falta (solo quien lo publico o gestiona el tablon).
   * La audiencia es la gente activa a la que le llega: toda la empresa o el
   * area, sin contar al autor. Tambien se listan otros que lo vieron.
   */
  async lectores(u: UsuarioSesion, id: number) {
    const anuncio = await this.visibleParaMi(u, id, true);
    if (!this.puedoGestionar(u, anuncio)) {
      throw new ForbiddenException('Solo quien lo publico ve quien lo leyo');
    }
    const [usuarios, vistos] = await Promise.all([
      this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId, activo: true },
        select: {
          id: true,
          nombreCompleto: true,
          email: true,
          empleado: {
            select: { areaId: true, area: { select: { nombre: true } }, ficha: { select: { cargo: true, fotoUrl: true } } },
          },
        },
        orderBy: { nombreCompleto: 'asc' },
      }),
      this.prisma.client.anuncioVisto.findMany({
        where: { anuncioId: id },
        select: { usuarioId: true, visto: true },
      }),
    ]);
    const cuando = new Map(vistos.map((v) => [v.usuarioId, v.visto]));
    const persona = (x: (typeof usuarios)[number]) => ({
      id: x.id,
      nombre: x.nombreCompleto || x.email,
      cargo: x.empleado?.ficha?.cargo ?? null,
      area: x.empleado?.area?.nombre ?? null,
      fotoUrl: x.empleado?.ficha?.fotoUrl ?? null,
      visto: cuando.get(x.id) ?? null,
    });
    const enAudiencia = (x: (typeof usuarios)[number]) =>
      x.id !== anuncio.autorId && (anuncio.areaId === null || x.empleado?.areaId === anuncio.areaId);
    const audiencia = usuarios.filter(enAudiencia);
    const vieron = audiencia.filter((x) => cuando.has(x.id)).map(persona);
    const faltan = audiencia.filter((x) => !cuando.has(x.id)).map(persona);
    const otros = usuarios.filter((x) => !enAudiencia(x) && x.id !== anuncio.autorId && cuando.has(x.id)).map(persona);
    vieron.sort((a, b) => (b.visto?.getTime() ?? 0) - (a.visto?.getTime() ?? 0));
    const ultimo = await this.ultimoRecordatorio(u, id);
    return {
      audiencia: audiencia.length,
      vieron,
      faltan,
      otros,
      ultimoRecordatorio: ultimo,
      puedoRecordar: faltan.length > 0 && (!ultimo || Date.now() - ultimo.getTime() >= ESPERA_RECORDATORIO_MS),
    };
  }

  /** Avisar de nuevo a los que todavia no lo vieron (una vez por hora). */
  async recordarLectura(u: UsuarioSesion, id: number) {
    const info = await this.lectores(u, id);
    if (info.faltan.length === 0) return { avisados: 0 };
    if (!info.puedoRecordar) {
      throw new BadRequestException('Ya se recordo hace menos de una hora');
    }
    const anuncio = await this.prisma.client.anuncio.findUniqueOrThrow({ where: { id }, select: { titulo: true } });
    await this.prisma.client.notificacionOutbox.createMany({
      data: info.faltan.map((p) => ({
        empresaId: u.empresaId,
        canal: 'inapp' as const,
        usuarioId: p.id,
        destinatario: String(p.id),
        plantilla: 'anuncio_recordatorio',
        payload: { anuncioId: id, titulo: anuncio.titulo, de: u.nombreCompleto || u.email },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
    await this.auditar(u, 'anuncio.recordar', id, null, { avisados: info.faltan.length });
    return { avisados: info.faltan.length };
  }

  /**
   * "Agregar a mi agenda": un evento propio en la agenda con la fecha y el
   * lugar del anuncio. Queda vinculado: si el anuncio cambia de fecha, el
   * evento lo sigue. Si ya estaba, devuelve el mismo.
   */
  async agregarAMiAgenda(u: UsuarioSesion, id: number) {
    const anuncio = await this.visibleParaMi(u, id, false);
    if (!anuncio.eventoFecha) throw new BadRequestException('Este anuncio no tiene fecha de evento');
    const ya = await this.prisma.client.evento.findFirst({
      where: { anuncioId: id, creadoPorId: u.id, cancelado: false },
      select: { id: true },
    });
    if (ya) return { eventoId: ya.id, yaEstaba: true };
    const tz = await this.zona(u.empresaId);
    const evento = await this.eventos.crear(u, {
      titulo: anuncio.titulo,
      descripcion: resumenDe(anuncio.cuerpo),
      lugar: anuncio.eventoLugar,
      ...rangoDeEvento(anuncio.eventoFecha, anuncio.eventoHasta, tz),
      participantes: [],
      anuncioId: id,
    });
    return { eventoId: evento.id, yaEstaba: false };
  }

  /** Bytes de una foto (solo si el anuncio me toca). */
  /** La foto; con chica, su version liviana para el muro (si la tiene: las viejas no). */
  async foto(u: UsuarioSesion, fotoId: number, chica = false) {
    const alcance = await this.alcance(u);
    const where = { id: fotoId, anuncio: { empresaId: u.empresaId, ...alcance } };
    if (chica) {
      const f = await this.prisma.client.anuncioFoto.findFirst({ where, select: { miniatura: true } });
      if (!f) throw new NotFoundException('Foto no encontrada');
      if (f.miniatura) return { mime: 'image/jpeg', datos: f.miniatura };
    }
    const foto = await this.prisma.client.anuncioFoto.findFirst({ where, select: { mime: true, datos: true } });
    if (!foto) throw new NotFoundException('Foto no encontrada');
    return foto;
  }

  /**
   * Reaccionar con un emoji (ADR-031): una reaccion por persona. Repetir el
   * mismo emoji la quita; otro emoji la cambia. Devuelve el conteo por emoji.
   */
  async reaccionar(u: UsuarioSesion, anuncioId: number, emoji: string) {
    if (!EMOJIS.includes(emoji)) throw new BadRequestException('Emoji no permitido');
    await this.visibleParaMi(u, anuncioId, false);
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

  async listarComentarios(u: UsuarioSesion, anuncioId: number) {
    await this.visibleParaMi(u, anuncioId, true);
    const lista = await this.prisma.client.anuncioComentario.findMany({
      where: { anuncioId },
      include: { usuario: { select: USUARIO_CON_FOTO } },
      orderBy: { id: 'asc' },
      take: 200,
    });
    return lista.map((c) => ({ ...c, usuario: conFoto(c.usuario) }));
  }

  async comentar(u: UsuarioSesion, anuncioId: number, cuerpo: string) {
    const anuncio = await this.visibleParaMi(u, anuncioId, false);
    if (anuncio.paraUsuarioId !== null) throw new BadRequestException('Este anuncio es solo para ti: no lleva comentarios');
    const comentario = await this.prisma.client.anuncioComentario.create({
      data: { anuncioId, usuarioId: u.id, cuerpo },
      include: { usuario: { select: USUARIO_CON_FOTO } },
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
    return { ...comentario, usuario: conFoto(comentario.usuario) };
  }

  async borrarComentario(u: UsuarioSesion, anuncioId: number, comentarioId: number) {
    const comentario = await this.prisma.client.anuncioComentario.findFirst({
      where: { id: comentarioId, anuncioId, anuncio: { empresaId: u.empresaId } },
      include: { anuncio: { select: { autorId: true, paraUsuarioId: true } } },
    });
    if (!comentario) throw new NotFoundException('Comentario no encontrado');
    // Borra quien lo escribio, quien publico el anuncio (modera lo suyo) o quien gestiona el tablon.
    if (comentario.usuarioId !== u.id && !this.puedoGestionar(u, comentario.anuncio)) {
      throw new ForbiddenException('Este comentario no es tuyo');
    }
    await this.prisma.client.anuncioComentario.delete({ where: { id: comentarioId } });
  }

  /** Marcar como vistos (la web lo hace cuando la tarjeta estuvo en pantalla). Ignora repetidos. */
  async marcarVistos(u: UsuarioSesion, ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const alcance = await this.alcance(u);
    const validos = await this.prisma.client.anuncio.findMany({
      where: { id: { in: ids }, empresaId: u.empresaId, ...alcance },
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

  /**
   * Filtro de visibilidad: toda la empresa, mis areas y lo mio (gestion ve todo). El anuncio
   * para una sola persona (amigo invisible) lo ve solo ella: tampoco quien gestiona el tablon
   * ni quien lo mando (RR.HH. ve las parejas en su pantalla).
   */
  private async alcance(u: UsuarioSesion): Promise<Prisma.AnuncioWhereInput> {
    const paraMi: Prisma.AnuncioWhereInput = { paraUsuarioId: u.id };
    if (tiene(u, 'anuncios.empresa')) return { OR: [{ paraUsuarioId: null }, paraMi] };
    const misAreas = await this.areasDe(u);
    return {
      OR: [{ paraUsuarioId: null, OR: [{ areaId: null }, { areaId: { in: misAreas } }, { autorId: u.id }] }, paraMi],
    };
  }

  /** El de una sola persona no se edita ni se borra desde el muro: se maneja en Amigo invisible. */
  private puedoGestionar(u: UsuarioSesion, a: { autorId: number; paraUsuarioId?: number | null }): boolean {
    if (a.paraUsuarioId != null) return false;
    return a.autorId === u.id || tiene(u, 'anuncios.empresa');
  }

  /**
   * El anuncio existe y me toca. Archivado solo lo ve quien lo gestiona, y
   * solo para leer (no para reaccionar ni comentar).
   */
  private async visibleParaMi(u: UsuarioSesion, id: number, archivadoOk: boolean) {
    const alcance = await this.alcance(u);
    const anuncio = await this.prisma.client.anuncio.findFirst({
      where: { id, empresaId: u.empresaId, ...alcance },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    if (anuncio.archivado && !(archivadoOk && this.puedoGestionar(u, anuncio))) {
      throw new NotFoundException('Este anuncio ya no esta en el tablon');
    }
    return anuncio;
  }

  private async whereListado(
    u: UsuarioSesion,
    filtro: FiltroAnuncios,
    q?: string,
    alcance?: Prisma.AnuncioWhereInput,
  ): Promise<Prisma.AnuncioWhereInput> {
    const y: Prisma.AnuncioWhereInput[] = [{ empresaId: u.empresaId }, alcance ?? (await this.alcance(u))];
    if (filtro === 'archivados') {
      y.push({ archivado: true });
      if (!tiene(u, 'anuncios.empresa')) y.push({ autorId: u.id });
    } else {
      y.push({ archivado: false });
    }
    // Lo que publique yo ya esta leido.
    if (filtro === 'noLeidos') y.push({ vistos: { none: { usuarioId: u.id } } }, { autorId: { not: u.id } });
    if (filtro === 'fijados') y.push({ fijado: true });
    if (filtro === 'eventos') y.push({ OR: [{ eventoFecha: { not: null } }, { eventoLugar: { not: null } }] });
    if (filtro === 'proximos') {
      // Tambien el que ya empezo y todavia no termina (evento entre dos fechas)
      const hoy = inicioDeHoy(await this.zona(u.empresaId));
      y.push({ OR: [{ eventoFecha: { gte: hoy } }, { eventoHasta: { gte: hoy } }] });
    }
    if (filtro === 'mios') y.push({ autorId: u.id });
    if (filtro === 'guardados') y.push({ guardados: { some: { usuarioId: u.id } } });
    const texto = q?.trim();
    if (texto) {
      y.push({
        OR: [
          { titulo: { contains: texto, mode: 'insensitive' } },
          { cuerpo: { contains: texto, mode: 'insensitive' } },
        ],
      });
    }
    return { AND: y };
  }

  /** De filas de la base a lo que ve la web: conteos, mi reaccion, visto, agenda y lectura. */
  private async aDtos(u: UsuarioSesion, anuncios: AnuncioLista[]) {
    const ids = anuncios.map((a) => a.id);
    if (ids.length === 0) return [];
    const gestionables = anuncios.filter((a) => this.puedoGestionar(u, a));
    // La audiencia se necesita para lo que gestiono y para lo de lectura obligatoria (leido por X de Y).
    const conAudiencia = gestionables.length > 0 || anuncios.some((a) => a.lecturaObligatoria);
    const [vistos, reacciones, enAgenda, vistosAjenos, usuarios, vistasPorAnuncio, comentariosPorAnuncio, primeros, votos, misVotos, lecturas, misLecturas, guardados, van] = await Promise.all([
      this.prisma.client.anuncioVisto.findMany({
        where: { usuarioId: u.id, anuncioId: { in: ids } },
        select: { anuncioId: true },
      }),
      this.prisma.client.anuncioMeGusta.findMany({
        where: { anuncioId: { in: ids } },
        select: { anuncioId: true, usuarioId: true, emoji: true },
      }),
      this.prisma.client.evento.findMany({
        where: { anuncioId: { in: ids }, creadoPorId: u.id, cancelado: false },
        select: { anuncioId: true },
      }),
      gestionables.length
        ? this.prisma.client.anuncioVisto.findMany({
            where: { anuncioId: { in: gestionables.map((a) => a.id) } },
            select: { anuncioId: true, usuarioId: true },
          })
        : Promise.resolve([]),
      conAudiencia
        ? this.prisma.client.usuario.findMany({
            where: { empresaId: u.empresaId, activo: true },
            select: { id: true, empleado: { select: { areaId: true } } },
          })
        : Promise.resolve([]),
      this.prisma.client.anuncioVisto.groupBy({ by: ['anuncioId'], where: { anuncioId: { in: ids } }, _count: { _all: true } }),
      this.prisma.client.anuncioComentario.groupBy({ by: ['anuncioId'], where: { anuncioId: { in: ids } }, _count: { _all: true } }),
      // El primer comentario de cada uno viaja con el anuncio: el muro lo muestra sin otro pedido
      this.prisma.client.anuncioComentario.findMany({
        where: { anuncioId: { in: ids } },
        distinct: ['anuncioId'],
        orderBy: [{ anuncioId: 'asc' }, { id: 'asc' }],
        include: { usuario: { select: USUARIO_CON_FOTO } },
      }),
      // Encuestas, lectura obligatoria, guardados y cuantos van al evento (ADR-075)
      this.prisma.client.anuncioVoto.groupBy({ by: ['anuncioId', 'opcionId'], where: { anuncioId: { in: ids } }, _count: { _all: true } }),
      this.prisma.client.anuncioVoto.findMany({ where: { anuncioId: { in: ids }, usuarioId: u.id }, select: { anuncioId: true, opcionId: true } }),
      this.prisma.client.anuncioLectura.groupBy({ by: ['anuncioId'], where: { anuncioId: { in: ids } }, _count: { _all: true } }),
      this.prisma.client.anuncioLectura.findMany({ where: { anuncioId: { in: ids }, usuarioId: u.id }, select: { anuncioId: true } }),
      this.prisma.client.anuncioGuardado.findMany({ where: { anuncioId: { in: ids }, usuarioId: u.id }, select: { anuncioId: true } }),
      this.prisma.client.evento.groupBy({ by: ['anuncioId'], where: { anuncioId: { in: ids }, cancelado: false }, _count: { _all: true } }),
    ]);
    const votosDe = new Map<number, Array<{ opcionId: number; n: number }>>();
    for (const v of votos) (votosDe.get(v.anuncioId) ?? votosDe.set(v.anuncioId, []).get(v.anuncioId)!).push({ opcionId: v.opcionId, n: v._count._all });
    const miVotoDe = new Map(misVotos.map((v) => [v.anuncioId, v.opcionId]));
    const lecturasDe = new Map(lecturas.map((l) => [l.anuncioId, l._count._all]));
    const leiIds = new Set(misLecturas.map((l) => l.anuncioId));
    const guardadosIds = new Set(guardados.map((g) => g.anuncioId));
    const vanDe = new Map(van.map((v) => [v.anuncioId, v._count._all]));
    // A quien le llega: una sola persona (amigo invisible), toda la empresa o la gente del area.
    const llegaA = (a: AnuncioLista, x: (typeof usuarios)[number]) =>
      a.paraUsuarioId !== null ? x.id === a.paraUsuarioId : a.areaId === null || x.empleado?.areaId === a.areaId;
    const audienciaDe = (a: AnuncioLista) => usuarios.filter((x) => x.id !== a.autorId && llegaA(a, x)).length;
    const vistasDe = new Map(vistasPorAnuncio.map((v) => [v.anuncioId, v._count._all]));
    const comentariosDe = new Map(comentariosPorAnuncio.map((c) => [c.anuncioId, c._count._all]));
    const primeroDe = new Map(primeros.map((c) => [c.anuncioId, { ...c, usuario: conFoto(c.usuario) }]));
    const vistosIds = new Set(vistos.map((v) => v.anuncioId));
    const agendaIds = new Set(enAgenda.map((e) => e.anuncioId));
    // Reacciones por anuncio: cuantas de cada emoji, y cual es la mia.
    const reaccionesDe = new Map<number, Map<string, number>>();
    const miReaccion = new Map<number, string>();
    for (const r of reacciones) {
      const m = reaccionesDe.get(r.anuncioId) ?? new Map<string, number>();
      m.set(r.emoji, (m.get(r.emoji) ?? 0) + 1);
      reaccionesDe.set(r.anuncioId, m);
      if (r.usuarioId === u.id) miReaccion.set(r.anuncioId, r.emoji);
    }
    // Lectura (visto por X de Y) solo para lo que gestiono.
    const lectoresDe = new Map<number, Set<number>>();
    for (const v of vistosAjenos) {
      const s = lectoresDe.get(v.anuncioId) ?? new Set<number>();
      s.add(v.usuarioId);
      lectoresDe.set(v.anuncioId, s);
    }
    const lectura = (a: AnuncioLista) => {
      if (!this.puedoGestionar(u, a)) return null;
      const audiencia = usuarios.filter((x) => x.id !== a.autorId && llegaA(a, x));
      const leyeron = lectoresDe.get(a.id) ?? new Set<number>();
      return { vieron: audiencia.filter((x) => leyeron.has(x.id)).length, audiencia: audiencia.length };
    };

    return anuncios.map((a) => ({
      id: a.id,
      titulo: a.titulo,
      cuerpo: a.cuerpo,
      fijado: a.fijado,
      /** Solo lo ve esta persona (amigo invisible). */
      soloParaMi: a.paraUsuarioId !== null,
      archivado: a.archivado,
      creado: a.creado,
      actualizado: a.actualizado,
      eventoFecha: a.eventoFecha,
      eventoLugar: a.eventoLugar,
      /** El evento termina ese dia (null = el mismo dia). */
      eventoHasta: a.eventoHasta,
      /** "Texto con fondo" (ADR-078). */
      fondo: a.fondo,
      colorTexto: a.colorTexto,
      autor: conFoto(a.autor),
      // La app del celular instalada no conoce soloParaMi y sin area escribe
      // «Toda la empresa»: el nombre del area le dice lo correcto sin otro APK.
      area: a.paraUsuarioId !== null ? { id: 0, nombre: 'Solo para ti', color: null } : a.area,
      fotos: a.fotos.map((f) => f.id),
      /** Encuadre de cada foto, alineado con fotos. */
      encuadres: a.fotos.map((f) => ({ x: f.encuadreX, y: f.encuadreY, zoom: f.zoom })),
      vistosTotal: vistasDe.get(a.id) ?? 0,
      meGusta: [...(reaccionesDe.get(a.id)?.values() ?? [])].reduce((n, x) => n + x, 0),
      comentarios: comentariosDe.get(a.id) ?? 0,
      primerComentario: primeroDe.get(a.id) ?? null,
      yoMeGusta: miReaccion.has(a.id),
      reacciones: ordenarReacciones(reaccionesDe.get(a.id)),
      miReaccion: miReaccion.get(a.id) ?? null,
      loVi: vistosIds.has(a.id) || a.autorId === u.id,
      mio: this.puedoGestionar(u, a),
      enMiAgenda: agendaIds.has(a.id),
      lectura: lectura(a),
      /** Lectura obligatoria (ADR-075): si lo pide, si ya confirme y leido por X de Y. */
      lecturaObligatoria: a.lecturaObligatoria,
      lecturaConfirmada: a.lecturaObligatoria
        ? { yoLei: leiIds.has(a.id) || a.autorId === u.id, leidos: lecturasDe.get(a.id) ?? 0, total: audienciaDe(a) }
        : null,
      /** Encuesta (ADR-075): opciones con votos, mi voto y el cierre. */
      encuesta: a.opciones.length > 0 ? armarEncuesta(a.opciones, votosDe.get(a.id) ?? [], miVotoDe.get(a.id) ?? null, a.encuestaCierra) : null,
      guardado: guardadosIds.has(a.id),
      /** Cuantos sumaron el evento a su agenda ("N van"). */
      van: vanDe.get(a.id) ?? 0,
    }));
  }

  /**
   * Si cambio la fecha, el lugar o el titulo de un anuncio de evento, los
   * eventos que la gente sumo a su agenda lo siguen (y se les avisa si cambio
   * la fecha). Si el anuncio dejo de tener fecha, esos eventos se cancelan.
   */
  private async sincronizarAgendas(
    u: UsuarioSesion,
    antes: { id: number; titulo: string; eventoFecha: Date | null; eventoHasta: Date | null; eventoLugar: string | null },
    despues: { titulo: string; eventoFecha: Date | null; eventoHasta: Date | null; eventoLugar: string | null },
  ): Promise<void> {
    const cambioFecha =
      (antes.eventoFecha?.getTime() ?? null) !== (despues.eventoFecha?.getTime() ?? null) ||
      (antes.eventoHasta?.getTime() ?? null) !== (despues.eventoHasta?.getTime() ?? null);
    if (!cambioFecha && antes.eventoLugar === despues.eventoLugar && antes.titulo === despues.titulo) return;
    const vinculados = await this.prisma.client.evento.findMany({
      where: { anuncioId: antes.id, cancelado: false },
      select: { id: true, creadoPorId: true },
    });
    if (vinculados.length === 0) return;
    if (!despues.eventoFecha) {
      for (const e of vinculados) {
        await this.prisma.client.evento.update({ where: { id: e.id }, data: { cancelado: true } });
        await this.recordatorios.cancelar(e.id);
      }
      await this.avisarAgendas(u, vinculados, 'evento_cancelado', despues.titulo);
      return;
    }
    const tz = await this.zona(u.empresaId);
    const r = rangoDeEvento(despues.eventoFecha, despues.eventoHasta, tz);
    for (const e of vinculados) {
      await this.prisma.client.evento.update({
        where: { id: e.id },
        data: {
          titulo: despues.titulo,
          lugar: despues.eventoLugar,
          inicia: new Date(r.inicia),
          termina: new Date(r.termina),
          todoElDia: r.todoElDia,
        },
      });
      await this.recordatorios.planificar(e.id);
    }
    if (cambioFecha) await this.avisarAgendas(u, vinculados, 'evento_actualizado', despues.titulo);
  }

  private async avisarAgendas(
    u: UsuarioSesion,
    eventos: Array<{ id: number; creadoPorId: number }>,
    plantilla: 'evento_actualizado' | 'evento_cancelado',
    titulo: string,
  ): Promise<void> {
    const aAvisar = eventos.filter((e) => e.creadoPorId !== u.id);
    if (aAvisar.length === 0) return;
    await this.prisma.client.notificacionOutbox.createMany({
      data: aAvisar.map((e) => ({
        empresaId: u.empresaId,
        canal: 'inapp' as const,
        usuarioId: e.creadoPorId,
        destinatario: String(e.creadoPorId),
        plantilla,
        payload: { eventoId: e.id, titulo },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async ultimoRecordatorio(u: UsuarioSesion, id: number): Promise<Date | null> {
    const fila = await this.prisma.client.auditoria.findFirst({
      where: { empresaId: u.empresaId, entidad: 'anuncio', entidadId: String(id), accion: 'anuncio.recordar' },
      orderBy: { id: 'desc' },
      select: { cuando: true },
    });
    return fila?.cuando ?? null;
  }

  private async zona(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return e?.timezone || ZONA_POR_DEFECTO;
  }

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
      throw new ForbiddenException('No puedes publicar anuncios');
    }
    if (areaId === null) {
      throw new ForbiddenException('Como jefe publicas para tu area, no para toda la empresa');
    }
    const alcance = (await this.areas.equipoDe(u.empresaId, u.id)).areaIds;
    if (!alcance.includes(areaId)) throw new ForbiddenException('En esa área no tienes gente a cargo');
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
  autor: { select: USUARIO_CON_FOTO },
  area: { select: { id: true, nombre: true, color: true } },
} as const;

// Sin _count: Prisma lo resuelve agrupando las tablas enteras (todas las vistas de la
// historia) en cada pedido. Los conteos se piden aparte, solo para los de la pagina.
const INCLUIR_LISTA = {
  ...INCLUIR,
  fotos: { select: { id: true, encuadreX: true, encuadreY: true, zoom: true }, orderBy: { orden: 'asc' } },
  opciones: { select: { id: true, texto: true, orden: true }, orderBy: { orden: 'asc' } },
} satisfies Prisma.AnuncioInclude;

type AnuncioLista = Prisma.AnuncioGetPayload<{ include: typeof INCLUIR_LISTA }>;

/** La encuesta como la ve la persona: cada opcion con sus votos y %, mi voto, el total y si cerro. */
function armarEncuesta(
  opciones: Array<{ id: number; texto: string; orden: number }>,
  votos: Array<{ opcionId: number; n: number }>,
  miVoto: number | null,
  cierra: Date | null,
) {
  const porOpcion = new Map(votos.map((v) => [v.opcionId, v.n]));
  const total = votos.reduce((s, v) => s + v.n, 0);
  return {
    opciones: [...opciones]
      .sort((a, b) => a.orden - b.orden)
      .map((o) => ({ id: o.id, texto: o.texto, votos: porOpcion.get(o.id) ?? 0, porcentaje: total > 0 ? Math.round(((porOpcion.get(o.id) ?? 0) / total) * 100) : 0 })),
    miVoto,
    total,
    cierra,
    cerrada: cierra !== null && cierra < new Date(),
  };
}

/** base64 -> Buffer validando cantidad, formato y peso. */
function decodificarFotos(fotos: FotoInput[]): Array<{ mime: string; datos: Buffer; miniatura: Buffer | null; encuadre?: Encuadre }> {
  if (fotos.length > MAX_FOTOS) throw new BadRequestException('Hasta 4 fotos por anuncio');
  return fotos.map((f) => {
    if (!MIMES_FOTO.has(f.mime)) {
      throw new BadRequestException('Formato de foto no soportado (JPG, PNG o WebP)');
    }
    const datos = Buffer.from(f.base64, 'base64');
    if (datos.length === 0 || datos.length > MAX_FOTO_BYTES) {
      throw new BadRequestException('Cada foto puede pesar hasta 3 MB');
    }
    // La chica siempre es JPEG y bastante mas liviana; si no sirve, se usa la original.
    const mini = f.miniatura ? Buffer.from(f.miniatura, 'base64') : null;
    const miniatura = mini && mini.length > 0 && mini.length <= MAX_MINIATURA_BYTES && esJpeg(mini) ? mini : null;
    return { mime: f.mime, datos, miniatura, encuadre: f.encuadre };
  });
}

/** Los primeros bytes de un JPEG (FF D8 FF). */
function esJpeg(b: Buffer): boolean {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/** Encuadre saneado a columnas: x/y entre 0 y 100, zoom entre 1 y 3. */
function columnasEncuadre(e?: Encuadre): { encuadreX: number; encuadreY: number; zoom: number } {
  const acotar = (v: number | undefined, min: number, max: number, def: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
  return { encuadreX: acotar(e?.x, 0, 100, 50), encuadreY: acotar(e?.y, 0, 100, 50), zoom: acotar(e?.zoom, 1, 3, 1) };
}

/**
 * La fecha del anuncio como evento de agenda: a las 00:00 de la empresa es
 * "todo el dia"; con hora, dura una hora.
 */
function rangoDeEvento(fecha: Date, hasta: Date | null, tz: string): { inicia: string; termina: string; todoElDia: boolean } {
  const local = new TZDate(fecha.getTime(), tz);
  const dos = (n: number) => String(n).padStart(2, '0');
  const diaDe = (d: TZDate) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const todoElDia = local.getHours() === 0 && local.getMinutes() === 0;
  if (todoElDia) {
    // De dia entero: del primer dia al ultimo (o el mismo)
    const fin = hasta ? new TZDate(hasta.getTime(), tz) : local;
    return { inicia: `${diaDe(local)}T00:00:00Z`, termina: `${diaDe(fin)}T23:59:59Z`, todoElDia: true };
  }
  if (hasta) {
    // Con hora y entre dos fechas: empieza a esa hora y termina al final del ultimo dia
    const fin = new TZDate(hasta.getTime(), tz);
    fin.setHours(23, 59, 59, 0);
    return { inicia: fecha.toISOString(), termina: new Date(fin.getTime()).toISOString(), todoElDia: false };
  }
  return {
    inicia: fecha.toISOString(),
    termina: new Date(fecha.getTime() + 60 * 60 * 1000).toISOString(),
    todoElDia: false,
  };
}

/**
 * Las fechas del evento para guardar: sin fecha de inicio no hay "hasta"; el
 * "hasta" del mismo dia se guarda como null; antes del inicio, 400.
 */
function fechasDeEvento(fecha: string | null, hasta: string | null): { eventoFecha: Date | null; eventoHasta: Date | null } {
  if (!fecha) return { eventoFecha: null, eventoHasta: null };
  const inicio = new Date(fecha);
  if (!hasta) return { eventoFecha: inicio, eventoHasta: null };
  const fin = new Date(hasta);
  if (fin.getTime() < inicio.getTime()) throw new BadRequestException('El evento no puede terminar antes de empezar');
  // Los clientes mandan el "hasta" con la misma hora que el inicio: iguales = un solo dia
  return { eventoFecha: inicio, eventoHasta: fin.getTime() === inicio.getTime() ? null : fin };
}

/** Las 00:00 de hoy en la zona de la empresa. */
function inicioDeHoy(tz: string): Date {
  const ahora = new TZDate(Date.now(), tz);
  return new Date(new TZDate(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 0, 0, 0, tz).getTime());
}

/** El cuerpo recortado para la descripcion del evento de agenda. */
function resumenDe(cuerpo: string): string {
  const limpio = cuerpo.trim();
  const corto = limpio.length > 400 ? `${limpio.slice(0, 400)}...` : limpio;
  return `${corto}\n\n(Desde el tablon de anuncios)`;
}

/** Los emojis que se pueden usar para reaccionar, en el orden del selector. */
export const EMOJIS = ['👍', '❤️', '🎉', '👏', '😂', '😄', '🙌', '☕'];

/** Conteo por emoji, de mas a menos, solo los que tienen alguien. */
function ordenarReacciones(conteo: Map<string, number> | undefined): Array<{ emoji: string; total: number }> {
  return [...(conteo ?? new Map<string, number>()).entries()]
    .filter(([, total]) => total > 0)
    .map(([emoji, total]) => ({ emoji, total }))
    .sort((a, b) => b.total - a.total || EMOJIS.indexOf(a.emoji) - EMOJIS.indexOf(b.emoji));
}

const YOUTUBE_EN_TEXTO = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)/i;

/** "Texto con fondo" (ADR-078): un mensaje corto, sin fotos ni video; el fondo ya se valido en el controller. */
function validarFondo(fondo: string | null, cuerpo: string, fotos: number): void {
  if (!fondo) return;
  if (fotos > 0) throw new BadRequestException('Un texto con fondo no lleva fotos');
  if (YOUTUBE_EN_TEXTO.test(cuerpo)) throw new BadRequestException('Un texto con fondo no lleva video');
  if (cuerpo.length > MAX_TEXTO_FONDO) throw new BadRequestException(`El texto con fondo va hasta ${MAX_TEXTO_FONDO} letras`);
}
