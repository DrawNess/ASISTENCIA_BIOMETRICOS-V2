import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ChartModule } from 'primeng/chart';
import { AuthService } from '../../core/auth.service';
import { ApiService, type MarcacionRecienteDto } from '../../core/api.service';

interface MetricasDto {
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

interface KpiTile {
  label: string;
  valor: number;
  accentBg: string;
  accentText: string;
}

/**
 * Dashboard RRHH/admin: KPIs del dia, tendencia de retrasos (Chart.js),
 * asistencia por area/sucursal y comparativa por sucursal (multi-sucursal).
 * Estructura inspirada en los paneles de referencia, look Gemmatex claro.
 */
@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, TableModule, TagModule, ChartModule],
  templateUrl: './dashboard.html',
})
export class Dashboard implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setInterval> | undefined;

  readonly metricas = signal<MetricasDto | null>(null);
  readonly recientes = signal<MarcacionRecienteDto[]>([]);
  readonly cargando = signal(true);

  readonly tiles = computed<KpiTile[]>(() => {
    const h = this.metricas()?.hoy;
    if (!h) return [];
    return [
      {
        label: 'Presentes',
        valor: h.presentes,
        accentBg: 'bg-chart-3-soft',
        accentText: 'text-chart-3',
      },
      {
        label: 'Sin marcar',
        valor: h.sinMarcar,
        accentBg: 'bg-chart-4-soft',
        accentText: 'text-gx-warn',
      },
      {
        label: 'Con permiso',
        valor: h.conPermiso,
        accentBg: 'bg-chart-2-soft',
        accentText: 'text-chart-2',
      },
      {
        label: 'Retrasos hoy',
        valor: h.retrasos,
        accentBg: 'bg-chart-5-soft',
        accentText: 'text-chart-5',
      },
      {
        label: 'Min. de retraso',
        valor: h.minutosRetraso,
        accentBg: 'bg-chart-8-soft',
        accentText: 'text-chart-8',
      },
    ];
  });

  /** Barras de minutos de retraso por dia (ultimos 14). */
  readonly datosTendencia = computed(() => {
    const t = this.metricas()?.tendencia ?? [];
    return {
      labels: t.map((d) => d.fecha.slice(5)),
      datasets: [
        {
          label: 'Min. de retraso',
          data: t.map((d) => d.minutosRetraso),
          backgroundColor: '#f28c38',
          borderRadius: 4,
        },
        {
          label: 'Ausentes',
          data: t.map((d) => d.ausentes),
          backgroundColor: '#e05d5d',
          borderRadius: 4,
        },
      ],
    };
  });

  /** Donut de asistencia de hoy. */
  readonly datosAsistencia = computed(() => {
    const h = this.metricas()?.hoy;
    if (!h) return { labels: [], datasets: [] };
    return {
      labels: ['Presentes', 'Sin marcar', 'Con permiso'],
      datasets: [
        {
          data: [h.presentes, h.sinMarcar, h.conPermiso],
          backgroundColor: ['#21b0a0', '#f5c33b', '#29a8e0'],
        },
      ],
    };
  });

  readonly opcionesBarra = {
    plugins: { legend: { position: 'bottom' as const, labels: { font: { size: 11 } } } },
    scales: {
      x: { grid: { display: false } },
      y: { beginAtZero: true, ticks: { precision: 0 } },
    },
    maintainAspectRatio: false,
  };
  readonly opcionesDonut = {
    plugins: { legend: { position: 'bottom' as const, labels: { font: { size: 11 } } } },
    cutout: '62%',
    maintainAspectRatio: false,
  };

  async ngOnInit(): Promise<void> {
    await this.refrescar();
    this.timer = setInterval(() => void this.refrescar(), 30_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  irASucursal(): void {
    void this.router.navigate(['/reportes']);
  }

  private async refrescar(): Promise<void> {
    try {
      const [metricas, recientes] = await Promise.all([
        this.api.get<MetricasDto>('/dashboard/metricas', { dia: isoHoy() }),
        this.api.get<MarcacionRecienteDto[]>('/marcaciones/recientes'),
      ]);
      this.metricas.set(metricas);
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
