import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ButtonModule } from 'primeng/button';
import { RouterLink } from '@angular/router';
import { ApiService, type EmpleadoReporteDto } from '../../core/api.service';

/** Autoservicio del trabajador: sus minutos de retraso, sus dias, sus permisos. */
@Component({
  selector: 'app-mi-asistencia',
  imports: [DatePipe, DecimalPipe, TableModule, TagModule, ButtonModule, RouterLink],
  templateUrl: './mi-asistencia.html',
})
export class MiAsistencia implements OnInit {
  private readonly api = inject(ApiService);

  readonly reporte = signal<EmpleadoReporteDto | null>(null);
  readonly error = signal<string | null>(null);
  readonly cargando = signal(true);
  readonly mes = signal(mesActual());

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cambiarMes(delta: number): Promise<void> {
    const [y = 2026, m = 1] = this.mes().split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    this.mes.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    await this.cargar();
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    const [y = 2026, m = 1] = this.mes().split('-').map(Number);
    const desde = `${this.mes()}-01`;
    const hasta = `${this.mes()}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    try {
      const r = await this.api.get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>(
        '/mi-asistencia',
        { desde, hasta },
      );
      this.reporte.set(r.empleado);
      if (!r.vinculado) {
        this.error.set(
          'Tu cuenta no esta vinculada a un empleado, asi que todavia no hay asistencia para mostrar. Pedile a RRHH que la vincule desde Configuracion / Usuarios.',
        );
      }
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'No se pudo cargar tu asistencia',
      );
    } finally {
      this.cargando.set(false);
    }
  }

  diasVisibles(r: EmpleadoReporteDto) {
    return r.dias.filter((d) => d.laborable || d.nMarcas > 0 || d.feriadoNombre || d.permiso);
  }

  asignacion(dia: EmpleadoReporteDto['dias'][number], rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? '-';
  }
}

function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
