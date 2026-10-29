import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService, type EmpleadoReporte } from '../reportes/reportes.service';

interface KpiDia {
  presentes: number;
  sinMarcar: number;
  conPermiso: number;
  ausentes: number;
  retrasos: number;
  minutosRetraso: number;
}

type FilaSucursal = MetricasDashboard['porSucursal'][number];
type FilaArea = MetricasDashboard['porArea'][number];

export interface MetricasDashboard {
  dia: string;
  hoy: KpiDia & { horasExtra: number };
  ayer: KpiDia;
  porSucursal: Array<{
    sucursal: string;
    color: string | null;
    presentes: number;
    laborables: number;
    retrasos: number;
    minutosRetraso: number;
    equiposOnline: number;
    equiposTotal: number;
  }>;
  porArea: Array<{
    area: string;
    color: string | null;
    presentes: number;
    laborables: number;
    retrasos: number;
    minutosRetraso: number;
  }>;
  tendencia: Array<{
    fecha: string;
    minutosRetraso: number;
    ausentes: number;
    presentes: number;
    puntuales: number;
  }>;
  llegadasPorHora: Array<{ hora: number; cantidad: number }>;
  ranking: {
    masRetraso: Array<{ nombre: string; sucursal: string; fotoUrl: string | null; minutos: number }>;
    masPuntuales: Array<{ nombre: string; sucursal: string; fotoUrl: string | null; diasPuntual: number }>;
  };
  horas: { trabajadas: number; esperadas: number; extras: number };
  dispositivos: Array<{ id: number; nombre: string; sucursal: string }>;
  // Bloques accionables (Ronda 2)
  sinMarcarHoy: Array<{ nombre: string; sucursal: string; area: string | null; fotoUrl: string | null }>;
  /**
   * Quienes trabajan hoy, segun donde marcaron la entrada: en un biometrico de
   * su sucursal, en uno de otra sucursal, fuera de la oficina (app de
   * vendedores, origen movil) o cargada a mano por RRHH.
   */
  trabajandoHoy: {
    enSuOficina: PersonaTrabajando[];
    enOtraSucursal: PersonaTrabajando[];
    fueraDeOficina: PersonaTrabajando[];
    aMano: PersonaTrabajando[];
  };
  /** Quienes llegaron tarde hoy y cuanto (para el Inicio del jefe). */
  retrasosHoy: Array<{ nombre: string; sucursal: string; minutos: number }>;
  permisosPendientes: number;
  equiposAlerta: Array<{
    nombre: string;
    sucursal: string;
    estado: string;
    offsetS: number | null;
    ultimaVez: string | null;
  }>;
}

/** Lo de hoy para el Inicio de un jefe: el dia solo, sin los 14 dias del dashboard. */
export type HoyDashboard = Pick<MetricasDashboard, 'dia' | 'hoy' | 'sinMarcarHoy' | 'trabajandoHoy' | 'retrasosHoy'>;

export interface PersonaTrabajando {
  nombre: string;
  /** Su sucursal (la de su ficha). */
  sucursal: string;
  /** Donde marco la entrada (codigo de sucursal del equipo), si fue en un biometrico. */
  marcoEn: string | null;
  /** Hora de la entrada (HH:MM). */
  entrada: string | null;
  fotoUrl: string | null;
}

/** Metricas agregadas para los dashboards (KPIs, tendencia, rankings, por grupo). */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
  ) {}

  async metricas(
    empresaId: number,
    dia: string,
    sucursalId?: number,
    dispositivoId?: number,
  ): Promise<MetricasDashboard> {
    const desde = restarDias(dia, 13);
    const ayerFecha = restarDias(dia, 1);
    const empleados = await this.reportes.construir(empresaId, desde, dia, {
      sucursalId,
      dispositivoId,
    });

    const equipos = await this.prisma.client.dispositivo.groupBy({
      by: ['sucursalId', 'estado'],
      where: {
        empresaId,
        ...(sucursalId ? { sucursalId } : {}),
        ...(dispositivoId ? { id: dispositivoId } : {}),
      },
      _count: true,
    });
    // Lista completa de equipos para el dropdown del filtro (no se filtra)
    const listaDispositivos = await this.prisma.client.dispositivo.findMany({
      where: { empresaId },
      select: { id: true, alias: true, sn: true, sucursal: { select: { codigo: true } } },
      orderBy: { id: 'asc' },
    });
    const sucursales = await this.prisma.client.sucursal.findMany({
      where: { empresaId, ...(sucursalId ? { id: sucursalId } : {}) },
      select: { id: true, codigo: true, color: true },
    });
    const sucById = new Map(sucursales.map((s) => [s.codigo, s]));

    const hoy = {
      presentes: 0,
      sinMarcar: 0,
      conPermiso: 0,
      ausentes: 0,
      retrasos: 0,
      minutosRetraso: 0,
      horasExtra: 0,
    };
    const ayer: KpiDia = {
      presentes: 0,
      sinMarcar: 0,
      conPermiso: 0,
      ausentes: 0,
      retrasos: 0,
      minutosRetraso: 0,
    };
    const porSuc = new Map<string, FilaSucursal>();
    const porArea = new Map<string, FilaArea>();
    const tendencia = new Map<
      string,
      { minutosRetraso: number; ausentes: number; presentes: number; puntuales: number }
    >();
    const llegadas = new Array<number>(24).fill(0);
    const ranking = new Map<
      number,
      { nombre: string; sucursal: string; fotoUrl: string | null; minutos: number; diasPuntual: number }
    >();
    const horas = { trabajadas: 0, esperadas: 0, extras: 0 };
    const sinMarcarHoy: MetricasDashboard['sinMarcarHoy'] = [];
    const presentesHoy: Array<Omit<PersonaTrabajando, 'marcoEn'> & { empleadoId: number }> = [];
    const retrasosHoy: MetricasDashboard['retrasosHoy'] = [];

    for (const emp of empleados) {
      const suc = ensureSuc(porSuc, emp, sucById);
      const rk = ranking.get(emp.empleadoId) ?? {
        nombre: emp.nombre,
        sucursal: emp.sucursal,
        fotoUrl: emp.fotoUrl ?? null,
        minutos: 0,
        diasPuntual: 0,
      };
      for (const d of emp.dias) {
        const tieneEntrada = d.asignaciones.some((a) => a.rol === 'entrada_jornada' && a.marca);
        const presente = d.laborable && tieneEntrada;

        // Tendencia (14 dias)
        const t = tendencia.get(d.fecha) ?? {
          minutosRetraso: 0,
          ausentes: 0,
          presentes: 0,
          puntuales: 0,
        };
        t.minutosRetraso += d.retrasoMin;
        if (presente) {
          t.presentes += 1;
          if (d.retrasoMin === 0) t.puntuales += 1;
        }
        if (d.laborable && !tieneEntrada && !d.permiso) t.ausentes += 1;
        tendencia.set(d.fecha, t);

        // Horas del periodo
        horas.trabajadas += d.horasTrabajadas;
        horas.esperadas += d.horasEsperadas;
        horas.extras += d.extrasHoras;

        // Ranking del periodo (por empleado)
        rk.minutos += d.retrasoMin;
        if (presente && d.retrasoMin === 0) rk.diasPuntual += 1;

        // Llegadas por hora (marca de entrada, formato HH:MM)
        const entrada = d.asignaciones.find((a) => a.rol === 'entrada_jornada' && a.marca);
        if (entrada?.marca) {
          const h = Number.parseInt(entrada.marca.slice(0, 2), 10);
          if (Number.isInteger(h) && h >= 0 && h < 24) llegadas[h] = (llegadas[h] ?? 0) + 1;
        }

        // KPIs de hoy + por sucursal + por area
        if (d.fecha === dia) {
          const area = ensureArea(porArea, emp);
          hoy.horasExtra += d.extrasHoras;
          if (d.laborable) {
            suc.laborables += 1;
            area.laborables += 1;
            if (tieneEntrada) {
              presentesHoy.push({
                empleadoId: emp.empleadoId,
                nombre: emp.nombre,
                sucursal: emp.sucursal,
                fotoUrl: emp.fotoUrl ?? null,
                entrada: d.asignaciones.find((a) => a.rol === 'entrada_jornada')?.marca?.slice(0, 5) ?? null,
              });
              hoy.presentes += 1;
              suc.presentes += 1;
              area.presentes += 1;
            } else if (d.permiso || d.permisoParcial?.cubreLaEntrada) {
              // Con medio dia por la manana o permiso desde la entrada, todavia no le toca llegar (ADR-096).
              hoy.conPermiso += 1;
            } else {
              hoy.ausentes += 1;
              hoy.sinMarcar += 1;
              sinMarcarHoy.push({ nombre: emp.nombre, sucursal: emp.sucursal, area: emp.area, fotoUrl: emp.fotoUrl ?? null });
            }
            if (d.retrasoMin > 0) {
              hoy.retrasos += 1;
              retrasosHoy.push({ nombre: emp.nombre, sucursal: emp.sucursal, minutos: d.retrasoMin });
              suc.retrasos += 1;
              area.retrasos += 1;
            }
            hoy.minutosRetraso += d.retrasoMin;
            suc.minutosRetraso += d.retrasoMin;
            area.minutosRetraso += d.retrasoMin;
          } else if (d.permiso) {
            hoy.conPermiso += 1;
          }
        }

        // KPIs de ayer (solo para las flechas de tendencia)
        if (d.fecha === ayerFecha && d.laborable) {
          if (tieneEntrada) ayer.presentes += 1;
          else if (d.permiso) ayer.conPermiso += 1;
          else {
            ayer.ausentes += 1;
            ayer.sinMarcar += 1;
          }
          if (d.retrasoMin > 0) ayer.retrasos += 1;
          ayer.minutosRetraso += d.retrasoMin;
        }
      }
      ranking.set(emp.empleadoId, rk);
    }

    for (const eq of equipos) {
      const cod = sucursales.find((s) => s.id === eq.sucursalId)?.codigo;
      if (!cod) continue;
      const suc = porSuc.get(cod);
      if (!suc) continue;
      suc.equiposTotal += eq._count;
      if (eq.estado === 'online') suc.equiposOnline += eq._count;
    }

    const permisosPendientes = await this.prisma.client.permiso.count({
      where: { empresaId, estado: { in: ['solicitado', 'aprobado_jefe'] } },
    });
    const alertaDisp = await this.prisma.client.dispositivo.findMany({
      where: {
        empresaId,
        ...(sucursalId ? { sucursalId } : {}),
        ...(dispositivoId ? { id: dispositivoId } : {}),
        OR: [
          { estado: { in: ['offline', 'nunca_visto'] } },
          { clockOffsetS: { gt: 120 } },
          { clockOffsetS: { lt: -120 } },
        ],
      },
      select: {
        alias: true,
        sn: true,
        estado: true,
        clockOffsetS: true,
        ultimaVez: true,
        sucursal: { select: { codigo: true } },
      },
      orderBy: { id: 'asc' },
    });

    const trabajandoHoy = await this.dondeTrabajan(empresaId, dia, presentesHoy);

    const rk = [...ranking.values()];
    return {
      dia,
      hoy,
      ayer,
      porSucursal: [...porSuc.values()].sort((a, b) => b.minutosRetraso - a.minutosRetraso),
      porArea: [...porArea.values()].sort((a, b) => b.minutosRetraso - a.minutosRetraso),
      tendencia: [...tendencia.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([fecha, v]) => ({ fecha, ...v })),
      llegadasPorHora: llegadas
        .map((cantidad, hora) => ({ hora, cantidad }))
        .filter((x) => x.cantidad > 0),
      ranking: {
        masRetraso: rk
          .filter((r) => r.minutos > 0)
          .sort((a, b) => b.minutos - a.minutos)
          .slice(0, 5)
          .map((r) => ({ nombre: r.nombre, sucursal: r.sucursal, fotoUrl: r.fotoUrl, minutos: r.minutos })),
        masPuntuales: rk
          .filter((r) => r.diasPuntual > 0)
          .sort((a, b) => b.diasPuntual - a.diasPuntual)
          .slice(0, 5)
          .map((r) => ({ nombre: r.nombre, sucursal: r.sucursal, fotoUrl: r.fotoUrl, diasPuntual: r.diasPuntual })),
      },
      horas: {
        trabajadas: round1(horas.trabajadas),
        esperadas: round1(horas.esperadas),
        extras: round1(horas.extras),
      },
      dispositivos: listaDispositivos.map((d) => ({
        id: d.id,
        nombre: d.alias || d.sn,
        sucursal: d.sucursal.codigo,
      })),
      sinMarcarHoy,
      trabajandoHoy,
      retrasosHoy: retrasosHoy.sort((a, b) => b.minutos - a.minutos),
      permisosPendientes,
      equiposAlerta: alertaDisp.map((d) => ({
        nombre: d.alias || d.sn,
        sucursal: d.sucursal.codigo,
        estado: d.estado,
        offsetS: d.clockOffsetS,
        ultimaVez: d.ultimaVez ? d.ultimaVez.toISOString() : null,
      })),
    };
  }

  /**
   * Solo el dia pedido, para "Estado de mi equipo" del Inicio: quien no
   * marco, quien esta de permiso, quien trabaja y donde marco la entrada, y
   * los retrasos. Calcula un dia en vez de los 14 de `metricas`.
   */
  async hoy(empresaId: number, dia: string): Promise<HoyDashboard> {
    const empleados = await this.reportes.construir(empresaId, dia, dia);
    const hoy = { presentes: 0, sinMarcar: 0, conPermiso: 0, ausentes: 0, retrasos: 0, minutosRetraso: 0, horasExtra: 0 };
    const sinMarcarHoy: MetricasDashboard['sinMarcarHoy'] = [];
    const presentesHoy: Array<Omit<PersonaTrabajando, 'marcoEn'> & { empleadoId: number }> = [];
    const retrasosHoy: MetricasDashboard['retrasosHoy'] = [];
    for (const emp of empleados) {
      const d = emp.dias.find((x) => x.fecha === dia);
      if (!d) continue;
      hoy.horasExtra += d.extrasHoras;
      const tieneEntrada = d.asignaciones.some((a) => a.rol === 'entrada_jornada' && a.marca);
      if (!d.laborable) {
        if (d.permiso) hoy.conPermiso += 1;
        continue;
      }
      if (tieneEntrada) {
        presentesHoy.push({
          empleadoId: emp.empleadoId,
          nombre: emp.nombre,
          sucursal: emp.sucursal,
          fotoUrl: emp.fotoUrl ?? null,
          entrada: d.asignaciones.find((a) => a.rol === 'entrada_jornada')?.marca?.slice(0, 5) ?? null,
        });
        hoy.presentes += 1;
      } else if (d.permiso || d.permisoParcial?.cubreLaEntrada) {
        hoy.conPermiso += 1;
      } else {
        hoy.ausentes += 1;
        hoy.sinMarcar += 1;
        sinMarcarHoy.push({ nombre: emp.nombre, sucursal: emp.sucursal, area: emp.area, fotoUrl: emp.fotoUrl ?? null });
      }
      if (d.retrasoMin > 0) {
        hoy.retrasos += 1;
        retrasosHoy.push({ nombre: emp.nombre, sucursal: emp.sucursal, minutos: d.retrasoMin });
      }
      hoy.minutosRetraso += d.retrasoMin;
    }
    hoy.horasExtra = round1(hoy.horasExtra);
    return {
      dia,
      hoy,
      sinMarcarHoy,
      trabajandoHoy: await this.dondeTrabajan(empresaId, dia, presentesHoy),
      retrasosHoy: retrasosHoy.sort((a, b) => b.minutos - a.minutos),
    };
  }

  /**
   * Donde marco la entrada cada uno de los que trabajan hoy: la primera marca
   * del dia decide. Biometrico de su sucursal, de otra sucursal, fuera de la
   * oficina (origen movil, app de vendedores) o cargada a mano.
   */
  private async dondeTrabajan(
    empresaId: number,
    dia: string,
    presentes: Array<Omit<PersonaTrabajando, 'marcoEn'> & { empleadoId: number }>,
  ): Promise<MetricasDashboard['trabajandoHoy']> {
    const grupos: MetricasDashboard['trabajandoHoy'] = { enSuOficina: [], enOtraSucursal: [], fueraDeOficina: [], aMano: [] };
    if (presentes.length === 0) return grupos;
    const marcas = await this.prisma.client.marcacion.findMany({
      where: {
        empresaId,
        empleadoId: { in: presentes.map((p) => p.empleadoId) },
        punchLocal: { gte: new Date(`${dia}T00:00:00Z`), lt: new Date(`${restarDias(dia, -1)}T00:00:00Z`) },
      },
      select: { empleadoId: true, origen: true, dispositivo: { select: { sucursal: { select: { codigo: true } } } } },
      orderBy: { punchLocal: 'asc' },
    });
    const primera = new Map<number, (typeof marcas)[number]>();
    for (const m of marcas) if (m.empleadoId !== null && !primera.has(m.empleadoId)) primera.set(m.empleadoId, m);
    for (const p of presentes) {
      const m = primera.get(p.empleadoId);
      const marcoEn = m?.dispositivo?.sucursal.codigo ?? null;
      const persona: PersonaTrabajando = { nombre: p.nombre, sucursal: p.sucursal, marcoEn, entrada: p.entrada, fotoUrl: p.fotoUrl };
      if (m?.origen === 'movil') grupos.fueraDeOficina.push(persona);
      else if (!m || m.origen === 'manual' || !marcoEn) grupos.aMano.push(persona);
      else if (marcoEn !== p.sucursal) grupos.enOtraSucursal.push(persona);
      else grupos.enSuOficina.push(persona);
    }
    return grupos;
  }
}

function ensureSuc(
  map: Map<string, FilaSucursal>,
  emp: EmpleadoReporte,
  sucById: Map<string, { color: string | null }>,
): FilaSucursal {
  let suc = map.get(emp.sucursal);
  if (!suc) {
    suc = {
      sucursal: emp.sucursal,
      color: emp.sucursalColor ?? sucById.get(emp.sucursal)?.color ?? null,
      presentes: 0,
      laborables: 0,
      retrasos: 0,
      minutosRetraso: 0,
      equiposOnline: 0,
      equiposTotal: 0,
    };
    map.set(emp.sucursal, suc);
  }
  return suc;
}

function ensureArea(map: Map<string, FilaArea>, emp: EmpleadoReporte): FilaArea {
  const key = emp.area ?? 'Sin area';
  let a = map.get(key);
  if (!a) {
    a = {
      area: key,
      color: emp.areaColor ?? null,
      presentes: 0,
      laborables: 0,
      retrasos: 0,
      minutosRetraso: 0,
    };
    map.set(key, a);
  }
  return a;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function restarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}
