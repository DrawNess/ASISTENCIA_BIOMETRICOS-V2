import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { CheckboxModule } from 'primeng/checkbox';
import { TabsModule } from 'primeng/tabs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { colorPrioridad, nombreDe, type TareaDto } from './agenda.types';
import { TareaForm } from './tarea-form';

/**
 * Agenda de trabajo. Fase 1: panel de tareas (mias y del equipo).
 * En Fase 2 se suma el calendario dia/semana/mes/anio a esta misma pantalla.
 */
@Component({
  selector: 'app-agenda',
  imports: [
    DatePipe,
    FormsModule,
    ButtonModule,
    InputTextModule,
    CheckboxModule,
    TabsModule,
    TareaForm,
  ],
  templateUrl: './agenda.html',
})
export class Agenda implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly mias = signal<TareaDto[]>([]);
  readonly equipo = signal<TareaDto[]>([]);
  readonly cargando = signal(true);
  readonly tab = signal('pendientes');

  quickTitulo = '';
  readonly creandoQuick = signal(false);

  readonly modal = signal(false);
  readonly editando = signal<TareaDto | null>(null);

  readonly colorPrioridad = colorPrioridad;
  readonly nombreDe = nombreDe;

  /** Los que pueden ver/asignar tareas del equipo. */
  readonly esGestor = computed(() => {
    const rol = this.auth.usuario()?.rol;
    return rol === 'jefe_area' || rol === 'rrhh' || rol === 'admin';
  });

  readonly pendientes = computed(() => this.mias().filter((t) => t.estado === 'pendiente'));
  readonly completadas = computed(() => this.mias().filter((t) => t.estado === 'completada'));
  readonly hoy = hoyIso();

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.mias.set(await this.api.get<TareaDto[]>('/tareas/mias'));
      if (this.esGestor()) {
        // un jefe sin areas a cargo recibe 403: se oculta la pestania sin drama
        this.equipo.set(await this.api.get<TareaDto[]>('/tareas/equipo').catch(() => []));
      }
    } finally {
      this.cargando.set(false);
    }
  }

  /** Quick-add: titulo + Enter = tarea propia. */
  async quickAdd(): Promise<void> {
    const titulo = this.quickTitulo.trim();
    if (!titulo || this.creandoQuick()) return;
    this.creandoQuick.set(true);
    try {
      await this.api.post('/tareas', { titulo });
      this.quickTitulo = '';
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo crear', detail: msg(e) });
    } finally {
      this.creandoQuick.set(false);
    }
  }

  /** Checkbox: completar o reabrir, con actualizacion optimista. */
  async alternar(t: TareaDto): Promise<void> {
    const accion = t.estado === 'pendiente' ? 'completar' : 'reabrir';
    const previo = t.estado;
    this.marcarLocal(t.id, accion === 'completar' ? 'completada' : 'pendiente');
    try {
      await this.api.post(`/tareas/${t.id}/${accion}`, {});
    } catch (e) {
      this.marcarLocal(t.id, previo);
      this.toast.add({ severity: 'error', summary: 'No se pudo actualizar', detail: msg(e) });
    }
  }

  private marcarLocal(id: number, estado: TareaDto['estado']): void {
    const cambiar = (lista: TareaDto[]) =>
      lista.map((x) => (x.id === id ? { ...x, estado } : x));
    this.mias.update(cambiar);
    this.equipo.update(cambiar);
  }

  async cancelar(t: TareaDto): Promise<void> {
    if (!confirm(`Cancelar la tarea "${t.titulo}"?`)) return;
    try {
      await this.api.post(`/tareas/${t.id}/cancelar`, {});
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cancelar', detail: msg(e) });
    }
  }

  nueva(): void {
    this.editando.set(null);
    this.modal.set(true);
  }

  editar(t: TareaDto): void {
    this.editando.set(t);
    this.modal.set(true);
  }

  vencida(t: TareaDto): boolean {
    return t.estado === 'pendiente' && !!t.fechaLimite && t.fechaLimite.slice(0, 10) < this.hoy;
  }

  esMia(t: TareaDto): boolean {
    return t.asignadoId === this.auth.usuario()?.id;
  }
}

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
