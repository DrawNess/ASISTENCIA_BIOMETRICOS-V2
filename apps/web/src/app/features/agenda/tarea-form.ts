import { Component, effect, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { ApiService } from '../../core/api.service';
import { PRIORIDADES, type PrioridadTarea, type TareaDto, type UsuarioMinDto } from './agenda.types';

/** Crear o editar una tarea. Si hay gente asignable, muestra el selector. */
@Component({
  selector: 'app-tarea-form',
  imports: [
    FormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    MultiSelectModule,
  ],
  templateUrl: './tarea-form.html',
})
export class TareaForm {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  /** null = crear; con tarea = editar. */
  readonly tarea = input<TareaDto | null>(null);
  readonly cambio = output<void>();

  readonly prioridades = PRIORIDADES;
  readonly asignables = signal<UsuarioMinDto[]>([]);
  readonly guardando = signal(false);

  titulo = '';
  descripcion = '';
  prioridad: PrioridadTarea = 'media';
  fechaLimite = '';
  /** Editando: un solo asignado (la tarea es de alguien). */
  asignadoId: number | null = null;
  /** Creando: varias personas = una tarea para cada una. */
  asignadosIds: number[] = [];

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const t = this.tarea();
      this.titulo = t?.titulo ?? '';
      this.descripcion = t?.descripcion ?? '';
      this.prioridad = t?.prioridad ?? 'media';
      this.fechaLimite = t?.fechaLimite?.slice(0, 10) ?? '';
      this.asignadoId = t?.asignadoId ?? null;
      this.asignadosIds = [];
      void this.cargarAsignables();
    });
  }

  private async cargarAsignables(): Promise<void> {
    try {
      this.asignables.set(await this.api.get<UsuarioMinDto[]>('/tareas/asignables'));
    } catch {
      this.asignables.set([]);
    }
  }

  nombre(u: UsuarioMinDto): string {
    return u.nombreCompleto || u.email;
  }

  async guardar(): Promise<void> {
    if (!this.titulo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele un titulo' });
      return;
    }
    this.guardando.set(true);
    const base = {
      titulo: this.titulo.trim(),
      descripcion: this.descripcion.trim() || null,
      prioridad: this.prioridad,
      fechaLimite: this.fechaLimite || null,
    };
    try {
      const t = this.tarea();
      if (t) {
        await this.api.patch(`/tareas/${t.id}`, {
          ...base,
          ...(this.asignadoId ? { asignadoId: this.asignadoId } : {}),
        });
      } else {
        await this.api.post('/tareas', {
          ...base,
          ...(this.asignadosIds.length ? { asignadosIds: this.asignadosIds } : {}),
        });
      }
      this.visible.set(false);
      this.toast.add({ severity: 'success', summary: t ? 'Tarea actualizada' : 'Tarea creada' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
