import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TabsModule } from 'primeng/tabs';
import { AuthService } from '../../core/auth.service';
import { ApiService } from '../../core/api.service';
import { PermisoCamino } from './permiso-camino';
import { PermisoHistorial } from './permiso-historial';
import { AusenciasNav } from './ausencias-nav';

export interface PermisoDto {
  id: number;
  tipo: string;
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  motivo: string;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
  etapaRechazo: 'jefe' | 'rrhh' | null;
  rechazoMotivo: string | null;
  empleado: { id: number; nombre: string; pin: string; sucursal: { codigo: string } };
  solicitadoPor: { nombreCompleto: string | null; email: string };
  /** Si el area tiene jefe; si no, el camino salta esa etapa. */
  tieneJefe: boolean;
}

const ESTADO_LABEL: Record<PermisoDto['estado'], string> = {
  solicitado: 'Esperando al jefe',
  aprobado_jefe: 'Esperando a RRHH',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
};

@Component({
  selector: 'app-permisos',
  imports: [
    DatePipe,
    RouterLink,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    TabsModule,
    PermisoCamino,
    PermisoHistorial,
    AusenciasNav,
  ],
  templateUrl: './permisos.html',
})
export class Permisos implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly estadoLabel = ESTADO_LABEL;
  readonly mios = signal<PermisoDto[]>([]);
  readonly bandeja = signal<PermisoDto[]>([]);
  readonly rechazando = signal<PermisoDto | null>(null);
  readonly motivoRechazo = signal('');

  readonly esAprobador = computed(() => this.auth.rol() !== 'trabajador');
  readonly esGestor = computed(() => this.auth.rol() === 'rrhh' || this.auth.rol() === 'admin');

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    const [mios, bandeja] = await Promise.all([
      this.api.get<PermisoDto[]>('/permisos/mios'),
      this.esAprobador() ? this.api.get<PermisoDto[]>('/permisos/bandeja') : Promise.resolve([]),
    ]);
    this.mios.set(mios);
    this.bandeja.set(bandeja);
  }

  label(estado: PermisoDto['estado']): string {
    return ESTADO_LABEL[estado] ?? estado;
  }

  severidad(estado: PermisoDto['estado']): 'success' | 'danger' | 'info' | 'secondary' | 'warn' {
    if (estado === 'aprobado') return 'success';
    if (estado === 'rechazado') return 'danger';
    if (estado === 'cancelado') return 'secondary';
    return 'warn';
  }

  async aprobar(p: PermisoDto): Promise<void> {
    try {
      await this.api.post(`/permisos/${p.id}/aprobar`, {});
      this.toast.add({ severity: 'success', summary: 'Aprobado', detail: p.empleado.nombre });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e) });
    }
  }

  async rechazar(): Promise<void> {
    const p = this.rechazando();
    if (!p || this.motivoRechazo().trim().length < 3) return;
    try {
      await this.api.post(`/permisos/${p.id}/rechazar`, { motivo: this.motivoRechazo().trim() });
      this.rechazando.set(null);
      this.motivoRechazo.set('');
      this.toast.add({ severity: 'success', summary: 'Rechazado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e) });
    }
  }

  async cancelar(p: PermisoDto): Promise<void> {
    try {
      await this.api.post(`/permisos/${p.id}/cancelar`, {});
      this.toast.add({ severity: 'success', summary: 'Cancelado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e) });
    }
  }
}

function mensajeDe(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
