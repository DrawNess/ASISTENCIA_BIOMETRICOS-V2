import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { TabsModule } from 'primeng/tabs';
import { AuthService } from '../../core/auth.service';
import { ApiService, type EmpleadoDto } from '../../core/api.service';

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
}

const TIPOS = [
  { label: 'Vacacion', value: 'vacacion' },
  { label: 'Licencia medica', value: 'licencia_medica' },
  { label: 'Permiso con goce', value: 'permiso_goce' },
  { label: 'Permiso sin goce', value: 'permiso_sin_goce' },
  { label: 'Otro', value: 'otro' },
];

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
    ReactiveFormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    SelectModule,
    DatePickerModule,
    CheckboxModule,
    InputTextModule,
    TagModule,
    TabsModule,
  ],
  templateUrl: './permisos.html',
})
export class Permisos implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly tipos = TIPOS;
  readonly estadoLabel = ESTADO_LABEL;
  readonly mios = signal<PermisoDto[]>([]);
  readonly bandeja = signal<PermisoDto[]>([]);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly modalAbierto = signal(false);
  readonly rechazando = signal<PermisoDto | null>(null);
  readonly motivoRechazo = signal('');

  readonly esAprobador = computed(() => this.auth.rol() !== 'trabajador');
  readonly esGestor = computed(() => this.auth.rol() === 'rrhh' || this.auth.rol() === 'admin');

  readonly form = this.fb.nonNullable.group({
    tipo: ['vacacion', Validators.required],
    rango: [[] as Date[], Validators.required],
    medioDia: false,
    motivo: ['', [Validators.required, Validators.minLength(3)]],
    empleadoId: null as number | null,
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
    if (this.esGestor()) {
      this.empleados.set(await this.api.get<EmpleadoDto[]>('/empleados'));
    }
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

  async solicitar(): Promise<void> {
    const v = this.form.getRawValue();
    const [desde, hasta] = v.rango ?? [];
    if (this.form.invalid || !desde) {
      this.form.markAllAsTouched();
      this.toast.add({
        severity: 'warn',
        summary: 'Falta completar',
        detail: 'Elegi el tipo, las fechas (desde y hasta) y un motivo.',
      });
      return;
    }
    try {
      await this.api.post('/permisos', {
        tipo: v.tipo,
        fechaDesde: iso(desde),
        fechaHasta: iso(hasta ?? desde),
        medioDia: v.medioDia,
        motivo: v.motivo.trim(),
        ...(v.empleadoId ? { empleadoId: v.empleadoId } : {}),
      });
      this.modalAbierto.set(false);
      this.form.reset({
        tipo: 'vacacion',
        rango: [],
        medioDia: false,
        motivo: '',
        empleadoId: null,
      });
      this.toast.add({ severity: 'success', summary: 'Solicitud enviada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e) });
    }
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

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mensajeDe(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
