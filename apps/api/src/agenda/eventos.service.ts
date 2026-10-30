import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService, type GrupoRef } from '../config/areas.service';
import { RecordatoriosService } from './recordatorios.service';
import { construirRegla, describir, ocurrenciaDe, type Repetir } from './recurrencia';
import { USUARIO_CON_FOTO } from '../fichas/foto-perfil';
import { PERMISO_VALE } from '../permisos/permiso-vale';

export interface CrearEventoInput {
  titulo: string;
  descripcion?: string | null;
  lugar?: string | null;
  /** ISO con hora; si todoElDia, se toma solo la fecha. */
  inicia: string;
  termina: string;
  todoElDia?: boolean;
  /** Invitados (usuarios). El creador entra solo, como organizador. */
  participantes?: number[];
  /** Grupos del organigrama a invitar de una vez (ADR-024): se expanden al crear. */
  grupos?: GrupoRef[];
  /** Minutos antes del inicio en que se avisa (ADR-026). */
  recordatorios?: number[];
  /** Repeticion (ADR-028); null o ausente = una sola vez. */
  repetir?: Repetir | null;
  /** Uso interno: el evento nace de "Agregar a mi agenda" en un anuncio y lo sigue. */
  anuncioId?: number;
}

export interface EditarEventoInput {
  titulo?: string;
  descripcion?: string | null;
  lugar?: string | null;
  inicia?: string;
  termina?: string;
  todoElDia?: boolean;
  /** Lista completa deseada de invitados: se agregan los nuevos y se quitan
   *  los que falten (el organizador nunca se quita). */
  participantes?: number[];
  /** Grupos: se vuelven a expandir con el organigrama de hoy y se suman a la lista. */
  grupos?: GrupoRef[];
  recordatorios?: number[];
  /** null = deja de repetirse; ausente = no cambia. */
  repetir?: Repetir | null;
}

/** Hasta cuantos dias mira el aviso de invitados de permiso. */
const MAX_DIAS_AUSENTES = 62;

const INCLUIR_PARTICIPANTES = {
  participantes: {
    include: { usuario: { select: USUARIO_CON_FOTO } },
  },
} as const;

/** Eventos de agenda con invitados y respuestas, estilo Google Calendar. */
@Injectable()
export class EventosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
    private readonly recordatorios: RecordatoriosService,
  ) {}

  async crear(u: UsuarioSesion, input: CrearEventoInput) {
    const { inicia, termina } = rango(input.inicia, input.termina, input.todoElDia ?? false);
    // Los grupos del organigrama se materializan en invitados: lo que pase
    // despues con el organigrama no cambia quien fue invitado a este evento.
    const grupo = await this.areas.expandirGrupos(u.empresaId, u, input.grupos ?? []);
    const invitados = await this.validarInvitados(u, [...(input.participantes ?? []), ...grupo.usuarioIds]);

    const evento = await this.prisma.client.evento.create({
      data: {
        empresaId: u.empresaId,
        titulo: input.titulo,
        descripcion: input.descripcion ?? null,
        lugar: input.lugar ?? null,
        inicia,
        termina,
        todoElDia: input.todoElDia ?? false,
        creadoPorId: u.id,
        grupos: JSON.parse(JSON.stringify(grupo.etiquetas)),
        // Un solo grupo de area deja el area anotada en el evento.
        areaId: soloArea(grupo.etiquetas),
        ...(input.recordatorios ? { recordatorios: limpiarRecordatorios(input.recordatorios) } : {}),
        recurrencia: input.repetir ? construirRegla(input.repetir, inicia) : null,
        anuncioId: input.anuncioId ?? null,
        participantes: {
          create: [
            { usuarioId: u.id, respuesta: 'acepta' as const },
            ...invitados.map((id) => ({ usuarioId: id, respuesta: 'pendiente' as const })),
          ],
        },
      },
      include: INCLUIR_PARTICIPANTES,
    });

    await this.notificar(u, invitados, 'evento_invitacion', evento.id, evento.titulo);
    await this.recordatorios.planificar(evento.id);
    await this.auditar(u, 'evento.crear', evento.id, null, {
      titulo: evento.titulo,
      inicia: input.inicia,
      invitados: invitados.length,
      grupos: grupo.etiquetas.map((g) => g.etiqueta),
    });
    const ausentes = await this.ausentesEntre(u, invitados, inicia, termina);
    return { ...evento, sinCuenta: grupo.sinCuenta, ausentes };
  }

  /**
   * Quienes de los invitados estan de permiso o vacaciones en la fecha del
   * evento (ADR-025). Sirve para avisar antes de guardar y en la respuesta.
   */
  async ausentes(
    u: UsuarioSesion,
    input: { inicia: string; termina: string; todoElDia?: boolean; participantes?: number[]; grupos?: GrupoRef[] },
  ) {
    const { inicia, termina } = rango(input.inicia, input.termina, input.todoElDia ?? false);
    // Es un aviso para la fecha de un evento: no sirve para recorrer el
    // calendario de permisos de la empresa.
    if (termina.getTime() - inicia.getTime() > MAX_DIAS_AUSENTES * 86_400_000) {
      throw new BadRequestException(`El rango no puede pasar de ${MAX_DIAS_AUSENTES} dias`);
    }
    const grupo = await this.areas.expandirGrupos(u.empresaId, u, input.grupos ?? []);
    const invitados = await this.validarInvitados(u, [...(input.participantes ?? []), ...grupo.usuarioIds]);
    return this.ausentesEntre(u, invitados, inicia, termina);
  }

  /**
   * El tipo de permiso (licencia medica, sin goce...) es dato de la persona:
   * solo lo ve quien ve toda la agenda o el jefe de su equipo. El resto sabe
   * que no esta disponible y las fechas, que es lo que necesita para el evento.
   */
  private async ausentesEntre(u: UsuarioSesion, usuarioIds: number[], inicia: Date, termina: Date) {
    if (usuarioIds.length === 0) return [];
    const todos = tiene(u, 'agenda.todos');
    const equipo =
      !todos && tiene(u, 'agenda.equipo') ? new Set((await this.areas.equipoDe(u.empresaId, u.id)).usuarioIds) : new Set<number>();
    const permisos = await this.prisma.client.permiso.findMany({
      where: {
        empresaId: u.empresaId,
        estado: { in: PERMISO_VALE },
        fechaDesde: { lte: termina },
        fechaHasta: { gte: new Date(inicia.toISOString().slice(0, 10) + 'T00:00:00Z') },
        empleado: { usuario: { id: { in: usuarioIds } } },
      },
      select: {
        tipo: true,
        fechaDesde: true,
        fechaHasta: true,
        medioDia: true,
        mitad: true,
        horaDesde: true,
        horaHasta: true,
        empleado: { select: { nombre: true, usuario: { select: { id: true, nombreCompleto: true, email: true } } } },
      },
    });
    return permisos.map((p) => ({
      usuarioId: p.empleado.usuario!.id,
      nombre: p.empleado.usuario!.nombreCompleto?.trim() || p.empleado.nombre,
      tipo: todos || equipo.has(p.empleado.usuario!.id) ? p.tipo : null,
      desde: p.fechaDesde.toISOString().slice(0, 10),
      hasta: p.fechaHasta.toISOString().slice(0, 10),
      medioDia: p.medioDia,
      // Medio dia con su mitad o unas horas (ADR-096): ocupado solo esa parte del dia.
      mitad: p.mitad,
      horaDesde: p.horaDesde,
      horaHasta: p.horaHasta,
    }));
  }

  /** Detalle con invitados y sus respuestas (para el modal). */
  async detalle(u: UsuarioSesion, id: number) {
    const evento = await this.prisma.client.evento.findFirst({
      where: { id, empresaId: u.empresaId, cancelado: false },
      include: {
        ...INCLUIR_PARTICIPANTES,
        creadoPor: { select: USUARIO_CON_FOTO },
      },
    });
    if (!evento) throw new NotFoundException('Evento no encontrado');
    const participa = evento.participantes.some((p) => p.usuarioId === u.id);
    if (!participa && !tiene(u, 'eventos.ajenos')) {
      throw new ForbiddenException('No estas invitado a este evento');
    }
    return {
      ...evento,
      // Para el modal: "Cada semana, los martes, hasta el ...".
      repeticion: evento.recurrencia ? describir(evento.recurrencia, evento.inicia) : null,
    };
  }

  async editar(u: UsuarioSesion, id: number, input: EditarEventoInput) {
    const evento = await this.propio(u, id);
    const data: Record<string, unknown> = {};
    if (input.titulo !== undefined) data['titulo'] = input.titulo;
    if (input.descripcion !== undefined) data['descripcion'] = input.descripcion;
    if (input.lugar !== undefined) data['lugar'] = input.lugar;
    if (input.todoElDia !== undefined) data['todoElDia'] = input.todoElDia;
    if (input.recordatorios !== undefined) data['recordatorios'] = limpiarRecordatorios(input.recordatorios);
    const cambiaHorario = input.inicia !== undefined || input.termina !== undefined;
    let iniciaNuevo = evento.inicia;
    if (cambiaHorario) {
      const { inicia, termina } = rango(
        input.inicia ?? evento.inicia.toISOString(),
        input.termina ?? evento.termina.toISOString(),
        input.todoElDia ?? evento.todoElDia,
      );
      data['inicia'] = inicia;
      data['termina'] = termina;
      iniciaNuevo = inicia;
    }
    // La repeticion se rearma con el inicio nuevo; null la apaga.
    if (input.repetir !== undefined) {
      data['recurrencia'] = input.repetir ? construirRegla(input.repetir, iniciaNuevo) : null;
      if (!input.repetir) data['excepciones'] = [];
    }

    // Sincronizar invitados: agregar los nuevos, quitar los ausentes. Los
    // grupos se expanden con el organigrama de hoy y se suman a la lista.
    let nuevos: number[] = [];
    let sinCuenta: string[] = [];
    if (input.participantes !== undefined || input.grupos !== undefined) {
      const gruposActuales = Array.isArray(evento.grupos) ? (evento.grupos as unknown as GrupoRef[]) : [];
      const grupo = await this.areas.expandirGrupos(u.empresaId, u, input.grupos ?? gruposActuales);
      sinCuenta = grupo.sinCuenta;
      if (input.grupos !== undefined) {
        data['grupos'] = JSON.parse(JSON.stringify(grupo.etiquetas));
        data['areaId'] = soloArea(grupo.etiquetas);
      }
      const explicitos =
        input.participantes ??
        (
          await this.prisma.client.eventoParticipante.findMany({
            where: { eventoId: id },
            select: { usuarioId: true },
          })
        ).map((p) => p.usuarioId);
      const deseados = await this.validarInvitados(u, [...explicitos, ...grupo.usuarioIds]);
      const actuales = await this.prisma.client.eventoParticipante.findMany({
        where: { eventoId: id },
        select: { usuarioId: true },
      });
      const actualesIds = actuales.map((p) => p.usuarioId);
      nuevos = deseados.filter((x) => !actualesIds.includes(x));
      const quitar = actualesIds.filter(
        (x) => x !== evento.creadoPorId && x !== u.id && !deseados.includes(x),
      );
      await this.prisma.client.$transaction([
        ...(quitar.length
          ? [
              this.prisma.client.eventoParticipante.deleteMany({
                where: { eventoId: id, usuarioId: { in: quitar } },
              }),
            ]
          : []),
        ...(nuevos.length
          ? [
              this.prisma.client.eventoParticipante.createMany({
                data: nuevos.map((usuarioId) => ({ eventoId: id, usuarioId })),
              }),
            ]
          : []),
      ]);
    }

    const actualizado = Object.keys(data).length
      ? await this.prisma.client.evento.update({
          where: { id },
          data,
          include: INCLUIR_PARTICIPANTES,
        })
      : await this.prisma.client.evento.findUniqueOrThrow({
          where: { id },
          include: INCLUIR_PARTICIPANTES,
        });

    if (nuevos.length) {
      await this.notificar(u, nuevos, 'evento_invitacion', id, actualizado.titulo);
    }
    // Cualquier cambio rearma los recordatorios (horario, invitados o minutos).
    await this.recordatorios.planificar(id);
    if (cambiaHorario) {
      const avisar = actualizado.participantes
        .map((p) => p.usuarioId)
        .filter((x) => x !== u.id && !nuevos.includes(x));
      await this.notificar(u, avisar, 'evento_actualizado', id, actualizado.titulo);
    }
    await this.auditar(
      u,
      'evento.editar',
      id,
      { titulo: evento.titulo, inicia: evento.inicia },
      { titulo: actualizado.titulo, inicia: actualizado.inicia, invitadosNuevos: nuevos.length },
    );
    const ausentes = await this.ausentesEntre(
      u,
      actualizado.participantes.map((p) => p.usuarioId).filter((x) => x !== u.id),
      actualizado.inicia,
      actualizado.termina,
    );
    return { ...actualizado, sinCuenta, ausentes };
  }

  /**
   * Cancela el evento; en una serie, con `soloFecha` cancela una sola
   * ocurrencia (queda como excepcion) y la serie sigue.
   */
  async cancelar(u: UsuarioSesion, id: number, soloFecha?: string | null) {
    const evento = await this.propio(u, id);
    const participantes = await this.prisma.client.eventoParticipante.findMany({
      where: { eventoId: id },
      select: { usuarioId: true },
    });
    if (soloFecha && evento.recurrencia) {
      if (!ocurrenciaDe(evento, soloFecha)) throw new BadRequestException('La serie no cae ese dia');
      const excepciones = [...new Set([...leerExcepciones(evento.excepciones), soloFecha])];
      const actualizado = await this.prisma.client.evento.update({
        where: { id },
        data: { excepciones },
      });
      await this.recordatorios.planificar(id);
      await this.notificar(
        u,
        participantes.map((p) => p.usuarioId).filter((x) => x !== u.id),
        'evento_cancelado',
        id,
        `${evento.titulo} (${soloFecha.split('-').reverse().join('/')})`,
      );
      await this.auditar(u, 'evento.cancelar_ocurrencia', id, null, { titulo: evento.titulo, fecha: soloFecha });
      return actualizado;
    }
    const actualizado = await this.prisma.client.evento.update({
      where: { id: evento.id },
      data: { cancelado: true },
    });
    await this.recordatorios.cancelar(id);
    await this.notificar(
      u,
      participantes.map((p) => p.usuarioId).filter((x) => x !== u.id),
      'evento_cancelado',
      id,
      evento.titulo,
    );
    await this.auditar(u, 'evento.cancelar', id, { titulo: evento.titulo }, null);
    return actualizado;
  }

  /**
   * Separa una ocurrencia de su serie: nace un evento normal con los mismos
   * datos e invitados para ese dia, y la serie deja de tener esa fecha.
   * Es lo que permite "editar solo esta vez".
   */
  async separar(u: UsuarioSesion, id: number, fecha: string) {
    const evento = await this.propio(u, id);
    if (!evento.recurrencia) throw new BadRequestException('Este evento no se repite');
    const o = ocurrenciaDe(evento, fecha);
    if (!o) throw new BadRequestException('La serie no cae ese dia');
    const participantes = await this.prisma.client.eventoParticipante.findMany({
      where: { eventoId: id },
      select: { usuarioId: true, respuesta: true },
    });
    const nuevo = await this.prisma.client.evento.create({
      data: {
        empresaId: evento.empresaId,
        titulo: evento.titulo,
        descripcion: evento.descripcion,
        lugar: evento.lugar,
        tipo: evento.tipo,
        inicia: o.inicia,
        termina: o.termina,
        todoElDia: evento.todoElDia,
        areaId: evento.areaId,
        grupos: JSON.parse(JSON.stringify(evento.grupos ?? [])),
        recordatorios: evento.recordatorios,
        creadoPorId: evento.creadoPorId,
        participantes: { create: participantes.map((p) => ({ usuarioId: p.usuarioId, respuesta: p.respuesta })) },
      },
      include: INCLUIR_PARTICIPANTES,
    });
    await this.prisma.client.evento.update({
      where: { id },
      data: { excepciones: [...new Set([...leerExcepciones(evento.excepciones), fecha])] },
    });
    await this.recordatorios.planificar(id);
    await this.recordatorios.planificar(nuevo.id);
    await this.auditar(u, 'evento.separar', id, null, { titulo: evento.titulo, fecha, nuevoId: nuevo.id });
    return nuevo;
  }

  /** El invitado responde: acepta o rechaza (como en Google Calendar). */
  async responder(u: UsuarioSesion, id: number, respuesta: 'acepta' | 'rechaza') {
    const participante = await this.prisma.client.eventoParticipante.findUnique({
      where: { eventoId_usuarioId: { eventoId: id, usuarioId: u.id } },
      include: { evento: { select: { empresaId: true, cancelado: true } } },
    });
    if (!participante || participante.evento.empresaId !== u.empresaId) {
      throw new NotFoundException('No estas invitado a este evento');
    }
    if (participante.evento.cancelado) {
      throw new BadRequestException('El evento fue cancelado');
    }
    const r = await this.prisma.client.eventoParticipante.update({
      where: { eventoId_usuarioId: { eventoId: id, usuarioId: u.id } },
      data: { respuesta },
    });
    // Quien rechaza deja de recibir recordatorios; quien vuelve a aceptar, los recupera.
    await this.recordatorios.planificar(id);
    return r;
  }

  // ---------- helpers ----------

  /** Invitados validos: usuarios activos de la empresa, sin duplicar al creador. */
  private async validarInvitados(u: UsuarioSesion, ids: number[]): Promise<number[]> {
    const unicos = [...new Set(ids)].filter((x) => x !== u.id);
    if (unicos.length === 0) return [];
    const existentes = await this.prisma.client.usuario.findMany({
      where: { id: { in: unicos }, empresaId: u.empresaId, activo: true },
      select: { id: true },
    });
    if (existentes.length !== unicos.length) {
      throw new BadRequestException('Algun invitado no existe o esta inactivo');
    }
    return unicos;
  }

  /** Solo el creador (o gestion) toca un evento. */
  private async propio(u: UsuarioSesion, id: number) {
    const evento = await this.prisma.client.evento.findFirst({
      where: { id, empresaId: u.empresaId, cancelado: false },
    });
    if (!evento) throw new NotFoundException('Evento no encontrado');
    if (evento.creadoPorId !== u.id && !tiene(u, 'eventos.ajenos')) {
      throw new ForbiddenException('Este evento no es tuyo');
    }
    return evento;
  }

  /** El payload lleva el titulo y quien lo hizo para que el aviso sea claro. */
  private async notificar(
    u: UsuarioSesion,
    usuarios: number[],
    plantilla: string,
    eventoId: number,
    titulo: string,
  ): Promise<void> {
    if (usuarios.length === 0) return;
    await this.prisma.client.notificacionOutbox.createMany({
      data: usuarios.map((usuarioId) => ({
        empresaId: u.empresaId,
        canal: 'inapp' as const,
        usuarioId,
        destinatario: String(usuarioId),
        plantilla,
        payload: { eventoId, titulo, de: u.nombreCompleto || u.email },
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
        entidad: 'evento',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}

function leerExcepciones(valor: unknown): string[] {
  return (Array.isArray(valor) ? valor : []).filter((x): x is string => typeof x === 'string');
}

/** Minutos validos, sin repetir y de mayor a menor (un dia, una hora, 15 minutos...). */
function limpiarRecordatorios(minutos: number[]): number[] {
  return [...new Set(minutos.filter((m) => Number.isInteger(m) && m >= 0 && m <= 43_200))]
    .sort((a, b) => b - a)
    .slice(0, 5);
}

/** Si se invito exactamente a un area, el evento queda anotado en esa area. */
function soloArea(grupos: GrupoRef[]): number | null {
  const areas = grupos.filter((g) => g.tipo === 'area' && typeof g.areaId === 'number');
  return areas.length === 1 ? (areas[0]!.areaId as number) : null;
}

/** Normaliza el rango y valida que termine despues de empezar. */
function rango(
  inicia: string,
  termina: string,
  todoElDia: boolean,
): { inicia: Date; termina: Date } {
  const i = new Date(todoElDia ? `${inicia.slice(0, 10)}T00:00:00Z` : inicia);
  const t = new Date(todoElDia ? `${termina.slice(0, 10)}T23:59:59Z` : termina);
  if (Number.isNaN(i.getTime()) || Number.isNaN(t.getTime())) {
    throw new BadRequestException('Fechas invalidas');
  }
  if (t <= i) throw new BadRequestException('El evento tiene que terminar despues de empezar');
  return { inicia: i, termina: t };
}
