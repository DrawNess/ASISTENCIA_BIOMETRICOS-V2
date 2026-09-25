import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

/** Ventana semanal de atencion: dia 0=lunes..6=domingo, horas HH:MM. */
export interface VentanaCita {
  dia: number;
  desde: string;
  hasta: string;
}

export interface AgendaCitasInput {
  titulo: string;
  descripcion?: string | null;
  duracionMin: number;
  disponibilidad: VentanaCita[];
  activa?: boolean;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_DIAS_BUSQUEDA = 62;

/**
 * Agenda de citas (como la de Google Calendar): el duenio publica ventanas
 * semanales y una duracion, y cualquiera de la empresa reserva un hueco
 * libre. La reserva es un Evento normal para los dos.
 */
@Injectable()
export class CitasService {
  constructor(private readonly prisma: PrismaService) {}

  async crear(u: UsuarioSesion, input: AgendaCitasInput) {
    await this.exigirHabilitadas(u.empresaId);
    this.validarVentanas(input.disponibilidad);
    const agenda = await this.prisma.client.agendaCitas.create({
      data: {
        empresaId: u.empresaId,
        duenoId: u.id,
        titulo: input.titulo,
        descripcion: input.descripcion ?? null,
        duracionMin: input.duracionMin,
        disponibilidad: input.disponibilidad as object[],
        activa: input.activa ?? true,
      },
    });
    await this.auditar(u, 'cita.agenda_crear', agenda.id, null, { titulo: agenda.titulo });
    return agenda;
  }

  async editar(u: UsuarioSesion, id: number, input: Partial<AgendaCitasInput>) {
    const agenda = await this.propia(u, id);
    if (input.disponibilidad) this.validarVentanas(input.disponibilidad);
    const actualizada = await this.prisma.client.agendaCitas.update({
      where: { id: agenda.id },
      data: {
        ...(input.titulo !== undefined ? { titulo: input.titulo } : {}),
        ...(input.descripcion !== undefined ? { descripcion: input.descripcion } : {}),
        ...(input.duracionMin !== undefined ? { duracionMin: input.duracionMin } : {}),
        ...(input.disponibilidad !== undefined
          ? { disponibilidad: input.disponibilidad as object[] }
          : {}),
        ...(input.activa !== undefined ? { activa: input.activa } : {}),
      },
    });
    await this.auditar(u, 'cita.agenda_editar', id, { titulo: agenda.titulo }, {
      titulo: actualizada.titulo,
      activa: actualizada.activa,
    });
    return actualizada;
  }

  mias(u: UsuarioSesion) {
    return this.prisma.client.agendaCitas.findMany({
      where: { empresaId: u.empresaId, duenoId: u.id },
      orderBy: { id: 'asc' },
    });
  }

  /** Las agendas activas de toda la empresa, para elegir con quien agendar. */
  activas(u: UsuarioSesion) {
    return this.prisma.client.agendaCitas.findMany({
      where: { empresaId: u.empresaId, activa: true },
      include: { dueno: { select: { id: true, nombreCompleto: true, email: true } } },
      orderBy: { titulo: 'asc' },
    });
  }

  /** Huecos libres del rango: ventanas menos lo que el duenio ya tiene. */
  async disponibilidad(
    u: UsuarioSesion,
    agendaId: number,
    desde: string,
    hasta: string,
  ): Promise<Array<{ inicia: string; termina: string }>> {
    const agenda = await this.prisma.client.agendaCitas.findFirst({
      where: { id: agendaId, empresaId: u.empresaId, activa: true },
    });
    if (!agenda) throw new NotFoundException('Agenda de citas no encontrada');

    const tz = await this.timezone(u.empresaId);
    const ventanas = (agenda.disponibilidad as unknown as VentanaCita[]) ?? [];
    const dias = listaDias(desde, hasta);
    if (dias.length === 0 || dias.length > MAX_DIAS_BUSQUEDA) {
      throw new BadRequestException('Rango de fechas invalido');
    }

    // Todo lo que el duenio ya tiene agendado en el rango bloquea huecos.
    const primero = aFecha(dias[0]!, '00:00', tz);
    const ultimo = aFecha(dias[dias.length - 1]!, '23:59', tz);
    const ocupado = await this.prisma.client.evento.findMany({
      where: {
        empresaId: u.empresaId,
        cancelado: false,
        inicia: { lte: ultimo },
        termina: { gte: primero },
        OR: [{ creadoPorId: agenda.duenoId }, { participantes: { some: { usuarioId: agenda.duenoId } } }],
      },
      select: { inicia: true, termina: true },
    });

    const ahora = new Date();
    const huecos: Array<{ inicia: string; termina: string }> = [];
    for (const dia of dias) {
      const dow = diaSemana(dia);
      for (const v of ventanas.filter((x) => x.dia === dow)) {
        let inicio = aFecha(dia, v.desde, tz);
        const fin = aFecha(dia, v.hasta, tz);
        while (inicio.getTime() + agenda.duracionMin * 60_000 <= fin.getTime()) {
          const cierre = new Date(inicio.getTime() + agenda.duracionMin * 60_000);
          const choca = ocupado.some((e) => inicio < e.termina && cierre > e.inicia);
          if (inicio > ahora && !choca) {
            huecos.push({ inicia: inicio.toISOString(), termina: cierre.toISOString() });
          }
          inicio = cierre;
        }
      }
    }
    return huecos;
  }

  /** Reservar un hueco: valida que siga libre y crea el evento para ambos. */
  async reservar(u: UsuarioSesion, agendaId: number, inicia: string, notas?: string | null) {
    await this.exigirHabilitadas(u.empresaId);
    const agenda = await this.prisma.client.agendaCitas.findFirst({
      where: { id: agendaId, empresaId: u.empresaId, activa: true },
      include: { dueno: { select: { id: true, nombreCompleto: true, email: true } } },
    });
    if (!agenda) throw new NotFoundException('Agenda de citas no encontrada');
    if (agenda.duenoId === u.id) {
      throw new BadRequestException('Es tu propia agenda: no hace falta reservar');
    }

    // El hueco tiene que estar en la lista de libres de ese dia (evita carreras
    // y reservas fuera de ventana).
    const dia = inicia.slice(0, 10);
    const libres = await this.disponibilidad(u, agendaId, dia, dia);
    const hueco = libres.find((h) => h.inicia === new Date(inicia).toISOString());
    if (!hueco) throw new BadRequestException('Ese horario ya no esta libre. Elegi otro.');

    const reservante = await this.prisma.client.usuario.findUnique({
      where: { id: u.id },
      select: { nombreCompleto: true, email: true },
    });
    const evento = await this.prisma.client.evento.create({
      data: {
        empresaId: u.empresaId,
        titulo: `${agenda.titulo} — ${reservante?.nombreCompleto || reservante?.email || 'cita'}`,
        descripcion: notas ?? null,
        tipo: 'cita',
        inicia: new Date(hueco.inicia),
        termina: new Date(hueco.termina),
        todoElDia: false,
        creadoPorId: u.id,
        agendaCitasId: agenda.id,
        participantes: {
          create: [
            { usuarioId: u.id, respuesta: 'acepta' as const },
            { usuarioId: agenda.duenoId, respuesta: 'acepta' as const },
          ],
        },
      },
      include: {
        participantes: {
          include: { usuario: { select: { id: true, nombreCompleto: true, email: true } } },
        },
      },
    });

    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId: u.empresaId,
        canal: 'inapp',
        usuarioId: agenda.duenoId,
        destinatario: String(agenda.duenoId),
        plantilla: 'cita_reservada',
        payload: {
          eventoId: evento.id,
          titulo: agenda.titulo,
          de: reservante?.nombreCompleto || reservante?.email || 'Alguien',
          inicia: hueco.inicia,
        },
        estado: 'enviado',
        enviadoEn: new Date(),
      },
    });
    await this.auditar(u, 'cita.reservar', evento.id, null, {
      agenda: agenda.titulo,
      con: agenda.dueno.nombreCompleto || agenda.dueno.email,
      inicia: hueco.inicia,
    });
    return evento;
  }

  // ---------- helpers ----------

  private async propia(u: UsuarioSesion, id: number) {
    const agenda = await this.prisma.client.agendaCitas.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!agenda) throw new NotFoundException('Agenda de citas no encontrada');
    if (agenda.duenoId !== u.id && !tiene(u, 'eventos.ajenos')) {
      throw new ForbiddenException('Esta agenda de citas no es tuya');
    }
    return agenda;
  }

  private validarVentanas(ventanas: VentanaCita[]): void {
    for (const v of ventanas) {
      if (v.dia < 0 || v.dia > 6 || !HORA.test(v.desde) || !HORA.test(v.hasta)) {
        throw new BadRequestException('Ventana de atencion invalida');
      }
      if (v.hasta <= v.desde) {
        throw new BadRequestException('Cada ventana tiene que terminar despues de empezar');
      }
    }
  }

  /** Las citas se pueden apagar por empresa (Configuracion → Empresa). */
  private async exigirHabilitadas(empresaId: number): Promise<void> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: 'agenda' } },
    });
    if (((fila?.valor ?? {}) as { citas?: unknown }).citas === false) {
      throw new BadRequestException('Las citas estan apagadas en esta empresa');
    }
  }

  private async timezone(empresaId: number): Promise<string> {
    const empresa = await this.prisma.client.empresa.findUnique({
      where: { id: empresaId },
      select: { timezone: true },
    });
    return empresa?.timezone ?? 'America/La_Paz';
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'agenda_citas',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}

/** Fechas YYYY-MM-DD del rango, ambos inclusive. */
function listaDias(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  const fin = new Date(`${hasta}T12:00:00Z`);
  for (let d = new Date(`${desde}T12:00:00Z`); d <= fin; d = new Date(d.getTime() + 86_400_000)) {
    dias.push(d.toISOString().slice(0, 10));
  }
  return dias;
}

/** 0=lunes .. 6=domingo (misma convencion que los horarios). */
function diaSemana(fecha: string): number {
  return (new Date(`${fecha}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * "2026-08-24" + "09:00" en la zona de la empresa -> Date UTC.
 * El offset se resuelve por fecha (por si la zona tuviera horario de verano).
 */
function aFecha(fecha: string, hora: string, tz: string): Date {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    timeZoneName: 'longOffset',
  }).formatToParts(new Date(`${fecha}T12:00:00Z`));
  const nombre = partes.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+00:00';
  const offset = /GMT([+-]\d{2}:\d{2})/.exec(nombre)?.[1] ?? '+00:00';
  return new Date(`${fecha}T${hora}:00${offset}`);
}
