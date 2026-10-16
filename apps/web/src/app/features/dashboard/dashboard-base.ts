import { Directive, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ApiService, type MarcacionRecienteDto } from '../../core/api.service';

export interface KpiDia {
  presentes: number;
  sinMarcar: number;
  conPermiso: number;
  ausentes: number;
  retrasos: number;
  minutosRetraso: number;
}

export interface MetricasDto {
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
    masRetraso: Array<{ nombre: string; sucursal: string; fotoUrl?: string | null; minutos: number }>;
    masPuntuales: Array<{ nombre: string; sucursal: string; fotoUrl?: string | null; diasPuntual: number }>;
  };
  horas: { trabajadas: number; esperadas: number; extras: number };
  dispositivos: Array<{ id: number; nombre: string; sucursal: string }>;
  sinMarcarHoy: Array<{ nombre: string; sucursal: string; area: string | null; fotoUrl?: string | null }>;
  permisosPendientes: number;
  equiposAlerta: Array<{
    nombre: string;
    sucursal: string;
    estado: string;
    offsetS: number | null;
    ultimaVez: string | null;
  }>;
}

export interface KpiTile {
  label: string;
  valor: number;
  sufijo?: string;
  accentBg: string;
  accentText: string;
  delta?: number;
  suben?: 'bueno' | 'malo';
}

/**
 * Logica compartida de los dashboards (Inicio + Dashboard completo):
 * carga de metricas, filtro por biometrico, datos de graficos y helpers.
 * Cada vista tiene su propia plantilla; esta clase no se instancia sola.
 */
@Directive()
export abstract class DashboardBase implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setInterval> | undefined;

  readonly metricas = signal<MetricasDto | null>(null);
  readonly recientes = signal<MarcacionRecienteDto[]>([]);
  /** La marca desde el celular abierta en su ventana (foto y ubicación). */
  readonly marcaAbierta = signal<number | null>(null);
  readonly verMarca = signal(false);
  readonly cargando = signal(true);

  // Filtro por biometrico (null = todos)
  dispositivoId: number | null = null;

  readonly tiles = computed<KpiTile[]>(() => {
    const m = this.metricas();
    if (!m) return [];
    const h = m.hoy;
    const a = m.ayer;
    return [
      { label: 'Presentes', valor: h.presentes, accentBg: 'bg-chart-3-soft', accentText: 'text-chart-3', delta: h.presentes - a.presentes, suben: 'bueno' },
      { label: 'Sin marcar', valor: h.sinMarcar, accentBg: 'bg-chart-4-soft', accentText: 'text-gx-warn', delta: h.sinMarcar - a.sinMarcar, suben: 'malo' },
      { label: 'Con permiso', valor: h.conPermiso, accentBg: 'bg-chart-2-soft', accentText: 'text-chart-2', delta: h.conPermiso - a.conPermiso },
      { label: 'Retrasos hoy', valor: h.retrasos, accentBg: 'bg-chart-5-soft', accentText: 'text-chart-5', delta: h.retrasos - a.retrasos, suben: 'malo' },
      { label: 'Min. de retraso', valor: h.minutosRetraso, accentBg: 'bg-chart-8-soft', accentText: 'text-chart-8', delta: h.minutosRetraso - a.minutosRetraso, suben: 'malo' },
      { label: 'Horas extra hoy', valor: h.horasExtra, sufijo: 'h', accentBg: 'bg-chart-6-soft', accentText: 'text-chart-6' },
    ];
  });

  readonly datosTendencia = computed(() => {
    const t = this.metricas()?.tendencia ?? [];
    return {
      labels: t.map((d) => d.fecha.slice(5)),
      datasets: [
        { label: 'Asistentes', data: t.map((d) => d.presentes), backgroundColor: '#21b0a0', borderRadius: 4 },
        { label: 'Min. de retraso', data: t.map((d) => d.minutosRetraso), backgroundColor: '#f28c38', borderRadius: 4 },
        { label: 'Ausentes', data: t.map((d) => d.ausentes), backgroundColor: '#e05d5d', borderRadius: 4 },
      ],
    };
  });

  readonly datosAsistencia = computed(() => {
    const h = this.metricas()?.hoy;
    if (!h) return { labels: [], datasets: [] };
    return {
      labels: ['Presentes', 'Sin marcar', 'Con permiso'],
      datasets: [
        { data: [h.presentes, h.sinMarcar, h.conPermiso], backgroundColor: ['#21b0a0', '#f5c33b', '#29a8e0'] },
      ],
    };
  });

  readonly datosLlegadas = computed(() => {
    const l = this.metricas()?.llegadasPorHora ?? [];
    return {
      labels: l.map((x) => `${String(x.hora).padStart(2, '0')}h`),
      datasets: [
        { label: 'Llegadas', data: l.map((x) => x.cantidad), backgroundColor: '#29a8e0', borderRadius: 4 },
      ],
    };
  });

  readonly datosPuntualidad = computed(() => {
    const t = this.metricas()?.tendencia ?? [];
    return {
      labels: t.map((d) => d.fecha.slice(5)),
      datasets: [
        {
          label: '% puntualidad',
          data: t.map((d) => (d.presentes > 0 ? Math.round((d.puntuales / d.presentes) * 100) : null)),
          borderColor: '#21b0a0',
          backgroundColor: 'rgba(33,176,160,0.15)',
          fill: true,
          tension: 0.35,
          spanGaps: true,
          pointRadius: 3,
        },
      ],
    };
  });

  readonly cumplimientoHoras = computed(() => {
    const h = this.metricas()?.horas;
    if (!h || h.esperadas === 0) return 0;
    return Math.min(100, Math.round((h.trabajadas / h.esperadas) * 100));
  });

  readonly opcionesBarra = {
    plugins: { legend: { position: 'bottom' as const, labels: { font: { size: 11 } } } },
    scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } },
    maintainAspectRatio: false,
  };
  readonly opcionesBarraSimple = {
    plugins: { legend: { display: false } },
    scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } },
    maintainAspectRatio: false,
  };
  readonly opcionesLinea = {
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false } },
      y: { beginAtZero: true, max: 100, ticks: { callback: (v: number) => `${v}%` } },
    },
    maintainAspectRatio: false,
  };
  readonly opcionesDonut = {
    plugins: { legend: { display: false } },
    cutout: '66%',
    aspectRatio: 1,
  };

  async ngOnInit(): Promise<void> {
    await this.refrescar();
    this.timer = setInterval(() => void this.refrescar(), 30_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  irASucursal(codigo: string): void {
    void this.router.navigate(['/reportes'], { queryParams: { sucursal: codigo } });
  }

  async cambiarFiltro(): Promise<void> {
    await this.refrescar();
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  deltaClase(tile: KpiTile): string {
    if (!tile.delta || !tile.suben) return 'text-gx-muted';
    const bueno = tile.delta > 0 === (tile.suben === 'bueno');
    return bueno ? 'text-chart-3' : 'text-chart-5';
  }

  /** Después de aceptar o rechazar una marca desde su ventana. */
  recargarRecientes(): void {
    void this.refrescar();
  }

  private async refrescar(): Promise<void> {
    try {
      const [metricas, recientes] = await Promise.all([
        this.api.get<MetricasDto>('/dashboard/metricas', {
          dia: isoHoy(),
          dispositivoId: this.dispositivoId ?? undefined,
        }),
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
