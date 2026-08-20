import { Component, effect, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { CheckboxModule } from 'primeng/checkbox';
import { ApiService } from '../../core/api.service';
import { PRIORIDADES, type PrioridadTarea, type UsuarioMinDto } from './agenda.types';

/** Rango que viene de arrastrar en el calendario. */
export interface RangoSeleccion {
  fecha: string; // YYYY-MM-DD
  fechaFin?: string; // ultimo dia inclusive (seleccion de varios dias)
  horaInicio?: string; // HH:MM (solo en vistas con hora)
  horaFin?: string;
  todoElDia: boolean;
}

/** Evento existente que se abre para editar desde el calendario. */
export interface EventoEdicion {
  eventoId: number;
  titulo: string;
  descripcion: string | null;
  lugar: string | null;
  inicia: string; // ISO
  termina: string;
  todoElDia: boolean;
  editable: boolean;
}

/**
 * Crear desde el calendario (como Google Calendar): se elige si es tarea o
 * evento, con el rango arrastrado ya precargado. Tambien edita eventos.
 * Invitados llegan en la fase 3.
 */
@Component({
  selector: 'app-crear-agenda',
  imports: [
    FormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    SelectButtonModule,
    CheckboxModule,
  ],
  templateUrl: './crear-agenda.html',
})
export class CrearAgenda {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  readonly rango = input<RangoSeleccion | null>(null);
  readonly evento = input<EventoEdicion | null>(null);
  readonly cambio = output<void>();

  readonly tipos = [
    { label: 'Tarea', value: 'tarea' },
    { label: 'Evento', value: 'evento' },
  ];
  readonly prioridades = PRIORIDADES;

  readonly tipo = signal<'tarea' | 'evento'>('tarea');
  readonly guardando = signal(false);
  readonly asignables = signal<UsuarioMinDto[]>([]);

  titulo = '';
  notas = '';
  lugar = '';
  prioridad: PrioridadTarea = 'media';
  fecha = '';
  fechaFin = '';
  horaInicio = '';
  horaFin = '';
  todoElDia = false;
  asignadoId: number | null = null;

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const ev = this.evento();
      if (ev) {
        // edicion de un evento existente
        this.tipo.set('evento');
        this.titulo = ev.titulo;
        this.notas = ev.descripcion ?? '';
        this.lugar = ev.lugar ?? '';
        this.todoElDia = ev.todoElDia;
        this.fecha = ev.inicia.slice(0, 10);
        this.fechaFin = ev.termina.slice(0, 10);
        this.horaInicio = local(ev.inicia);
        this.horaFin = local(ev.termina);
      } else {
        const r = this.rango();
        // si arrastraron un rango con horas, lo natural es un evento
        this.tipo.set(r && !r.todoElDia ? 'evento' : 'tarea');
        this.titulo = '';
        this.notas = '';
        this.lugar = '';
        this.prioridad = 'media';
        this.fecha = r?.fecha ?? hoyIso();
        this.fechaFin = r?.fechaFin ?? this.fecha;
        this.horaInicio = r?.horaInicio ?? '09:00';
        this.horaFin = r?.horaFin ?? '10:00';
        this.todoElDia = r?.todoElDia ?? false;
        this.asignadoId = null;
      }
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

  get editandoEvento(): boolean {
    return this.evento() !== null;
  }

  async guardar(): Promise<void> {
    if (!this.titulo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele un titulo' });
      return;
    }
    this.guardando.set(true);
    try {
      if (this.tipo() === 'tarea') {
        await this.api.post('/tareas', {
          titulo: this.titulo.trim(),
          descripcion: this.notas.trim() || null,
          prioridad: this.prioridad,
          fechaLimite: this.fecha || null,
          ...(this.asignadoId ? { asignadoId: this.asignadoId } : {}),
        });
      } else {
        // Las horas van en UTC (toISOString): si se mandara la hora "cruda",
        // el resultado dependeria de la zona horaria del servidor.
        const cuerpo = {
          titulo: this.titulo.trim(),
          descripcion: this.notas.trim() || null,
          lugar: this.lugar.trim() || null,
          inicia: this.todoElDia ? `${this.fecha}T00:00` : aUtc(this.fecha, this.horaInicio),
          termina: this.todoElDia
            ? `${this.fechaFin || this.fecha}T23:59`
            : aUtc(this.fecha, this.horaFin),
          todoElDia: this.todoElDia,
        };
        const ev = this.evento();
        if (ev) await this.api.patch(`/eventos/${ev.eventoId}`, cuerpo);
        else await this.api.post('/eventos', cuerpo);
      }
      this.visible.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado en tu agenda' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  async cancelarEvento(): Promise<void> {
    const ev = this.evento();
    if (!ev || !confirm(`Cancelar el evento "${ev.titulo}"?`)) return;
    try {
      await this.api.post(`/eventos/${ev.eventoId}/cancelar`, {});
      this.visible.set(false);
      this.toast.add({ severity: 'success', summary: 'Evento cancelado' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cancelar', detail: msg(e) });
    }
  }
}

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Fecha y hora locales del navegador -> ISO UTC. */
function aUtc(fecha: string, hora: string): string {
  return new Date(`${fecha}T${hora}:00`).toISOString();
}

/** ISO -> HH:MM en hora local del navegador. */
function local(isoStr: string): string {
  const d = new Date(isoStr);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
