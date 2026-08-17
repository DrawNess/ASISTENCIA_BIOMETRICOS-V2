import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { ApiService, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';

const ROL_LABEL: Record<string, string> = {
  entrada_jornada: 'Entrada',
  salida_descanso: 'Salida alm.',
  entrada_descanso: 'Regreso alm.',
  salida_jornada: 'Salida',
};

@Component({
  selector: 'app-reportes',
  imports: [
    FormsModule,
    DatePipe,
    DecimalPipe,
    TableModule,
    ButtonModule,
    SelectModule,
    DatePickerModule,
    TagModule,
  ],
  templateUrl: './reportes.html',
})
export class Reportes implements OnInit {
  private readonly api = inject(ApiService);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly generado = signal(false);

  rango: Date[] = [primerDiaDelMes(), new Date()];
  sucursalId: number | null = null;

  readonly rolLabel = ROL_LABEL;

  async ngOnInit(): Promise<void> {
    this.sucursales.set(await this.api.get<SucursalDto[]>('/sucursales'));
    await this.generar();
  }

  async generar(): Promise<void> {
    const [desde, hasta] = this.rango;
    if (!desde || !hasta) return;
    this.cargando.set(true);
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', {
        desde: iso(desde),
        hasta: iso(hasta),
        sucursalId: this.sucursalId ?? undefined,
      });
      this.empleados.set(r.empleados);
      this.generado.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  diasVisibles(emp: EmpleadoReporteDto) {
    return emp.dias.filter((d) => d.laborable || d.nMarcas > 0 || d.feriadoNombre || d.permiso);
  }

  asignacion(dia: EmpleadoReporteDto['dias'][number], rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? '-';
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}
