import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface CrearEventoInput {
  titulo: string;
  descripcion?: string | null;
  lugar?: string | null;
  /** ISO con hora; si todoElDia, se toma solo la fecha. */
  inicia: string;
  termina: string;
  todoElDia?: boolean;
}

export interface EditarEventoInput {
  titulo?: string;
  descripcion?: string | null;
  lugar?: string | null;
  inicia?: string;
  termina?: string;
  todoElDia?: boolean;
}

/**
 * Eventos de agenda. En esta fase: propios y simples (el creador es el unico
 * participante). Invitados, respuestas y eventos de area llegan en la fase 3.
 */
@Injectable()
export class EventosService {
  constructor(private readonly prisma: PrismaService) {}

  async crear(u: UsuarioSesion, input: CrearEventoInput) {
    const { inicia, termina } = rango(input.inicia, input.termina, input.todoElDia ?? false);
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
        participantes: { create: [{ usuarioId: u.id, respuesta: 'acepta' }] },
      },
    });
    await this.auditar(u, 'evento.crear', evento.id, null, {
      titulo: evento.titulo,
      inicia: input.inicia,
    });
    return evento;
  }

  async editar(u: UsuarioSesion, id: number, input: EditarEventoInput) {
    const evento = await this.propio(u, id);
    const data: Record<string, unknown> = {};
    if (input.titulo !== undefined) data['titulo'] = input.titulo;
    if (input.descripcion !== undefined) data['descripcion'] = input.descripcion;
    if (input.lugar !== undefined) data['lugar'] = input.lugar;
    if (input.todoElDia !== undefined) data['todoElDia'] = input.todoElDia;
    if (input.inicia !== undefined || input.termina !== undefined) {
      const { inicia, termina } = rango(
        input.inicia ?? evento.inicia.toISOString(),
        input.termina ?? evento.termina.toISOString(),
        input.todoElDia ?? evento.todoElDia,
      );
      data['inicia'] = inicia;
      data['termina'] = termina;
    }
    if (Object.keys(data).length === 0) return evento;
    const actualizado = await this.prisma.client.evento.update({ where: { id }, data });
    await this.auditar(
      u,
      'evento.editar',
      id,
      { titulo: evento.titulo, inicia: evento.inicia },
      { titulo: actualizado.titulo, inicia: actualizado.inicia },
    );
    return actualizado;
  }

  async cancelar(u: UsuarioSesion, id: number) {
    const evento = await this.propio(u, id);
    const actualizado = await this.prisma.client.evento.update({
      where: { id: evento.id },
      data: { cancelado: true },
    });
    await this.auditar(u, 'evento.cancelar', id, { titulo: evento.titulo }, null);
    return actualizado;
  }

  /** Solo el creador (o gestion) toca un evento. */
  private async propio(u: UsuarioSesion, id: number) {
    const evento = await this.prisma.client.evento.findFirst({
      where: { id, empresaId: u.empresaId, cancelado: false },
    });
    if (!evento) throw new NotFoundException('Evento no encontrado');
    if (evento.creadoPorId !== u.id && u.rol !== 'rrhh' && u.rol !== 'admin') {
      throw new ForbiddenException('Este evento no es tuyo');
    }
    return evento;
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
