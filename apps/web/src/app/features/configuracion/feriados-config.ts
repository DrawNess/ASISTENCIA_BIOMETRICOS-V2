import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { DatePickerModule } from 'primeng/datepicker';
import { ApiService } from '../../core/api.service';

interface FeriadoDto {
  id: number;
  fecha: string;
  nombre: string;
  recargo: number;
}

@Component({
  selector: 'app-feriados-config',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    ConfirmDialog,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    InputNumberModule,
    DatePickerModule,
  ],
  providers: [ConfirmationService],
  templateUrl: './feriados-config.html',
})
export class FeriadosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly fb = inject(FormBuilder);

  readonly feriados = signal<FeriadoDto[]>([]);
  readonly cargando = signal(true);
  readonly modal = signal(false);
  readonly editando = signal<FeriadoDto | null>(null);

  readonly form = this.fb.nonNullable.group({
    fecha: [null as Date | null, Validators.required],
    nombre: ['', Validators.required],
    recargo: [2],
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.feriados.set(await this.api.get<FeriadoDto[]>('/config/feriados'));
    } finally {
      this.cargando.set(false);
    }
  }

  nuevo(): void {
    this.editando.set(null);
    this.form.reset({ fecha: null, nombre: '', recargo: 2 });
    this.modal.set(true);
  }

  editar(f: FeriadoDto): void {
    this.editando.set(f);
    this.form.reset({
      fecha: new Date(`${f.fecha.slice(0, 10)}T00:00:00`),
      nombre: f.nombre,
      recargo: Number(f.recargo),
    });
    this.modal.set(true);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    if (!v.fecha) return;
    const payload = { fecha: iso(v.fecha), nombre: v.nombre.trim(), recargo: v.recargo };
    const f = this.editando();
    try {
      if (f) await this.api.patch(`/config/feriados/${f.id}`, payload);
      else await this.api.post('/config/feriados', payload);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  borrar(f: FeriadoDto): void {
    this.confirm.confirm({
      message: `Borrar el feriado "${f.nombre}"?`,
      header: 'Confirmar',
      acceptLabel: 'Borrar',
      rejectLabel: 'Cancelar',
      accept: async () => {
        await this.api.del(`/config/feriados/${f.id}`);
        this.toast.add({ severity: 'success', summary: 'Borrado' });
        await this.cargar();
      },
    });
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
