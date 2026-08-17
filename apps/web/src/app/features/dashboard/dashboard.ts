import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { AuthService } from '../../core/auth.service';
import {
  ApiService,
  type EmpleadoReporteDto,
  type MarcacionRecienteDto,
} from '../../core/api.service';

interface KpiTile {
  label: string;
  valor: number;
  accentBg: string;
  accentText: string;
}

/**
 * Dashboard F1 (rol admin/rrhh): KPIs reales de HOY calculados por el motor
 * + marcas llegando en vivo. Los dashboards por rol completos son F2.
 */
@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, TableModule, TagModule],
  templateUrl: './dashboard.html',
})
export class Dashboard implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private timer: ReturnType<typeof setInterval> | undefined;

  readonly tiles = signal<KpiTile[]>([]);
  readonly recientes = signal<MarcacionRecienteDto[]>([]);
  readonly cargando = signal(true);

  async ngOnInit(): Promise<void> {
    await this.refrescar();
    this.timer = setInterval(() => void this.refrescar(), 15_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  private async refrescar(): Promise<void> {
    const hoy = isoHoy();
    try {
      const [reporte, recientes] = await Promise.all([
        this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde: hoy, hasta: hoy }),
        this.api.get<MarcacionRecienteDto[]>('/marcaciones/recientes'),
      ]);
      const emp = reporte.empleados;
      const laborablesHoy = emp.filter((e) => e.resumen.diasLaborables > 0);
      const presentes = laborablesHoy.filter((e) => e.resumen.diasConMarca > 0);
      const conPermiso = emp.filter((e) => e.resumen.permisosDias > 0);
      const retrasos = emp.filter((e) => e.resumen.retrasoMinutos > 0);
      const minutosRetraso = emp.reduce((s, e) => s + e.resumen.retrasoMinutos, 0);
      this.tiles.set([
        {
          label: 'Presentes',
          valor: presentes.length,
          accentBg: 'bg-chart-3-soft',
          accentText: 'text-chart-3',
        },
        {
          label: 'Sin marcar',
          valor: laborablesHoy.length - presentes.length,
          accentBg: 'bg-chart-4-soft',
          accentText: 'text-gx-warn',
        },
        {
          label: 'Con permiso',
          valor: conPermiso.length,
          accentBg: 'bg-chart-2-soft',
          accentText: 'text-chart-2',
        },
        {
          label: 'Retrasos hoy',
          valor: retrasos.length,
          accentBg: 'bg-chart-5-soft',
          accentText: 'text-chart-5',
        },
        {
          label: 'Min. de retraso',
          valor: minutosRetraso,
          accentBg: 'bg-chart-8-soft',
          accentText: 'text-chart-8',
        },
      ]);
      this.recientes.set(recientes);
    } finally {
      this.cargando.set(false);
    }
  }
}

function isoHoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
