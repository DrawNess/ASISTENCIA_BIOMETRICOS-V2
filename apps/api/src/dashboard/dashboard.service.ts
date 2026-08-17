import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService, type EmpleadoReporte } from '../reportes/reportes.service';

export interface MetricasDashboard {
  dia: string;
  hoy: {
    presentes: number;
    sinMarcar: number;
    conPermiso: number;
    ausentes: number;
    retrasos: number;
    minutosRetraso: number;
  };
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
  tendencia: Array<{ fecha: string; minutosRetraso: number; ausentes: number; presentes: number }>;
}

/** Metricas agregadas para los dashboards (por sucursal + tendencia). */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
  ) {}

  async metricas(empresaId: number, dia: string, sucursalId?: number): Promise<MetricasDashboard> {
    const desde = restarDias(dia, 13);
    const empleados = await this.reportes.construir(empresaId, desde, dia, { sucursalId });

    const equipos = await this.prisma.client.dispositivo.groupBy({
      by: ['sucursalId', 'estado'],
      where: { empresaId, ...(sucursalId ? { sucursalId } : {}) },
      _count: true,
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
    };
    const porSuc = new Map<string, MetricasDashboard['porSucursal'][number]>();
    const tendencia = new Map<
      string,
      { minutosRetraso: number; ausentes: number; presentes: number }
    >();

    for (const emp of empleados) {
      const suc = ensureSuc(porSuc, emp, sucById);
      for (const d of emp.dias) {
        const t = tendencia.get(d.fecha) ?? { minutosRetraso: 0, ausentes: 0, presentes: 0 };
        const tieneEntrada = d.asignaciones.some((a) => a.rol === 'entrada_jornada' && a.marca);
        t.minutosRetraso += d.retrasoMin;
        if (d.laborable && tieneEntrada) t.presentes += 1;
        if (d.laborable && !tieneEntrada && !d.permiso) t.ausentes += 1;
        tendencia.set(d.fecha, t);

        if (d.fecha === dia) {
          if (d.laborable) {
            suc.laborables += 1;
            if (tieneEntrada) {
              hoy.presentes += 1;
              suc.presentes += 1;
            } else if (d.permiso) {
              hoy.conPermiso += 1;
            } else {
              hoy.ausentes += 1;
              hoy.sinMarcar += 1;
            }
            if (d.retrasoMin > 0) {
              hoy.retrasos += 1;
              suc.retrasos += 1;
            }
            hoy.minutosRetraso += d.retrasoMin;
            suc.minutosRetraso += d.retrasoMin;
          } else if (d.permiso) {
            hoy.conPermiso += 1;
          }
        }
      }
    }

    for (const eq of equipos) {
      const cod = sucursales.find((s) => s.id === eq.sucursalId)?.codigo;
      if (!cod) continue;
      const suc = porSuc.get(cod);
      if (!suc) continue;
      suc.equiposTotal += eq._count;
      if (eq.estado === 'online') suc.equiposOnline += eq._count;
    }

    return {
      dia,
      hoy,
      porSucursal: [...porSuc.values()].sort((a, b) => b.minutosRetraso - a.minutosRetraso),
      tendencia: [...tendencia.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([fecha, v]) => ({ fecha, ...v })),
    };
  }
}

function ensureSuc(
  map: Map<string, MetricasDashboard['porSucursal'][number]>,
  emp: EmpleadoReporte,
  sucById: Map<string, { color: string | null }>,
) {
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

function restarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}
