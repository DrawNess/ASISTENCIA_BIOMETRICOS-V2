import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { UsuarioSesion } from '@asistencia/shared';
import { textoDuracion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { utc as utcRfc } from './recurrencia';
import { PERMISO_VALE } from '../permisos/permiso-vale';

const DIAS_ATRAS = 60;
const DIAS_ADELANTE = 365;

/**
 * La agenda de cada usuario como calendario estandar (ADR-027): un enlace
 * privado con token que Google Calendar, el iPhone u Outlook leen solos.
 * Lleva sus eventos, sus tareas con fecha, los feriados y sus permisos
 * aprobados. Solo lectura: lo que se edita se edita en la app.
 */
@Injectable()
export class IcsService {
  constructor(private readonly prisma: PrismaService) {}

  /** La ruta privada del usuario; crea el token la primera vez. */
  async enlace(u: UsuarioSesion): Promise<{ ruta: string }> {
    let usuario = await this.prisma.client.usuario.findUnique({
      where: { id: u.id },
      select: { icsToken: true },
    });
    if (!usuario?.icsToken) {
      usuario = await this.prisma.client.usuario.update({
        where: { id: u.id },
        data: { icsToken: nuevoToken() },
        select: { icsToken: true },
      });
    }
    return { ruta: `/api/v1/agenda/ics/${usuario.icsToken}.ics` };
  }

  /** Un token nuevo: el enlace anterior deja de funcionar (si se filtro, por ejemplo). */
  async regenerar(u: UsuarioSesion): Promise<{ ruta: string }> {
    const usuario = await this.prisma.client.usuario.update({
      where: { id: u.id },
      data: { icsToken: nuevoToken() },
      select: { icsToken: true },
    });
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'usuario.ics_regenerar',
        entidad: 'usuario',
        entidadId: String(u.id),
      },
    });
    return { ruta: `/api/v1/agenda/ics/${usuario.icsToken}.ics` };
  }

  /** El calendario completo del dueno del token. */
  async calendario(token: string): Promise<string> {
    const usuario = await this.prisma.client.usuario.findFirst({
      where: { icsToken: token, activo: true },
      select: {
        id: true,
        empresaId: true,
        empleadoId: true,
        nombreCompleto: true,
        email: true,
        empresa: { select: { nombre: true, timezone: true } },
      },
    });
    if (!usuario) throw new NotFoundException('Calendario no encontrado');
    const db = this.prisma.client;
    const desde = new Date(Date.now() - DIAS_ATRAS * 86_400_000);
    const hasta = new Date(Date.now() + DIAS_ADELANTE * 86_400_000);
    const [eventos, tareas, feriados, permisos] = await Promise.all([
      db.evento.findMany({
        where: {
          empresaId: usuario.empresaId,
          cancelado: false,
          inicia: { lte: hasta },
          OR: [{ recurrencia: null, termina: { gte: desde } }, { recurrencia: { not: null } }],
          participantes: { some: { usuarioId: usuario.id, respuesta: { not: 'rechaza' } } },
        },
        select: {
          id: true,
          titulo: true,
          descripcion: true,
          lugar: true,
          inicia: true,
          termina: true,
          todoElDia: true,
          actualizado: true,
          recurrencia: true,
          excepciones: true,
          creadoPor: { select: { nombreCompleto: true, email: true } },
        },
      }),
      db.tarea.findMany({
        where: {
          empresaId: usuario.empresaId,
          asignadoId: usuario.id,
          estado: 'pendiente',
          fechaLimite: { not: null, gte: desde, lte: hasta },
        },
        select: { id: true, titulo: true, descripcion: true, fechaLimite: true, prioridad: true, actualizado: true },
      }),
      db.feriado.findMany({
        where: { empresaId: usuario.empresaId, fecha: { gte: desde, lte: hasta } },
        select: { id: true, nombre: true, fecha: true },
      }),
      usuario.empleadoId
        ? db.permiso.findMany({
            where: {
              empresaId: usuario.empresaId,
              empleadoId: usuario.empleadoId,
              estado: { in: PERMISO_VALE },
              fechaHasta: { gte: desde },
              fechaDesde: { lte: hasta },
            },
            select: { id: true, tipo: true, fechaDesde: true, fechaHasta: true, medioDia: true, mitad: true, horaDesde: true, horaHasta: true, creado: true },
          })
        : Promise.resolve([]),
    ]);

    const nombre = usuario.nombreCompleto?.trim() || usuario.email;
    const lineas: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Asistencia//Agenda//ES',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapar(`${usuario.empresa.nombre} · ${nombre}`)}`,
      `X-WR-TIMEZONE:${usuario.empresa.timezone}`,
      'X-PUBLISHED-TTL:PT1H',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    ];
    for (const e of eventos) {
      lineas.push(
        ...vevento({
          uid: `evento-${e.id}`,
          titulo: e.titulo,
          descripcion: [e.descripcion, `Organiza: ${e.creadoPor.nombreCompleto?.trim() || e.creadoPor.email}`]
            .filter(Boolean)
            .join('\n'),
          lugar: e.lugar,
          inicia: e.inicia,
          termina: e.termina,
          todoElDia: e.todoElDia,
          modificado: e.actualizado,
          // Las series las expande el calendario del telefono (RRULE + EXDATE).
          recurrencia: e.recurrencia,
          excepciones: (Array.isArray(e.excepciones) ? e.excepciones : []).filter((x): x is string => typeof x === 'string'),
        }),
      );
    }
    for (const t of tareas) {
      lineas.push(
        ...vevento({
          uid: `tarea-${t.id}`,
          titulo: `Tarea: ${t.titulo}`,
          descripcion: [t.descripcion, `Prioridad ${t.prioridad}`].filter(Boolean).join('\n'),
          inicia: t.fechaLimite!,
          termina: t.fechaLimite!,
          todoElDia: true,
          modificado: t.actualizado,
        }),
      );
    }
    for (const f of feriados) {
      lineas.push(...vevento({ uid: `feriado-${f.id}`, titulo: `Feriado: ${f.nombre}`, inicia: f.fecha, termina: f.fecha, todoElDia: true }));
    }
    for (const p of permisos) {
      lineas.push(
        ...vevento({
          uid: `permiso-${p.id}`,
          titulo: `Permiso: ${p.tipo.replace(/_/g, ' ')}${textoDuracion(p) ? ` (${textoDuracion(p)})` : ''}`,
          inicia: p.fechaDesde,
          termina: p.fechaHasta,
          todoElDia: true,
          modificado: p.creado,
        }),
      );
    }
    lineas.push('END:VCALENDAR');
    return lineas.map(plegar).join('\r\n') + '\r\n';
  }
}

function nuevoToken(): string {
  return randomBytes(24).toString('base64url');
}

interface Item {
  uid: string;
  titulo: string;
  descripcion?: string | null;
  lugar?: string | null;
  inicia: Date;
  termina: Date;
  todoElDia: boolean;
  modificado?: Date;
  recurrencia?: string | null;
  excepciones?: string[];
}

/** Un VEVENT. Los de todo el dia van como fechas (fin exclusivo); los demas en UTC. */
function vevento(i: Item): string[] {
  const salida = [
    'BEGIN:VEVENT',
    `UID:${i.uid}@asistencia`,
    `DTSTAMP:${utc(i.modificado ?? new Date())}`,
    ...(i.modificado ? [`LAST-MODIFIED:${utc(i.modificado)}`] : []),
  ];
  if (i.todoElDia) {
    const fin = new Date(i.termina.getTime() + 86_400_000);
    salida.push(`DTSTART;VALUE=DATE:${fecha(i.inicia)}`, `DTEND;VALUE=DATE:${fecha(fin)}`);
  } else {
    salida.push(`DTSTART:${utc(i.inicia)}`, `DTEND:${utc(i.termina)}`);
  }
  if (i.recurrencia) {
    salida.push(`RRULE:${i.recurrencia}`);
    for (const f of i.excepciones ?? []) {
      // La excepcion se expresa como el inicio de esa ocurrencia.
      salida.push(
        i.todoElDia
          ? `EXDATE;VALUE=DATE:${f.replace(/-/g, '')}`
          : `EXDATE:${utcRfc(new Date(`${f}T${i.inicia.toISOString().slice(11, 19)}Z`))}`,
      );
    }
  }
  salida.push(`SUMMARY:${escapar(i.titulo)}`);
  if (i.descripcion) salida.push(`DESCRIPTION:${escapar(i.descripcion)}`);
  if (i.lugar) salida.push(`LOCATION:${escapar(i.lugar)}`);
  salida.push('STATUS:CONFIRMED', 'END:VEVENT');
  return salida;
}

function utc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function fecha(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

/** RFC 5545: se escapan barra, punto y coma, coma y saltos de linea. */
function escapar(texto: string): string {
  return texto
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545: lineas de hasta 75 octetos; las siguientes empiezan con un espacio. */
function plegar(linea: string): string {
  const partes: string[] = [];
  let actual = '';
  let bytes = 0;
  for (const ch of linea) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > 75) {
      partes.push(actual);
      actual = ' ';
      bytes = 1;
    }
    actual += ch;
    bytes += b;
  }
  partes.push(actual);
  return partes.join('\r\n');
}
