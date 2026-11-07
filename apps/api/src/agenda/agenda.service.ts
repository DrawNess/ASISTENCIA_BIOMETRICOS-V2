import { Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene, textoDuracion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ocurrencias } from './recurrencia';
import { AreasService } from '../config/areas.service';
import { conFoto, USUARIO_CON_FOTO } from '../fichas/foto-perfil';
import { PERMISO_VALE } from '../permisos/permiso-vale';

/** Un item del calendario, listo para pintar (cualquiera de las capas). */
export interface AgendaItem {
  id: string; // 'tarea-12' | 'evento-3' | 'cita-7' | 'feriado-5' | 'permiso-9'
  tipo: 'tarea' | 'evento' | 'cita' | 'feriado' | 'permiso' | 'ocupado' | 'ausencia' | 'cumple' | 'aniversario' | 'bienvenida';
  titulo: string;
  /** Date-only (tareas, feriados, permisos): YYYY-MM-DD. */
  fecha?: string;
  /** Fin exclusivo para rangos de dias (permisos): YYYY-MM-DD. */
  fechaFin?: string;
  /** Con hora (eventos): ISO. */
  inicia?: string;
  termina?: string;
  todoElDia: boolean;
  color: string;
  editable: boolean;
  meta: Record<string, unknown>;
}

// Cada tipo con su familia de color para leerse de un vistazo: eventos azul,
// citas teal, tareas semaforo por prioridad (verde/naranja/rojo).
const COLOR_PRIORIDAD: Record<string, string> = {
  baja: '#57606a',
  media: '#6abf69',
  alta: '#f28c38',
  urgente: '#d10000',
};
const COLOR_TAREA_COMPLETADA = '#9aa4af';
const COLOR_EVENTO = '#004ab1';
const COLOR_CITA = '#21b0a0';
const COLOR_FERIADO = '#0ea5e9';
const COLOR_PERMISO = '#8b7fd4';
const COLOR_OCUPADO = '#94a3b8';

@Injectable()
export class AgendaService {
  constructor(
    private readonly prisma: PrismaService,
    
    private readonly areas: AreasService,
  ) {}

  /** Modulos de la agenda por empresa (ajuste 'agenda'): hoy solo si las citas estan habilitadas. */
  async config(empresaId: number): Promise<{ citas: boolean }> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: 'agenda' } },
    });
    const v = (fila?.valor ?? {}) as { citas?: unknown };
    return { citas: v.citas !== false };
  }

  /**
   * La gente cercana para cumpleanos y aniversarios: mi area y, si soy jefe,
   * mi equipo; RRHH y admin ven toda la empresa.
   */
  private async genteCercana(u: UsuarioSesion): Promise<number[] | 'todos'> {
    if (tiene(u, 'agenda.todos')) return 'todos';
    const db = this.prisma.client;
    const yo = await db.usuario.findUnique({
      where: { id: u.id },
      select: { empleado: { select: { areaId: true } } },
    });
    const [deMiArea, equipo] = await Promise.all([
      yo?.empleado?.areaId
        ? db.empleado.findMany({ where: { empresaId: u.empresaId, activo: true, areaId: yo.empleado.areaId }, select: { id: true } })
        : Promise.resolve([]),
      tiene(u, 'agenda.equipo') ? this.areas.equipoDe(u.empresaId, u.id) : Promise.resolve({ empleadoIds: [] as number[] }),
    ]);
    return [...new Set([...deMiArea.map((e) => e.id), ...equipo.empleadoIds])];
  }

  /** Cumpleanos de la gente cercana. Solo el dia y el nombre, sin la edad. */
  async cumpleanos(u: UsuarioSesion, desde: string, hasta: string): Promise<AgendaItem[]> {
    const db = this.prisma.client;
    const empleadoIds = await this.genteCercana(u);
    if (empleadoIds !== 'todos' && empleadoIds.length === 0) return [];
    const gente = await db.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ficha: { fechaNacimiento: { not: null } },
        ...(empleadoIds === 'todos' ? {} : { id: { in: empleadoIds } }),
      },
      select: { id: true, nombre: true, ficha: { select: { fechaNacimiento: true, fotoUrl: true } } },
    });
    const items: AgendaItem[] = [];
    const anioDesde = Number(desde.slice(0, 4));
    const anioHasta = Number(hasta.slice(0, 4));
    for (const e of gente) {
      const nac = e.ficha!.fechaNacimiento!;
      const mes = nac.getUTCMonth();
      const dia = nac.getUTCDate();
      for (let anio = anioDesde; anio <= anioHasta; anio++) {
        // 29 de febrero en anio no bisiesto: se festeja el 28.
        const fecha = new Date(Date.UTC(anio, mes, dia));
        if (fecha.getUTCMonth() !== mes) fecha.setUTCDate(fecha.getUTCDate() - 1);
        const f = fecha.toISOString().slice(0, 10);
        if (f < desde || f > hasta) continue;
        items.push({
          id: `cumple-${e.id}-${anio}`,
          tipo: 'cumple',
          titulo: `Cumple ${e.nombre}`,
          fecha: f,
          todoElDia: true,
          color: COLOR_CUMPLE,
          editable: false,
          meta: { empleadoId: e.id, nombre: e.nombre, fotoUrl: e.ficha!.fotoUrl ?? null },
        });
      }
    }
    return items.sort((a, b) => (a.fecha! < b.fecha! ? -1 : 1));
  }

  /**
   * Aniversarios en la empresa de la gente cercana: el dia que se cumple un
   * año mas desde la fecha de ingreso de la ficha (el dia que entro no cuenta).
   */
  async aniversarios(u: UsuarioSesion, desde: string, hasta: string): Promise<AgendaItem[]> {
    const db = this.prisma.client;
    const empleadoIds = await this.genteCercana(u);
    if (empleadoIds !== 'todos' && empleadoIds.length === 0) return [];
    const gente = await db.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ficha: { fechaIngreso: { not: null } },
        ...(empleadoIds === 'todos' ? {} : { id: { in: empleadoIds } }),
      },
      select: { id: true, nombre: true, ficha: { select: { fechaIngreso: true, fotoUrl: true } } },
    });
    const items: AgendaItem[] = [];
    const anioDesde = Number(desde.slice(0, 4));
    const anioHasta = Number(hasta.slice(0, 4));
    for (const e of gente) {
      const ingreso = e.ficha!.fechaIngreso!;
      const mes = ingreso.getUTCMonth();
      const dia = ingreso.getUTCDate();
      for (let anio = anioDesde; anio <= anioHasta; anio++) {
        const anios = anio - ingreso.getUTCFullYear();
        if (anios < 1) continue;
        // entro un 29 de febrero y el anio no es bisiesto: se festeja el 28
        const fecha = new Date(Date.UTC(anio, mes, dia));
        if (fecha.getUTCMonth() !== mes) fecha.setUTCDate(fecha.getUTCDate() - 1);
        const f = fecha.toISOString().slice(0, 10);
        if (f < desde || f > hasta) continue;
        items.push({
          id: `aniversario-${e.id}-${anio}`,
          tipo: 'aniversario',
          titulo: `${e.nombre}: ${anios} ${anios === 1 ? 'año' : 'años'} en la empresa`,
          fecha: f,
          todoElDia: true,
          color: COLOR_ANIVERSARIO,
          editable: false,
          meta: { empleadoId: e.id, nombre: e.nombre, fotoUrl: e.ficha!.fotoUrl ?? null, anios },
        });
      }
    }
    return items.sort((a, b) => (a.fecha! < b.fecha! ? -1 : 1));
  }

  /**
   * Bienvenidas: la gente cercana que entro a la empresa en los ultimos 30
   * dias o que entra dentro del rango. La fecha es la de ingreso.
   */
  private async bienvenidas(u: UsuarioSesion, desde: string, hasta: string): Promise<AgendaItem[]> {
    const empleadoIds = await this.genteCercana(u);
    if (empleadoIds !== 'todos' && empleadoIds.length === 0) return [];
    const inicio = new Date(`${desde}T00:00:00Z`);
    inicio.setUTCDate(inicio.getUTCDate() - 30);
    const gente = await this.prisma.client.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ficha: { fechaIngreso: { gte: inicio, lte: new Date(`${hasta}T00:00:00Z`) } },
        ...(empleadoIds === 'todos' ? {} : { id: { in: empleadoIds } }),
      },
      select: { id: true, nombre: true, area: { select: { nombre: true } }, ficha: { select: { fechaIngreso: true, fotoUrl: true } } },
    });
    return gente.map((e) => ({
      id: `bienvenida-${e.id}`,
      tipo: 'bienvenida' as const,
      titulo: `Bienvenida a ${e.nombre}`,
      fecha: iso(e.ficha!.fechaIngreso!),
      todoElDia: true,
      color: COLOR_BIENVENIDA,
      editable: false,
      meta: { empleadoId: e.id, nombre: e.nombre, fotoUrl: e.ficha!.fotoUrl ?? null, area: e.area?.nombre ?? null },
    }));
  }

  /**
   * Proximas celebraciones del Inicio: cumpleanos, aniversarios y bienvenidas
   * de la gente cercana y los feriados de la empresa, todo en orden de fecha
   * (las bienvenidas de los ultimos 30 dias van primero).
   */
  async celebraciones(u: UsuarioSesion, desde: string, hasta: string): Promise<AgendaItem[]> {
    const [cumples, aniversarios, bienvenidas, feriados] = await Promise.all([
      this.cumpleanos(u, desde, hasta),
      this.aniversarios(u, desde, hasta),
      this.bienvenidas(u, desde, hasta),
      this.prisma.client.feriado.findMany({
        where: { empresaId: u.empresaId, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T23:59:59Z`) } },
        select: { id: true, fecha: true, nombre: true },
      }),
    ]);
    const deFeriados: AgendaItem[] = feriados.map((f) => ({
      id: `feriado-${f.id}`,
      tipo: 'feriado',
      titulo: f.nombre,
      fecha: iso(f.fecha),
      todoElDia: true,
      color: COLOR_FERIADO,
      editable: false,
      meta: {},
    }));
    // el mismo dia: primero el feriado, despues bienvenidas, cumpleanos y aniversarios
    const orden: Record<string, number> = { feriado: 0, bienvenida: 1, cumple: 2, aniversario: 3 };
    return [...deFeriados, ...bienvenidas, ...cumples, ...aniversarios].sort((a, b) =>
      a.fecha === b.fecha ? (orden[a.tipo] ?? 9) - (orden[b.tipo] ?? 9) : a.fecha! < b.fecha! ? -1 : 1,
    );
  }

  /**
   * Quien de mi gente falta cada dia (ADR-025): permisos aprobados de todos
   * los que tengo a cargo por la cadena de mando. RRHH y admin ven a toda la
   * empresa. Es una capa aparte del calendario, para el jefe.
   */
  async ausencias(u: UsuarioSesion, desde: string, hasta: string): Promise<AgendaItem[]> {
    const empleadoIds = await this.gentePara(u);
    if (empleadoIds === null || (Array.isArray(empleadoIds) && empleadoIds.length === 0)) return [];
    const permisos = await this.prisma.client.permiso.findMany({
      where: {
        empresaId: u.empresaId,
        estado: { in: PERMISO_VALE },
        fechaDesde: { lte: new Date(`${hasta}T23:59:59Z`) },
        fechaHasta: { gte: new Date(`${desde}T00:00:00Z`) },
        ...(empleadoIds === 'todos' ? {} : { empleadoId: { in: empleadoIds } }),
      },
      select: {
        id: true,
        tipo: true,
        fechaDesde: true,
        fechaHasta: true,
        medioDia: true,
        mitad: true,
        horaDesde: true,
        horaHasta: true,
        minutos: true,
        motivo: true,
        empleado: {
          select: {
            id: true,
            nombre: true,
            area: { select: { nombre: true } },
            ficha: { select: { cargo: true, fotoUrl: true } },
          },
        },
      },
      orderBy: [{ fechaDesde: 'asc' }, { empleadoId: 'asc' }],
    });
    return permisos.map((p) => ({
      id: `ausencia-${p.id}`,
      tipo: 'ausencia' as const,
      titulo: `${p.empleado.nombre} · ${etiquetaPermiso(p.tipo)}${textoDuracion(p) ? ` (${textoDuracion(p)})` : ''}`,
      fecha: p.fechaDesde.toISOString().slice(0, 10),
      fechaFin: diaSiguiente(p.fechaHasta),
      todoElDia: true,
      color: COLOR_AUSENCIA,
      editable: false,
      // Todo lo que hace falta para el detalle al tocarla, sin otra consulta.
      meta: {
        permisoId: p.id,
        empleadoId: p.empleado.id,
        nombre: p.empleado.nombre,
        cargo: p.empleado.ficha?.cargo ?? null,
        fotoUrl: p.empleado.ficha?.fotoUrl ?? null,
        area: p.empleado.area?.nombre ?? null,
        tipoPermiso: p.tipo,
        tipoEtiqueta: etiquetaPermiso(p.tipo),
        desde: p.fechaDesde.toISOString().slice(0, 10),
        hasta: p.fechaHasta.toISOString().slice(0, 10),
        medioDia: p.medioDia,
        // Medio dia con su mitad o unas horas (ADR-096).
        mitad: p.mitad,
        horaDesde: p.horaDesde,
        horaHasta: p.horaHasta,
        minutos: p.minutos,
        duracion: textoDuracion(p),
        motivo: p.motivo,
      },
    }));
  }

  /** A quien puedo mirar como jefe: mi equipo; rrhh/admin, todos; el resto, nadie. */
  private async gentePara(u: UsuarioSesion): Promise<number[] | 'todos' | null> {
    if (tiene(u, 'agenda.todos')) return 'todos';
    if (!tiene(u, 'agenda.equipo')) return null;
    return (await this.areas.equipoDe(u.empresaId, u.id)).empleadoIds;
  }

  /** Todas las capas del rango: mis tareas, mis eventos, feriados y permisos. */
  async items(u: UsuarioSesion, desde: string, hasta: string): Promise<AgendaItem[]> {
    const db = this.prisma.client;
    const desdeD = new Date(`${desde}T00:00:00Z`);
    const hastaD = new Date(`${hasta}T23:59:59Z`);

    const [tareas, eventos, feriados, permisos] = await Promise.all([
      db.tarea.findMany({
        where: {
          empresaId: u.empresaId,
          asignadoId: u.id,
          estado: { not: 'cancelada' },
          fechaLimite: { gte: desdeD, lte: hastaD },
        },
        select: { id: true, titulo: true, fechaLimite: true, prioridad: true, estado: true },
      }),
      db.evento.findMany({
        where: {
          empresaId: u.empresaId,
          cancelado: false,
          inicia: { lte: hastaD },
          AND: [
            // Las series se traen enteras (empiezan antes) y se expanden abajo.
            { OR: [{ recurrencia: null, termina: { gte: desdeD } }, { recurrencia: { not: null } }] },
            { OR: [{ creadoPorId: u.id }, { participantes: { some: { usuarioId: u.id } } }] },
          ],
        },
        select: {
          id: true,
          titulo: true,
          tipo: true,
          lugar: true,
          descripcion: true,
          inicia: true,
          termina: true,
          todoElDia: true,
          creadoPorId: true,
          recurrencia: true,
          excepciones: true,
          anuncioId: true,
        },
      }),
      db.feriado.findMany({
        where: { empresaId: u.empresaId, fecha: { gte: desdeD, lte: hastaD } },
        select: { id: true, fecha: true, nombre: true },
      }),
      u.empleadoId
        ? db.permiso.findMany({
            where: {
              empresaId: u.empresaId,
              empleadoId: u.empleadoId,
              estado: { in: PERMISO_VALE },
              fechaDesde: { lte: hastaD },
              fechaHasta: { gte: desdeD },
            },
            select: { id: true, tipo: true, fechaDesde: true, fechaHasta: true, medioDia: true, mitad: true, horaDesde: true, horaHasta: true },
          })
        : Promise.resolve([]),
    ]);

    const items: AgendaItem[] = [];

    for (const t of tareas) {
      const completada = t.estado === 'completada';
      items.push({
        id: `tarea-${t.id}`,
        tipo: 'tarea',
        titulo: t.titulo,
        fecha: iso(t.fechaLimite!),
        todoElDia: true,
        color: completada ? COLOR_TAREA_COMPLETADA : (COLOR_PRIORIDAD[t.prioridad] ?? '#29a8e0'),
        editable: !completada, // arrastrarla cambia su fecha limite
        meta: { tareaId: t.id, prioridad: t.prioridad, estado: t.estado },
      });
    }

    for (const e of eventos) {
      const esCita = e.tipo === 'cita';
      const puedeGestionar = e.creadoPorId === u.id || tiene(u, 'eventos.ajenos');
      if (e.recurrencia) {
        // Una entrada por ocurrencia; no se arrastran (moverian toda la serie).
        for (const o of ocurrencias(e, desdeD, hastaD)) {
          items.push({
            id: `evento-${e.id}-${o.fecha}`,
            tipo: 'evento',
            titulo: e.titulo,
            inicia: o.inicia.toISOString(),
            termina: o.termina.toISOString(),
            todoElDia: e.todoElDia,
            color: COLOR_EVENTO,
            editable: false,
            meta: { eventoId: e.id, lugar: e.lugar, descripcion: e.descripcion, fechaOcurrencia: o.fecha, serie: true, puedeGestionar, anuncioId: e.anuncioId },
          });
        }
        continue;
      }
      items.push({
        id: `${esCita ? 'cita' : 'evento'}-${e.id}`,
        tipo: esCita ? 'cita' : 'evento',
        titulo: e.titulo,
        inicia: e.inicia.toISOString(),
        termina: e.termina.toISOString(),
        todoElDia: e.todoElDia,
        color: esCita ? COLOR_CITA : COLOR_EVENTO,
        editable: puedeGestionar,
        // anuncioId: lo sumaron desde un anuncio (se sincroniza con el)
        meta: { eventoId: e.id, lugar: e.lugar, descripcion: e.descripcion, anuncioId: e.anuncioId },
      });
    }

    for (const f of feriados) {
      items.push({
        id: `feriado-${f.id}`,
        tipo: 'feriado',
        titulo: f.nombre,
        fecha: iso(f.fecha),
        todoElDia: true,
        color: COLOR_FERIADO,
        editable: false,
        meta: {},
      });
    }

    for (const p of permisos) {
      items.push({
        id: `permiso-${p.id}`,
        tipo: 'permiso',
        titulo: `Permiso: ${p.tipo.replace(/_/g, ' ')}${textoDuracion(p) ? ` (${textoDuracion(p)})` : ''}`,
        fecha: iso(p.fechaDesde),
        // FullCalendar usa fin exclusivo en rangos de dia entero
        fechaFin: iso(sumarDia(p.fechaHasta)),
        todoElDia: true,
        color: COLOR_PERMISO,
        editable: false,
        meta: { medioDia: p.medioDia, mitad: p.mitad, horaDesde: p.horaDesde, horaHasta: p.horaHasta, duracion: textoDuracion(p) },
      });
    }

    return items;
  }

  /** Numeros para el panel y los widgets del Inicio (fase 4). */
  async resumen(u: UsuarioSesion) {
    const db = this.prisma.client;
    const hoy = await this.hoyDeEmpresa(u.empresaId);
    const hoyD = new Date(`${hoy}T00:00:00Z`);
    const en7 = new Date(hoyD.getTime() + 7 * 86_400_000);

    const [tareasHoy, tareasVencidas, pendientesTotal, proximosEventos] = await Promise.all([
      db.tarea.count({
        where: { empresaId: u.empresaId, asignadoId: u.id, estado: 'pendiente', fechaLimite: hoyD },
      }),
      db.tarea.count({
        where: {
          empresaId: u.empresaId,
          asignadoId: u.id,
          estado: 'pendiente',
          fechaLimite: { lt: hoyD },
        },
      }),
      db.tarea.count({
        where: { empresaId: u.empresaId, asignadoId: u.id, estado: 'pendiente' },
      }),
      db.evento.findMany({
        where: {
          empresaId: u.empresaId,
          cancelado: false,
          inicia: { gte: hoyD, lte: en7 },
          OR: [{ creadoPorId: u.id }, { participantes: { some: { usuarioId: u.id } } }],
        },
        select: { id: true, titulo: true, tipo: true, inicia: true, lugar: true, todoElDia: true },
        orderBy: { inicia: 'asc' },
        take: 5,
      }),
    ]);

    return { hoy, tareasHoy, tareasVencidas, pendientesTotal, proximosEventos };
  }

  /**
   * La agenda de OTRA persona, estilo Google Calendar:
   * - con permiso de detalle (misma area, jefe de su area, rrhh/admin) se ve
   *   todo tal cual, pero sin poder arrastrar nada;
   * - sin permiso, cada bloque sale como "Ocupado", sin titulo ni detalle.
   *   En ese modo las tareas no aparecen: no son bloques de tiempo y solo
   *   ensuciarian el dia entero.
   */
  async agendaDe(
    u: UsuarioSesion,
    usuarioId: number,
    desde: string,
    hasta: string,
  ): Promise<AgendaItem[]> {
    if (usuarioId === u.id) return this.items(u, desde, hasta);
    const db = this.prisma.client;

    const objetivo = await db.usuario.findFirst({
      where: { id: usuarioId, empresaId: u.empresaId, activo: true },
      select: { id: true, empleado: { select: { id: true, areaId: true } } },
    });
    if (!objetivo) throw new NotFoundException('Usuario no encontrado');

    const conDetalle = await this.puedeVerDetalle(u, objetivo.id, objetivo.empleado?.areaId ?? null);
    const desdeD = new Date(`${desde}T00:00:00Z`);
    const hastaD = new Date(`${hasta}T23:59:59Z`);

    const [tareas, eventos, permisos] = await Promise.all([
      conDetalle
        ? db.tarea.findMany({
            where: {
              empresaId: u.empresaId,
              asignadoId: usuarioId,
              estado: { not: 'cancelada' },
              fechaLimite: { gte: desdeD, lte: hastaD },
            },
            select: { id: true, titulo: true, fechaLimite: true, prioridad: true, estado: true },
          })
        : Promise.resolve([]),
      db.evento.findMany({
        where: {
          empresaId: u.empresaId,
          cancelado: false,
          inicia: { lte: hastaD },
          AND: [
            { OR: [{ recurrencia: null, termina: { gte: desdeD } }, { recurrencia: { not: null } }] },
            { OR: [{ creadoPorId: usuarioId }, { participantes: { some: { usuarioId } } }] },
          ],
        },
        select: {
          id: true,
          titulo: true,
          tipo: true,
          lugar: true,
          inicia: true,
          termina: true,
          todoElDia: true,
          recurrencia: true,
          excepciones: true,
        },
      }),
      objetivo.empleado
        ? db.permiso.findMany({
            where: {
              empresaId: u.empresaId,
              empleadoId: objetivo.empleado.id,
              estado: { in: PERMISO_VALE },
              fechaDesde: { lte: hastaD },
              fechaHasta: { gte: desdeD },
            },
            select: { id: true, tipo: true, fechaDesde: true, fechaHasta: true },
          })
        : Promise.resolve([]),
    ]);

    const items: AgendaItem[] = [];
    for (const t of tareas) {
      items.push({
        id: `ajena-tarea-${t.id}`,
        tipo: 'tarea',
        titulo: t.titulo,
        fecha: iso(t.fechaLimite!),
        todoElDia: true,
        color:
          t.estado === 'completada'
            ? COLOR_TAREA_COMPLETADA
            : (COLOR_PRIORIDAD[t.prioridad] ?? '#29a8e0'),
        editable: false,
        meta: { ajena: true },
      });
    }
    // Las series se expanden a sus ocurrencias del rango; cada una es una entrada.
    const expandidos = eventos.flatMap((e) =>
      e.recurrencia
        ? ocurrencias(e, desdeD, hastaD).map((o) => ({ ...e, id: e.id, inicia: o.inicia, termina: o.termina, sufijo: `-${o.fecha}` }))
        : [{ ...e, sufijo: '' }],
    );
    for (const e of expandidos) {
      items.push(
        conDetalle
          ? {
              id: `ajeno-evento-${e.id}${e.sufijo}`,
              tipo: e.tipo === 'cita' ? 'cita' : 'evento',
              titulo: e.titulo,
              inicia: e.inicia.toISOString(),
              termina: e.termina.toISOString(),
              todoElDia: e.todoElDia,
              color: e.tipo === 'cita' ? COLOR_CITA : COLOR_EVENTO,
              editable: false,
              meta: { eventoId: e.id, lugar: e.lugar, ajena: true },
            }
          : {
              id: `ocupado-evento-${e.id}${e.sufijo}`,
              tipo: 'ocupado',
              titulo: 'Ocupado',
              inicia: e.inicia.toISOString(),
              termina: e.termina.toISOString(),
              todoElDia: e.todoElDia,
              color: COLOR_OCUPADO,
              editable: false,
              meta: {},
            },
      );
    }
    for (const p of permisos) {
      items.push({
        id: `${conDetalle ? 'ajeno-permiso' : 'ocupado-permiso'}-${p.id}`,
        tipo: conDetalle ? 'permiso' : 'ocupado',
        titulo: conDetalle ? `Permiso: ${p.tipo.replace(/_/g, ' ')}` : 'Ocupado',
        fecha: iso(p.fechaDesde),
        fechaFin: iso(sumarDia(p.fechaHasta)),
        todoElDia: true,
        color: conDetalle ? COLOR_PERMISO : COLOR_OCUPADO,
        editable: false,
        meta: {},
      });
    }
    return items;
  }

  /** Detalle: misma area, alguien de su gente a cargo (ADR-024), o rrhh/admin. El resto, ocupado. */
  private async puedeVerDetalle(
    u: UsuarioSesion,
    usuarioObjetivo: number,
    areaObjetivo: number | null,
  ): Promise<boolean> {
    if (tiene(u, 'agenda.todos')) return true;
    if (areaObjetivo !== null) {
      const yo = await this.prisma.client.usuario.findUnique({
        where: { id: u.id },
        select: { empleado: { select: { areaId: true } } },
      });
      if (yo?.empleado?.areaId === areaObjetivo) return true;
    }
    if (tiene(u, 'agenda.equipo')) {
      const equipo = await this.areas.equipoDe(u.empresaId, u.id);
      if (equipo.usuarioIds.includes(usuarioObjetivo)) return true;
      return areaObjetivo !== null && equipo.areaIds.includes(areaObjetivo);
    }
    return false;
  }

  /** Todos los usuarios activos con su foto: la lista para invitar, como en Google. */
  async usuarios(u: UsuarioSesion) {
    const filas = await this.prisma.client.usuario.findMany({
      where: { empresaId: u.empresaId, activo: true },
      select: USUARIO_CON_FOTO,
      orderBy: [{ nombreCompleto: 'asc' }, { email: 'asc' }],
    });
    return filas.map(conFoto);
  }

  /** "Hoy" segun la zona horaria de la empresa, no la del servidor. */
  private async hoyDeEmpresa(empresaId: number): Promise<string> {
    const empresa = await this.prisma.client.empresa.findUnique({
      where: { id: empresaId },
      select: { timezone: true },
    });
    return new Date().toLocaleDateString('en-CA', {
      timeZone: empresa?.timezone ?? 'America/La_Paz',
    });
  }
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function sumarDia(d: Date): Date {
  return new Date(d.getTime() + 86_400_000);
}

const COLOR_AUSENCIA = '#c2410c';
const COLOR_CUMPLE = '#c026d3';
const COLOR_ANIVERSARIO = '#c98a00';
const COLOR_BIENVENIDA = '#3fa34d';

const ETIQUETA_PERMISO: Record<string, string> = {
  vacacion: 'vacaciones',
  licencia_medica: 'licencia medica',
  permiso_goce: 'permiso con goce',
  permiso_sin_goce: 'permiso sin goce',
  a_cuenta_vacacion: 'a cuenta de vacacion',
  compensacion: 'compensacion',
  otro: 'permiso',
  permiso: 'permiso',
};

function etiquetaPermiso(tipo: string): string {
  return ETIQUETA_PERMISO[tipo] ?? tipo.replace(/_/g, ' ');
}

/** Fin exclusivo para FullCalendar: el dia despues del ultimo dia del permiso. */
function diaSiguiente(fecha: Date): string {
  return new Date(fecha.getTime() + 86_400_000).toISOString().slice(0, 10);
}
