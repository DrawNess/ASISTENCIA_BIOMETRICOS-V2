import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { TareasService } from './tareas.service';
import { EventosService } from './eventos.service';
import { AgendaService } from './agenda.service';
import { AreasService } from '../config/areas.service';
import { IcsService } from './ics.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaOpcional = z.union([z.string().regex(FECHA), z.literal('')]).nullish();
const prioridad = z.enum(['baja', 'media', 'alta', 'urgente']).optional();

const crearTareaSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  descripcion: z.string().trim().max(2000).nullish(),
  prioridad,
  fechaLimite: fechaOpcional,
  asignadoId: z.number().int().positive().optional(),
  asignadosIds: z.array(z.number().int().positive()).max(50).optional(),
});

const editarTareaSchema = z.object({
  titulo: z.string().trim().min(1).max(200).optional(),
  descripcion: z.string().trim().max(2000).nullish(),
  prioridad,
  fechaLimite: fechaOpcional,
  asignadoId: z.number().int().positive().optional(),
});

const ISO_FECHA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const fechaHora = z.string().regex(ISO_FECHA_HORA, 'Fecha y hora invalidas');

const crearEventoSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  descripcion: z.string().trim().max(2000).nullish(),
  lugar: z.string().trim().max(200).nullish(),
  inicia: fechaHora,
  termina: fechaHora,
  todoElDia: z.boolean().optional(),
  participantes: z.array(z.number().int().positive()).max(200).optional(),
  grupos: z
    .array(
      z.object({
        tipo: z.enum(['equipo', 'area', 'cargo', 'empresa']),
        areaId: z.number().int().positive().nullish(),
        cargo: z.string().trim().max(120).nullish(),
      }),
    )
    .max(20)
    .optional(),
  /** Minutos antes del inicio en que se avisa (ADR-026); vacio = sin recordatorios. */
  recordatorios: z.array(z.number().int().min(0).max(43_200)).max(5).optional(),
  /** Repeticion (ADR-028): null = no se repite. */
  repetir: z
    .object({
      frecuencia: z.enum(['diaria', 'semanal', 'quincenal', 'mensual', 'mensual_dia_semana', 'anual']),
      hasta: z.string().regex(FECHA).nullish(),
    })
    .nullish(),
});

const editarEventoSchema = crearEventoSchema.partial();

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
  return r.data;
}

/** Agenda de trabajo: tareas propias y del equipo. La autorizacion fina
 *  (quien asigna a quien) vive en el servicio porque depende de AreaJefe. */
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class AgendaController {
  constructor(
    private readonly tareas: TareasService,
    private readonly eventos: EventosService,
    private readonly agenda: AgendaService,
    private readonly areas: AreasService,
    private readonly ics: IcsService,
  ) {}

  // ---------- Calendario ----------

  /** Todo lo del rango, listo para el calendario (tareas, eventos, feriados, permisos). */
  @Get('agenda')
  itemsAgenda(
    @UsuarioActual() u: UsuarioSesion,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
  ) {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido (YYYY-MM-DD)');
    }
    return this.agenda.items(u, desde, hasta);
  }

  /** Numeros del dia: tareas de hoy, vencidas, pendientes y proximos eventos. */
  @Get('agenda/resumen')
  resumenAgenda(@UsuarioActual() u: UsuarioSesion) {
    return this.agenda.resumen(u);
  }

  /** La agenda de otra persona: detalle si corresponde, "Ocupado" si no. */
  @Get('agenda/de/:usuarioId')
  agendaDe(
    @UsuarioActual() u: UsuarioSesion,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
  ) {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido (YYYY-MM-DD)');
    }
    return this.agenda.agendaDe(u, usuarioId, desde, hasta);
  }

  /** Todos los usuarios activos, para el selector de invitados. */
  @Get('agenda/usuarios')
  usuariosAgenda(@UsuarioActual() u: UsuarioSesion) {
    return this.agenda.usuarios(u);
  }

  // ---------- Eventos (simples en esta fase; invitados en la fase 3) ----------

  /** Modulos de la agenda de la empresa (citas si o no), para que la pantalla se arme igual para todos. */
  @Get('agenda/config')
  configAgenda(@UsuarioActual() u: UsuarioSesion) {
    return this.agenda.config(u.empresaId);
  }

  /** Cumpleanos de la gente cercana en el rango (capa del calendario). */
  @Get('agenda/cumpleanos')
  cumpleanos(@UsuarioActual() u: UsuarioSesion, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    if (!desde || !FECHA.test(desde) || !hasta || !FECHA.test(hasta)) {
      throw new BadRequestException('Falta el rango (desde, hasta)');
    }
    return this.agenda.cumpleanos(u, desde, hasta);
  }

  /** Aniversarios en la empresa de la gente cercana en el rango (capa del calendario). */
  @Get('agenda/aniversarios')
  aniversarios(@UsuarioActual() u: UsuarioSesion, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    if (!desde || !FECHA.test(desde) || !hasta || !FECHA.test(hasta)) {
      throw new BadRequestException('Falta el rango (desde, hasta)');
    }
    return this.agenda.aniversarios(u, desde, hasta);
  }

  /** Proximas celebraciones del Inicio: cumpleanos, aniversarios y feriados del rango. */
  @Get('agenda/celebraciones')
  celebraciones(@UsuarioActual() u: UsuarioSesion, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    if (!desde || !FECHA.test(desde) || !hasta || !FECHA.test(hasta)) {
      throw new BadRequestException('Falta el rango (desde, hasta)');
    }
    return this.agenda.celebraciones(u, desde, hasta);
  }

  /** Quien de mi gente falta cada dia del rango: permisos aprobados del equipo (capa del jefe). */
  @Get('agenda/ausencias')
  ausencias(@UsuarioActual() u: UsuarioSesion, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    if (!desde || !FECHA.test(desde) || !hasta || !FECHA.test(hasta)) {
      throw new BadRequestException('Falta el rango (desde, hasta)');
    }
    return this.agenda.ausencias(u, desde, hasta);
  }

  /** Antes de guardar: que invitados estaran de permiso en la fecha del evento. */
  @Post('eventos/ausentes')
  @HttpCode(200)
  ausentesEvento(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(crearEventoSchema.pick({ inicia: true, termina: true, todoElDia: true, participantes: true, grupos: true }), body);
    return this.eventos.ausentes(u, data);
  }

  /** Mi enlace privado para suscribir la agenda al celular (se crea la primera vez). */
  @Post('agenda/ics/enlace')
  @HttpCode(200)
  enlaceIcs(@UsuarioActual() u: UsuarioSesion) {
    return this.ics.enlace(u);
  }

  /** Enlace nuevo: el anterior deja de funcionar. */
  @Post('agenda/ics/enlace/regenerar')
  @HttpCode(200)
  regenerarIcs(@UsuarioActual() u: UsuarioSesion) {
    return this.ics.regenerar(u);
  }

  /** Grupos del organigrama a los que puedo invitar de una vez (con cuantos tienen cuenta). */
  @Get('agenda/grupos')
  gruposAgenda(@UsuarioActual() u: UsuarioSesion) {
    return this.areas.gruposDe(u.empresaId, u);
  }

  @Post('eventos')
  crearEvento(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.eventos.crear(u, parse(crearEventoSchema, body));
  }

  @Get('eventos/:id')
  detalleEvento(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.eventos.detalle(u, id);
  }

  @Post('eventos/:id/respuesta')
  @HttpCode(200)
  responderEvento(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(z.object({ respuesta: z.enum(['acepta', 'rechaza']) }), body);
    return this.eventos.responder(u, id, data.respuesta);
  }

  @Patch('eventos/:id')
  editarEvento(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.eventos.editar(u, id, parse(editarEventoSchema, body));
  }

  @Post('eventos/:id/cancelar')
  @HttpCode(200)
  cancelarEvento(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(z.object({ soloFecha: z.string().regex(FECHA).nullish() }), body ?? {});
    return this.eventos.cancelar(u, id, data.soloFecha ?? null);
  }

  /** Separa una ocurrencia de la serie para editarla sola. */
  @Post('eventos/:id/separar')
  @HttpCode(200)
  separarOcurrencia(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(z.object({ fecha: z.string().regex(FECHA) }), body);
    return this.eventos.separar(u, id, data.fecha);
  }

  @Post('tareas')
  crear(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const data = parse(crearTareaSchema, body);
    return this.tareas.crearVarias(u, { ...data, fechaLimite: data.fechaLimite || null });
  }

  @Get('tareas/mias')
  mias(@UsuarioActual() u: UsuarioSesion, @Query('estado') estado?: string) {
    return this.tareas.mias(u, estado);
  }

  @Get('tareas/equipo')
  equipo(
    @UsuarioActual() u: UsuarioSesion,
    @Query('areaId') areaId?: string,
    @Query('estado') estado?: string,
  ) {
    return this.tareas.equipo(u, areaId ? Number(areaId) : undefined, estado);
  }

  @Get('tareas/asignables')
  asignables(@UsuarioActual() u: UsuarioSesion) {
    return this.tareas.asignables(u);
  }

  @Patch('tareas/:id')
  editar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const data = parse(editarTareaSchema, body);
    return this.tareas.editar(u, id, {
      ...data,
      fechaLimite: data.fechaLimite === undefined ? undefined : data.fechaLimite || null,
    });
  }

  @Post('tareas/:id/completar')
  @HttpCode(200)
  completar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.completar(u, id);
  }

  @Post('tareas/:id/reabrir')
  @HttpCode(200)
  reabrir(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.reabrir(u, id);
  }

  @Post('tareas/:id/cancelar')
  @HttpCode(200)
  cancelar(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.cancelar(u, id);
  }

  @Post('tareas/:id/pomodoro')
  @HttpCode(200)
  pomodoro(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.tareas.pomodoro(u, id);
  }
}
