import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import {
  ApiService,
  type DiaReporteDto,
  type EmpleadoReporteDto,
  type SucursalDto,
} from '../../core/api.service';

interface Celda {
  label: string;
  clase: string;
  titulo: string;
}

/** Timesheet mensual: grid empleados × dias con celdas coloreadas (F3). */
@Component({
  selector: 'app-timesheet',
  imports: [DatePipe, FormsModule, ButtonModule, SelectModule],
  templateUrl: './timesheet.html',
})
export class Timesheet implements OnInit {
  private readonly api = inject(ApiService);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly mes = signal(mesActual());
  sucursalId: number | null = null;

  /** dias del mes 1..N */
  readonly diasDelMes = computed(() => {
    const [y = 2026, m = 1] = this.mes().split('-').map(Number);
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: n }, (_, i) => i + 1);
  });

  readonly primerDia = computed(() => `${this.mes()}-01`);

  async ngOnInit(): Promise<void> {
    this.sucursales.set(await this.api.get<SucursalDto[]>('/sucursales'));
    await this.cargar();
  }

  async cambiarMes(delta: number): Promise<void> {
    const [y = 2026, m = 1] = this.mes().split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    this.mes.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    const [y = 2026, m = 1] = this.mes().split('-').map(Number);
    const hasta = `${this.mes()}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', {
        desde: `${this.mes()}-01`,
        hasta,
        sucursalId: this.sucursalId ?? undefined,
      });
      this.empleados.set(r.empleados);
    } finally {
      this.cargando.set(false);
    }
  }

  celda(emp: EmpleadoReporteDto, dia: number): Celda {
    const fecha = `${this.mes()}-${String(dia).padStart(2, '0')}`;
    const d = emp.dias.find((x) => x.fecha === fecha);
    if (!d) return { label: '', clase: 'bg-gx-bg', titulo: '' };
    return this.conCelular(d, this.base(d));
  }

  private base(d: DiaReporteDto): Celda {
    if (d.feriadoNombre)
      return { label: 'F', clase: 'bg-gx-row-feriado text-chart-2', titulo: d.feriadoNombre };
    if (d.permiso) return { label: 'P', clase: 'bg-chart-2-soft text-chart-2', titulo: 'Permiso' };
    if (!d.laborable) return { label: '·', clase: 'bg-gx-bg text-gx-muted', titulo: 'Descanso' };
    if (d.revisar)
      return { label: '!', clase: 'bg-chart-4-soft text-gx-warn font-bold', titulo: 'Revisar' };
    if (d.nMarcas === 0)
      return { label: 'A', clase: 'bg-chart-8-soft text-chart-8 font-bold', titulo: 'Ausente' };
    if (d.retrasoMin > 0)
      return {
        label: String(d.retrasoMin),
        clase: 'bg-chart-5-soft text-chart-5 font-bold',
        titulo: `Retraso ${d.retrasoMin} min`,
      };
    return { label: '✓', clase: 'bg-chart-3-soft text-chart-3', titulo: 'Puntual' };
  }

  /**
   * Si ese dia marco desde el celular (ADR-066): borde azul Gemmatex si falta
   * revisar alguna marca, celeste si ya se aceptaron.
   */
  private conCelular(d: DiaReporteDto, c: Celda): Celda {
    const cel = d.delCelular ?? [];
    if (!cel.length) return c;
    const revisar = cel.some((x) => x.estado === 'por_revisar');
    return {
      ...c,
      clase: `${c.clase} ${revisar ? 'ts-cel ts-cel-revisar' : 'ts-cel'}`,
      titulo: `${c.titulo} · desde el celular${revisar ? ', falta revisarla' : ''}`,
    };
  }
}

function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
