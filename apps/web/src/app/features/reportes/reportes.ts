import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { ApiService, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { EditarMarcas } from './editar-marcas';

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
    EditarMarcas,
  ],
  templateUrl: './reportes.html',
})
export class Reportes implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly generado = signal(false);
  readonly descargando = signal(false);

  rango: Date[] = [primerDiaDelMes(), new Date()];
  sucursalId: number | null = null;

  readonly rolLabel = ROL_LABEL;

  // Edicion de marcas manuales (admin o rrhh con permiso)
  readonly puedeEditar = computed(() => {
    const u = this.auth.usuario();
    return u?.rol === 'admin' || (u?.rol === 'rrhh' && u.canEditMarks);
  });
  readonly editarVisible = signal(false);
  readonly editEmpleadoId = signal<number | null>(null);
  readonly editNombre = signal('');
  readonly editFecha = signal('');
  readonly editEsperados = signal<Array<{ rol: string; esperado: string }>>([]);

  abrirEditar(emp: EmpleadoReporteDto, dia: EmpleadoReporteDto['dias'][number]): void {
    this.editEmpleadoId.set(emp.empleadoId);
    this.editNombre.set(emp.nombre);
    this.editFecha.set(dia.fecha);
    this.editEsperados.set(dia.asignaciones.map((a) => ({ rol: a.rol, esperado: a.esperado })));
    this.editarVisible.set(true);
  }

  async ngOnInit(): Promise<void> {
    this.sucursales.set(await this.api.get<SucursalDto[]>('/sucursales'));
    // Si venimos del dashboard (click en una sucursal), prefiltrar por su codigo
    const codigo = this.route.snapshot.queryParamMap.get('sucursal');
    if (codigo) {
      const s = this.sucursales().find((x) => x.codigo === codigo);
      if (s) this.sucursalId = s.id;
    }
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

  async descargarExcel(): Promise<void> {
    const [desde, hasta] = this.rango;
    if (!desde || !hasta || this.descargando()) return;
    this.descargando.set(true);
    try {
      const params = new URLSearchParams({ desde: iso(desde), hasta: iso(hasta) });
      if (this.sucursalId) params.set('sucursalId', String(this.sucursalId));
      const res = await fetch(`/api/v1/reportes/excel?${params.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('descarga');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `asistencia_${iso(desde)}_${iso(hasta)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      this.toast.add({
        severity: 'error',
        summary: 'Error',
        detail: 'No se pudo generar el Excel',
      });
    } finally {
      this.descargando.set(false);
    }
  }

  diasVisibles(emp: EmpleadoReporteDto) {
    return emp.dias.filter((d) => d.laborable || d.nMarcas > 0 || d.feriadoNombre || d.permiso);
  }

  asignacion(dia: EmpleadoReporteDto['dias'][number], rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? '-';
  }

  /** Hora esperada (del horario) para ese rol, HH:MM. */
  esperado(dia: EmpleadoReporteDto['dias'][number], rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.esperado?.slice(0, 5) ?? '';
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}
