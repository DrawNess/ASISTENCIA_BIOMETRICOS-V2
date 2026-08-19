import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService, type SucursalDto } from '../../core/api.service';

const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4'];

@Component({
  selector: 'app-sucursales-config',
  imports: [ReactiveFormsModule, TableModule, DialogModule, ButtonModule, InputTextModule],
  templateUrl: './sucursales-config.html',
})
export class SucursalesConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly cargando = signal(true);
  readonly paleta = PALETA;

  readonly modal = signal(false);
  readonly editando = signal<SucursalDto | null>(null);

  readonly form = this.fb.nonNullable.group({
    codigo: ['', Validators.required],
    nombre: ['', Validators.required],
    timezone: '',
    color: PALETA[0]!,
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.sucursales.set(await this.api.get<SucursalDto[]>('/sucursales'));
    } finally {
      this.cargando.set(false);
    }
  }

  nueva(): void {
    this.editando.set(null);
    this.form.reset({ codigo: '', nombre: '', timezone: '', color: PALETA[0]! });
    this.modal.set(true);
  }

  editar(s: SucursalDto): void {
    this.editando.set(s);
    this.form.reset({
      codigo: s.codigo,
      nombre: s.nombre,
      timezone: s.timezone ?? '',
      color: s.color ?? PALETA[0]!,
    });
    this.modal.set(true);
  }

  /** Borra una sucursal. El backend rechaza si tiene empleados o equipos. */
  async borrar(s: { id: number; nombre: string }): Promise<void> {
    if (!confirm(`Borrar la sucursal "${s.nombre}"? Esta accion no se puede deshacer.`)) return;
    try {
      await this.api.del(`/sucursales/${s.id}`);
      this.toast.add({ severity: 'success', summary: 'Sucursal borrada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'warn', summary: 'No se pudo borrar', detail: msg(e), life: 6000 });
    }
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = {
      codigo: v.codigo,
      nombre: v.nombre,
      timezone: v.timezone.trim() || null,
      color: v.color,
    };
    const s = this.editando();
    try {
      if (s) await this.api.patch(`/sucursales/${s.id}`, body);
      else await this.api.post('/sucursales', body);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
