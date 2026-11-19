import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { tiene, type UsuarioSesion } from '@asistencia/shared';
import { AreasService } from '../config/areas.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService, type DiaReporte, type EmpleadoReporte } from '../reportes/reportes.service';

/** Como esta cada persona en un dia (brief 7.13). */
export type EstadoPersona = 'aTiempo' | 'tarde' | 'salio' | 'sinMarcar' | 'permiso' | 'vacacion' | 'programado' | 'libre';

export interface PersonaDia {
  empleadoId: number;
  nombre: string;
  cargo: string | null;
  area: string | null;
  fotoUrl: string | null;
  /** Los tramos del turno, en HH:MM: [["08:40","13:00"],["14:00","18:30"]]. */
  turno: Array<[string, string]>;
  marcas: { entrada: string | null; salidaAlmuerzo: string | null; regreso: string | null; salida: string | null };
  estado: EstadoPersona;
  minutosRetraso: number;
  minutosTrabajados: number;
  /** Con permiso o vacacion: que tipo. */
  motivo: string | null;
}

interface Alcance {
  tipo: 'empresa' | 'equipo';
  empleadoIds?: number[];
  areaIds: number[];
}

const ROLES = ['entrada_jornada', 'salida_descanso', 'entrada_descanso', 'salida_jornada'] as const;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Equipo / Mi equipo (brief 7.13, ADR-073): la asistencia de la gente en
 * vivo, por dia y por semana. RR.HH. (reportes.ver) ve a toda la empresa;
 * un jefe, solo a su equipo segun el organigrama (como la Agenda). Todo
 * sale del motor de reportes: los mismos numeros que la web.
 */
@Injectable()
export class EquipoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
    private readonly areas: AreasService,
  ) {}

  /** A quien puede mirar: toda la empresa o su equipo; sin gente a cargo, nada. */
  private async alcance(u: UsuarioSesion): Promise<Alcance> {
    if (tiene(u, 'reportes.ver')) return { tipo: 'empresa', areaIds: [] };
    if (tiene(u, 'agenda.equipo') || tiene(u, 'permisos.aprobar')) {
      const e = await this.areas.equipoDe(u.empresaId, u.id);
      return { tipo: 'equipo', empleadoIds: e.empleadoIds, areaIds: e.areaIds };
    }
    throw new ForbiddenException('No tienes gente a cargo');
  }

  /** Los numeros de hoy para la tarjeta del Inicio. */
  async hoy(u: UsuarioSesion, dia?: string) {
    const alcance = await this.alcance(u);
    const { fecha: hoy, minutos: ahora } = await this.reloj(u.empresaId);
    const fecha = dia && FECHA.test(dia) ? dia : hoy;
    const personas = await this.personasDe(u, alcance, fecha, hoy, ahora);
    const conTurno = personas.filter((p) => p.estado !== 'libre');
    const cuenta = (e: EstadoPersona) => conTurno.filter((p) => p.estado === e).length;
    return {
      dia: fecha,
      alcance: alcance.tipo,
      total: conTurno.length,
      enOficina: cuenta('aTiempo') + cuenta('tarde'),
      aTiempo: cuenta('aTiempo') + conTurno.filter((p) => p.estado === 'salio' && p.minutosRetraso === 0).length,
      tarde: cuenta('tarde') + conTurno.filter((p) => p.estado === 'salio' && p.minutosRetraso > 0).length,
      sinMarcar: cuenta('sinMarcar'),
      ausentes: cuenta('permiso') + cuenta('vacacion'),
    };
  }

  /** Un dia, persona por persona, agrupado por area (En vivo y Por dia). */
  async asistencia(u: UsuarioSesion, fecha: string) {
    if (!FECHA.test(fecha)) throw new BadRequestException('Fecha invalida (YYYY-MM-DD)');
    const alcance = await this.alcance(u);
    const { fecha: hoy, minutos: ahora } = await this.reloj(u.empresaId);
    const personas = await this.personasDe(u, alcance, fecha, hoy, ahora);
    const conTurno = personas.filter((p) => p.estado !== 'libre');
    const cuenta = (e: EstadoPersona) => conTurno.filter((p) => p.estado === e).length;
    return {
      fecha,
      hoy,
      ahora: `${String(Math.floor(ahora / 60)).padStart(2, '0')}:${String(ahora % 60).padStart(2, '0')}`,
      alcance: alcance.tipo,
      etiqueta: await this.etiqueta(u.empresaId, alcance, personas.length),
      resumen: {
        conTurno: conTurno.length,
        marcaron: conTurno.filter((p) => p.marcas.entrada !== null).length,
        tarde: conTurno.filter((p) => p.minutosRetraso > 0).length,
        sinMarcar: cuenta('sinMarcar'),
        ausentes: cuenta('permiso') + cuenta('vacacion'),
        minutosTrabajados: conTurno.reduce((s, p) => s + p.minutosTrabajados, 0),
      },
      areas: agruparPorArea(personas),
    };
  }

  /** La semana (lunes a domingo) que contiene `desde`: la llegada de cada persona por dia. */
  async semana(u: UsuarioSesion, desde: string) {
    if (!FECHA.test(desde)) throw new BadRequestException('Fecha invalida (YYYY-MM-DD)');
    const alcance = await this.alcance(u);
    const { fecha: hoy, minutos: ahora } = await this.reloj(u.empresaId);
    const d0 = new Date(`${desde}T12:00:00Z`);
    const lunes = new Date(d0.getTime() - ((d0.getUTCDay() + 6) % 7) * 86_400_000);
    const dias = Array.from({ length: 7 }, (_, i) => new Date(lunes.getTime() + i * 86_400_000).toISOString().slice(0, 10));
    const empleados = await this.reportes.construir(u.empresaId, dias[0]!, dias[6]!, {
      ...(alcance.empleadoIds ? { empleadoIds: alcance.empleadoIds } : {}),
    });
    const cargos = await this.cargos(empleados.map((e) => e.empleadoId));
    const personas = empleados.map((e) => ({
      empleadoId: e.empleadoId,
      nombre: e.nombre,
      cargo: cargos.get(e.empleadoId) ?? null,
      area: e.area,
      fotoUrl: e.fotoUrl,
      dias: dias.map((f) => {
        const d = e.dias.find((x) => x.fecha === f);
        if (!d) return { fecha: f, llegada: null, estado: 'libre' as EstadoPersona, minutosRetraso: 0 };
        const p = personaDe(e, d, f, hoy, ahora, null);
        return { fecha: f, llegada: p.marcas.entrada, estado: p.estado, minutosRetraso: p.minutosRetraso, entradaEsperada: p.turno[0]?.[0] ?? null };
      }),
    }));
    return {
      desde: dias[0],
      hasta: dias[6],
      hoy,
      dias,
      etiqueta: await this.etiqueta(u.empresaId, alcance, personas.length),
      areas: agruparPorArea(personas),
    };
  }

  /** "Recuerda marcar": un aviso en la campana de la persona (no hay push, ADR-066). */
  async recordar(u: UsuarioSesion, empleadoId: number) {
    const alcance = await this.alcance(u);
    if (alcance.empleadoIds && !alcance.empleadoIds.includes(empleadoId)) throw new ForbiddenException('No es de tu equipo');
    const emp = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { nombre: true, usuario: { select: { id: true } } },
    });
    if (!emp) throw new BadRequestException('No existe esa persona');
    if (!emp.usuario) throw new BadRequestException(`${emp.nombre} no tiene cuenta: no le puede llegar el aviso`);
    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId: u.empresaId,
        canal: 'inapp',
        usuarioId: emp.usuario.id,
        destinatario: String(emp.usuario.id),
        plantilla: 'recordar_marcar',
        payload: { de: u.nombreCompleto || u.email },
        estado: 'enviado',
        enviadoEn: new Date(),
      },
    });
    return { ok: true };
  }

  // ---------- por dentro ----------

  private async personasDe(u: UsuarioSesion, alcance: Alcance, fecha: string, hoy: string, ahora: number): Promise<PersonaDia[]> {
    const empleados = await this.reportes.construir(u.empresaId, fecha, fecha, {
      ...(alcance.empleadoIds ? { empleadoIds: alcance.empleadoIds } : {}),
    });
    const cargos = await this.cargos(empleados.map((e) => e.empleadoId));
    return empleados.map((e) => {
      const d = e.dias.find((x) => x.fecha === fecha);
      return personaDe(e, d, fecha, hoy, ahora, cargos.get(e.empleadoId) ?? null);
    });
  }

  private async cargos(ids: number[]): Promise<Map<number, string | null>> {
    if (ids.length === 0) return new Map();
    const fichas = await this.prisma.client.empleadoFicha.findMany({ where: { empleadoId: { in: ids } }, select: { empleadoId: true, cargo: true } });
    return new Map(fichas.map((f) => [f.empleadoId, f.cargo]));
  }

  private async etiqueta(empresaId: number, alcance: Alcance, n: number): Promise<string> {
    const personas = `${n} ${n === 1 ? 'persona' : 'personas'}`;
    if (alcance.tipo === 'empresa') return `Toda la empresa · ${personas}`;
    const areas = await this.prisma.client.area.findMany({ where: { empresaId, id: { in: alcance.areaIds } }, select: { nombre: true }, orderBy: { nombre: 'asc' } });
    const nombre = areas.length === 0 ? 'Mi equipo' : areas.length <= 2 ? areas.map((a) => a.nombre).join(' y ') : 'Mi equipo';
    return `${nombre} · ${personas}`;
  }

  /** La fecha y la hora (minutos desde medianoche) de ahora en la zona de la empresa. */
  private async reloj(empresaId: number): Promise<{ fecha: string; minutos: number }> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    const zona = e?.timezone ?? 'America/La_Paz';
    const partes = new Intl.DateTimeFormat('en-CA', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date());
    const v = (t: string) => partes.find((x) => x.type === t)?.value ?? '00';
    return { fecha: `${v('year')}-${v('month')}-${v('day')}`, minutos: Number(v('hour')) * 60 + Number(v('minute')) };
  }
}

/** Una persona en un dia: turno, marcas, estado y lo trabajado (si es hoy, hasta ahora). */
function personaDe(e: EmpleadoReporte, d: DiaReporte | undefined, fecha: string, hoy: string, ahora: number, cargo: string | null): PersonaDia {
  const asig = new Map((d?.asignaciones ?? []).map((a) => [a.rol, a]));
  const hhmm = (s: string | null | undefined) => (s ? s.slice(0, 5) : null);
  const marcas = {
    entrada: hhmm(asig.get('entrada_jornada')?.marca),
    salidaAlmuerzo: hhmm(asig.get('salida_descanso')?.marca),
    regreso: hhmm(asig.get('entrada_descanso')?.marca),
    salida: hhmm(asig.get('salida_jornada')?.marca),
  };
  const turno: Array<[string, string]> = [];
  const ent = hhmm(asig.get('entrada_jornada')?.esperado);
  const sd = hhmm(asig.get('salida_descanso')?.esperado);
  const ed = hhmm(asig.get('entrada_descanso')?.esperado);
  const sal = hhmm(asig.get('salida_jornada')?.esperado);
  if (ent && sal) {
    if (sd && ed) turno.push([ent, sd], [ed, sal]);
    else turno.push([ent, sal]);
  }
  const esHoy = fecha === hoy;
  let estado: EstadoPersona;
  let motivo: string | null = null;
  if (!d || !d.laborable || d.feriadoNombre) estado = 'libre';
  else if (d.permiso) {
    estado = d.permisoTipo === 'vacacion' || d.permisoTipo === 'a_cuenta_vacacion' ? 'vacacion' : 'permiso';
    motivo = etiquetaPermiso(d.permisoTipo);
  } else if (d.permisoParcial && esHoy && ahora >= minutosDe(d.permisoParcial.desde) && ahora < minutosDe(d.permisoParcial.hasta)) {
    // Medio dia o permiso por horas (ADR-096): solo mientras dura; antes y despues, el dia normal.
    estado = d.permisoTipo === 'vacacion' || d.permisoTipo === 'a_cuenta_vacacion' ? 'vacacion' : 'permiso';
    motivo = `${etiquetaPermiso(d.permisoTipo)} hasta las ${d.permisoParcial.hasta}`;
  } else if (marcas.entrada) estado = marcas.salida ? 'salio' : d.retrasoMin > 0 ? 'tarde' : 'aTiempo';
  else if (fecha > hoy || (esHoy && ent !== null && ahora < minutosDe(ent))) estado = 'programado';
  else estado = 'sinMarcar';

  // Lo trabajado: los tramos marcados; el que sigue abierto, hasta ahora (solo hoy).
  let trabajado = 0;
  const pares: Array<[string | null, string | null]> = [[marcas.entrada, marcas.salidaAlmuerzo], [marcas.regreso, marcas.salida]];
  if (marcas.entrada && !marcas.salidaAlmuerzo && !marcas.regreso) pares[0] = [marcas.entrada, marcas.salida];
  for (const [a, b] of pares) {
    if (!a) continue;
    const fin = b ? minutosDe(b) : esHoy ? ahora : null;
    if (fin !== null && fin > minutosDe(a)) trabajado += fin - minutosDe(a);
  }
  return {
    empleadoId: e.empleadoId,
    nombre: e.nombre,
    cargo,
    area: e.area,
    fotoUrl: e.fotoUrl,
    turno,
    marcas,
    estado,
    minutosRetraso: d?.retrasoMin ?? 0,
    minutosTrabajados: trabajado,
    motivo,
  };
}

function agruparPorArea<T extends { area: string | null }>(personas: T[]): Array<{ nombre: string; personas: T[] }> {
  const grupos = new Map<string, T[]>();
  for (const p of personas) {
    const k = p.area ?? 'Sin área';
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(p);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => (a === 'Sin área' ? 1 : b === 'Sin área' ? -1 : a.localeCompare(b, 'es')))
    .map(([nombre, lista]) => ({ nombre, personas: lista.sort((x, y) => (x as unknown as { nombre: string }).nombre.localeCompare((y as unknown as { nombre: string }).nombre, 'es')) }));
}

function minutosDe(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function etiquetaPermiso(tipo: string | null): string {
  switch (tipo) {
    case 'vacacion':
      return 'Vacación';
    case 'a_cuenta_vacacion':
      return 'A cuenta de vacación';
    case 'licencia_medica':
      return 'Licencia médica';
    case 'permiso_goce':
      return 'Permiso con goce';
    case 'permiso_sin_goce':
      return 'Permiso sin goce';
    case 'compensacion':
      return 'Compensación';
    case 'cumpleanos':
      return 'Medio día de cumpleaños';
    default:
      return 'Permiso';
  }
}
