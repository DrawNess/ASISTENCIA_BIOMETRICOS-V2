import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { exigirAjustesEnLaApp, vistaAjustesPersona } from '../integraciones/ajustes-copia';

export interface BloqueInput {
  horaInicio: string;
  horaFin: string;
}
export interface TurnoInput {
  nombre: string;
  bloques: BloqueInput[];
}
export interface HorarioInput {
  nombre: string;
  /** turno por dia de semana (0=lunes..6=domingo); null = descanso */
  dias: Array<{ diaSemana: number; turnoId: number | null }>;
}
export interface PatronInput {
  nombre: string;
  /** turnoId por indice del ciclo (null = descanso) */
  dias: Array<{ turnoId: number | null }>;
}
/** Un dia del grid estilo V1: horas directas en vez de turno. */
export interface HorarioGridDiaInput {
  diaSemana: number;
  laborable: boolean;
  entrada?: string | null;
  salidaAlmuerzo?: string | null;
  entradaAlmuerzo?: string | null;
  salida?: string | null;
}
export interface HorarioGridInput {
  nombre: string;
  dias: HorarioGridDiaInput[];
}
export interface AsignacionInput {
  empleadoId: number;
  desde: string;
  horarioId?: number | null;
  patronId?: number | null;
  patronAncla?: string | null;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Un bloque de turno no dura mas que una jornada larga (nocturnos incluidos). */
const MAX_BLOQUE_MIN = 14 * 60;
function aMinutos(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

@Injectable()
export class HorariosService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- Turnos ----------

  turnos(empresaId: number) {
    return this.prisma.client.turno.findMany({
      where: { empresaId },
      include: {
        bloques: { orderBy: { orden: 'asc' } },
        _count: { select: { horarioDias: true, patronDias: true } },
      },
      orderBy: { nombre: 'asc' },
    });
  }

  async crearTurno(u: UsuarioSesion, input: TurnoInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    this.validarBloques(input.bloques);
    const turno = await this.prisma.client.turno.create({
      data: {
        empresaId: u.empresaId,
        nombre: input.nombre,
        bloques: {
          create: input.bloques.map((b, i) => ({
            orden: i + 1,
            horaInicio: b.horaInicio,
            horaFin: b.horaFin,
          })),
        },
      },
      include: { bloques: true },
    });
    await this.auditar(u, 'turno.crear', 'turno', turno.id, null, turno);
    return turno;
  }

  async editarTurno(u: UsuarioSesion, id: number, input: TurnoInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    this.validarBloques(input.bloques);
    const previo = await this.prisma.client.turno.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    // reemplaza los bloques por completo (borrado + recreacion en transaccion)
    const turno = await this.prisma.client.$transaction(async (tx) => {
      await tx.turnoBloque.deleteMany({ where: { turnoId: id } });
      return tx.turno.update({
        where: { id },
        data: {
          nombre: input.nombre,
          bloques: {
            create: input.bloques.map((b, i) => ({
              orden: i + 1,
              horaInicio: b.horaInicio,
              horaFin: b.horaFin,
            })),
          },
        },
        include: { bloques: { orderBy: { orden: 'asc' } } },
      });
    });
    await this.auditar(u, 'turno.editar', 'turno', id, previo, turno);
    return turno;
  }

  async borrarTurno(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const turno = await this.prisma.client.turno.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { _count: { select: { horarioDias: true, patronDias: true, jornadas: true } } },
    });
    if (!turno) throw new NotFoundException();
    if (turno._count.horarioDias > 0 || turno._count.patronDias > 0) {
      throw new BadRequestException(
        'El turno esta en uso por un horario o patron. Quitalo de ahi primero.',
      );
    }
    await this.prisma.client.turno.delete({ where: { id } });
    await this.auditar(u, 'turno.borrar', 'turno', id, turno, null);
    return { ok: true };
  }

  // ---------- Horarios semanales ----------

  horarios(empresaId: number) {
    return this.prisma.client.horarioSemanal.findMany({
      where: { empresaId },
      include: {
        dias: {
          include: {
            turno: {
              select: {
                id: true,
                nombre: true,
                bloques: {
                  orderBy: { orden: 'asc' },
                  select: { horaInicio: true, horaFin: true },
                },
              },
            },
          },
        },
        _count: { select: { empleadoHorarios: true, sucursales: true, dispositivos: true } },
      },
      orderBy: [{ esDefault: 'desc' }, { nombre: 'asc' }],
    });
  }

  async crearHorario(u: UsuarioSesion, input: HorarioInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    await this.validarTurnosDeDias(
      u.empresaId,
      input.dias.map((d) => d.turnoId),
    );
    const horario = await this.prisma.client.horarioSemanal.create({
      data: {
        empresaId: u.empresaId,
        nombre: input.nombre,
        dias: { create: this.diasCompletos(input.dias) },
      },
      include: { dias: true },
    });
    await this.auditar(u, 'horario.crear', 'horario_semanal', horario.id, null, {
      nombre: input.nombre,
    });
    return horario;
  }

  async editarHorario(u: UsuarioSesion, id: number, input: HorarioInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const previo = await this.prisma.client.horarioSemanal.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    await this.validarTurnosDeDias(
      u.empresaId,
      input.dias.map((d) => d.turnoId),
    );
    const horario = await this.prisma.client.$transaction(async (tx) => {
      await tx.horarioSemanalDia.deleteMany({ where: { horarioId: id } });
      return tx.horarioSemanal.update({
        where: { id },
        data: { nombre: input.nombre, dias: { create: this.diasCompletos(input.dias) } },
        include: { dias: true },
      });
    });
    await this.auditar(u, 'horario.editar', 'horario_semanal', id, previo, {
      nombre: input.nombre,
    });
    return horario;
  }

  /**
   * Guarda un horario semanal desde el grid estilo V1 (horas directas por dia).
   * Crea o reutiliza turnos automaticamente segun las horas de cada dia,
   * asi el usuario nunca tiene que armar turnos a mano.
   */
  async guardarGrid(u: UsuarioSesion, id: number | null, input: HorarioGridInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const existentes = await this.prisma.client.turno.findMany({
      where: { empresaId: u.empresaId },
      include: { bloques: { orderBy: { orden: 'asc' } } },
    });
    const dias: Array<{ diaSemana: number; turnoId: number | null }> = [];
    for (const d of input.dias) {
      const bloques = this.bloquesDeGrid(d);
      if (bloques.length === 0) {
        dias.push({ diaSemana: d.diaSemana, turnoId: null });
        continue;
      }
      let turno = existentes.find((t) => this.mismosBloques(t.bloques, bloques));
      if (!turno) {
        const nuevo = await this.crearTurno(u, { nombre: this.nombreTurno(bloques), bloques });
        nuevo.bloques.sort((a, b) => a.orden - b.orden);
        existentes.push(nuevo);
        turno = nuevo;
      }
      dias.push({ diaSemana: d.diaSemana, turnoId: turno.id });
    }
    return id == null
      ? this.crearHorario(u, { nombre: input.nombre, dias })
      : this.editarHorario(u, id, { nombre: input.nombre, dias });
  }

  async marcarDefault(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const horario = await this.prisma.client.horarioSemanal.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!horario) throw new NotFoundException();
    await this.prisma.client.$transaction([
      this.prisma.client.horarioSemanal.updateMany({
        where: { empresaId: u.empresaId, esDefault: true },
        data: { esDefault: false },
      }),
      this.prisma.client.horarioSemanal.update({ where: { id }, data: { esDefault: true } }),
    ]);
    await this.auditar(u, 'horario.default', 'horario_semanal', id, null, null);
    return { ok: true };
  }

  async borrarHorario(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const horario = await this.prisma.client.horarioSemanal.findFirst({
      where: { id, empresaId: u.empresaId },
      include: {
        _count: { select: { empleadoHorarios: true, sucursales: true, dispositivos: true } },
      },
    });
    if (!horario) throw new NotFoundException();
    if (horario.esDefault)
      throw new BadRequestException('No se puede borrar el horario por defecto');
    const u1 = horario._count;
    if (u1.empleadoHorarios > 0 || u1.sucursales > 0 || u1.dispositivos > 0) {
      throw new BadRequestException('El horario esta asignado a empleados, sucursales o equipos.');
    }
    await this.prisma.client.horarioSemanal.delete({ where: { id } });
    await this.auditar(u, 'horario.borrar', 'horario_semanal', id, horario, null);
    return { ok: true };
  }

  // ---------- Patrones rotativos ----------

  patrones(empresaId: number) {
    return this.prisma.client.patronRotativo.findMany({
      where: { empresaId },
      include: {
        dias: {
          orderBy: { indice: 'asc' },
          include: { turno: { select: { id: true, nombre: true } } },
        },
        _count: { select: { empleadoHorarios: true } },
      },
      orderBy: { nombre: 'asc' },
    });
  }

  async crearPatron(u: UsuarioSesion, input: PatronInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    if (input.dias.length < 1) throw new BadRequestException('El patron necesita al menos un dia');
    await this.validarTurnosDeDias(
      u.empresaId,
      input.dias.map((d) => d.turnoId),
    );
    const patron = await this.prisma.client.patronRotativo.create({
      data: {
        empresaId: u.empresaId,
        nombre: input.nombre,
        largoDias: input.dias.length,
        dias: { create: input.dias.map((d, i) => ({ indice: i, turnoId: d.turnoId })) },
      },
      include: { dias: true },
    });
    await this.auditar(u, 'patron.crear', 'patron_rotativo', patron.id, null, {
      nombre: input.nombre,
    });
    return patron;
  }

  async editarPatron(u: UsuarioSesion, id: number, input: PatronInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const previo = await this.prisma.client.patronRotativo.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    await this.validarTurnosDeDias(
      u.empresaId,
      input.dias.map((d) => d.turnoId),
    );
    const patron = await this.prisma.client.$transaction(async (tx) => {
      await tx.patronRotativoDia.deleteMany({ where: { patronId: id } });
      return tx.patronRotativo.update({
        where: { id },
        data: {
          nombre: input.nombre,
          largoDias: input.dias.length,
          dias: { create: input.dias.map((d, i) => ({ indice: i, turnoId: d.turnoId })) },
        },
        include: { dias: true },
      });
    });
    await this.auditar(u, 'patron.editar', 'patron_rotativo', id, previo, { nombre: input.nombre });
    return patron;
  }

  async borrarPatron(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los turnos y los horarios');
    const patron = await this.prisma.client.patronRotativo.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { _count: { select: { empleadoHorarios: true } } },
    });
    if (!patron) throw new NotFoundException();
    if (patron._count.empleadoHorarios > 0) {
      throw new BadRequestException('El patron esta asignado a empleados.');
    }
    await this.prisma.client.patronRotativo.delete({ where: { id } });
    await this.auditar(u, 'patron.borrar', 'patron_rotativo', id, patron, null);
    return { ok: true };
  }

  // ---------- Asignacion por empleado ----------

  /** El horario de la persona segun el ERP (ADR-116): sus tramos, si es de confianza y su banco de horas. */
  delErp(empresaId: number, empleadoId: number) {
    return vistaAjustesPersona(this.prisma, empresaId, empleadoId);
  }

  asignaciones(empresaId: number, empleadoId: number) {
    return this.prisma.client.empleadoHorario.findMany({
      where: { empleadoId, empleado: { empresaId } },
      include: {
        horario: { select: { id: true, nombre: true } },
        patron: { select: { id: true, nombre: true } },
      },
      orderBy: { desde: 'desc' },
    });
  }

  async asignar(u: UsuarioSesion, input: AsignacionInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los horarios de cada persona');
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: input.empleadoId, empresaId: u.empresaId },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    const tieneHorario = input.horarioId != null;
    const tienePatron = input.patronId != null;
    if (tieneHorario === tienePatron) {
      throw new BadRequestException('Elige un horario semanal O un patron rotativo (uno solo)');
    }
    if (tienePatron && !input.patronAncla) {
      throw new BadRequestException('El patron rotativo necesita una fecha de inicio (ancla)');
    }
    await this.prisma.exigirDeLaEmpresa(u.empresaId, {
      horarioSemanalId: input.horarioId,
      patronId: input.patronId,
    });

    const desde = new Date(`${input.desde}T00:00:00Z`);
    // cierra la asignacion vigente anterior el dia antes de "desde"
    const vigente = await this.prisma.client.empleadoHorario.findFirst({
      where: { empleadoId: input.empleadoId, hasta: null },
      orderBy: { desde: 'desc' },
    });
    const asignacion = await this.prisma.client.$transaction(async (tx) => {
      if (vigente && vigente.desde < desde) {
        const hasta = new Date(desde);
        hasta.setUTCDate(hasta.getUTCDate() - 1);
        await tx.empleadoHorario.update({ where: { id: vigente.id }, data: { hasta } });
      } else if (vigente) {
        await tx.empleadoHorario.delete({ where: { id: vigente.id } });
      }
      return tx.empleadoHorario.create({
        data: {
          empleadoId: input.empleadoId,
          desde,
          horarioId: tieneHorario ? input.horarioId : null,
          patronId: tienePatron ? input.patronId : null,
          patronAncla: input.patronAncla ? new Date(`${input.patronAncla}T00:00:00Z`) : null,
        },
        include: {
          horario: { select: { id: true, nombre: true } },
          patron: { select: { id: true, nombre: true } },
        },
      });
    });
    await this.auditar(u, 'empleado.asignar_horario', 'empleado', input.empleadoId, null, {
      horarioId: input.horarioId,
      patronId: input.patronId,
      desde: input.desde,
    });
    return asignacion;
  }

  async quitarAsignacion(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los horarios de cada persona');
    const asig = await this.prisma.client.empleadoHorario.findFirst({
      where: { id, empleado: { empresaId: u.empresaId } },
    });
    if (!asig) throw new NotFoundException();
    await this.prisma.client.empleadoHorario.delete({ where: { id } });
    await this.auditar(u, 'empleado.quitar_horario', 'empleado_horario', id, asig, null);
    return { ok: true };
  }

  // ---------- helpers ----------

  private validarBloques(bloques: BloqueInput[]): void {
    if (!bloques || bloques.length < 1)
      throw new BadRequestException('El turno necesita al menos un bloque');
    for (const b of bloques) {
      if (!HORA.test(b.horaInicio) || !HORA.test(b.horaFin)) {
        throw new BadRequestException('Horas invalidas (usa HH:MM)');
      }
      // Un bloque puede cruzar medianoche (22:00-06:00), pero no durar mas de
      // una jornada: '01:30-18:30' (typo de 13:30) son 17 h y el motor lo
      // lee como madrugada del dia siguiente — la ficha queda sin tarde ni horas
      const dur = (aMinutos(b.horaFin) - aMinutos(b.horaInicio) + 1440) % 1440;
      if (dur === 0) {
        throw new BadRequestException(`Bloque ${b.horaInicio}-${b.horaFin}: inicio y fin iguales`);
      }
      if (dur > MAX_BLOQUE_MIN) {
        throw new BadRequestException(
          `Bloque ${b.horaInicio}-${b.horaFin} dura ${Math.floor(dur / 60)} h: revisa las horas (¿AM/PM?)`,
        );
      }
    }
  }

  private async validarTurnosDeDias(
    empresaId: number,
    turnoIds: Array<number | null>,
  ): Promise<void> {
    const ids = [...new Set(turnoIds.filter((t): t is number => t != null))];
    if (ids.length === 0) return;
    const encontrados = await this.prisma.client.turno.count({
      where: { id: { in: ids }, empresaId },
    });
    if (encontrados !== ids.length) throw new BadRequestException('Algun turno no existe');
  }

  /** Completa los 7 dias (0..6); los que falten quedan como descanso (turnoId null). */
  private diasCompletos(dias: Array<{ diaSemana: number; turnoId: number | null }>) {
    const map = new Map(dias.map((d) => [d.diaSemana, d.turnoId]));
    return [0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({
      diaSemana,
      turnoId: map.get(diaSemana) ?? null,
    }));
  }

  /** Convierte un dia del grid (horas directas) en bloques de turno. [] = descanso. */
  private bloquesDeGrid(d: HorarioGridDiaInput): BloqueInput[] {
    if (!d.laborable) return [];
    const ent = (d.entrada ?? '').trim();
    const sal = (d.salida ?? '').trim();
    if (!HORA.test(ent) || !HORA.test(sal)) {
      throw new BadRequestException(
        `${this.nombreDia(d.diaSemana)}: falta la hora de entrada o salida`,
      );
    }
    const sa = (d.salidaAlmuerzo ?? '').trim();
    const ea = (d.entradaAlmuerzo ?? '').trim();
    const conSalida = HORA.test(sa);
    const conRegreso = HORA.test(ea);
    if (conSalida !== conRegreso) {
      throw new BadRequestException(
        `${this.nombreDia(d.diaSemana)}: el almuerzo necesita salida y regreso (o deja ambas vacias para jornada corrida)`,
      );
    }
    return conSalida && conRegreso
      ? [
          { horaInicio: ent, horaFin: sa },
          { horaInicio: ea, horaFin: sal },
        ]
      : [{ horaInicio: ent, horaFin: sal }];
  }

  private mismosBloques(
    a: Array<{ horaInicio: string; horaFin: string }>,
    b: BloqueInput[],
  ): boolean {
    return (
      a.length === b.length &&
      a.every((x, i) => x.horaInicio === b[i]!.horaInicio && x.horaFin === b[i]!.horaFin)
    );
  }

  /** Nombre autogenerado del turno segun sus horas: "08:00-12:30 · 14:00-18:30". */
  private nombreTurno(bloques: BloqueInput[]): string {
    return bloques.map((b) => `${b.horaInicio}-${b.horaFin}`).join(' · ');
  }

  private nombreDia(d: number): string {
    return (
      ['Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado', 'Domingo'][d] ?? `Dia ${d}`
    );
  }

  private auditar(
    u: UsuarioSesion,
    accion: string,
    entidad: string,
    id: number,
    antes: unknown,
    despues: unknown,
  ) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad,
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}
