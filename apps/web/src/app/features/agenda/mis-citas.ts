import { Component, effect, inject, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { ApiService } from '../../core/api.service';

interface VentanaCita {
  dia: number;
  desde: string;
  hasta: string;
}

export interface AgendaCitasDto {
  id: number;
  titulo: string;
  descripcion: string | null;
  duracionMin: number;
  disponibilidad: VentanaCita[];
  activa: boolean;
}

interface DiaGrid {
  activo: boolean;
  desde: string;
  hasta: string;
}

const DIAS = ['Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado', 'Domingo'];

/**
 * Mi agenda de citas: publico mi disponibilidad (dias y horas, duracion del
 * turno) para que cualquiera reserve conmigo, como en Google Calendar.
 */
@Component({
  selector: 'app-mis-citas',
  imports: [FormsModule, DialogModule, ButtonModule, InputTextModule, SelectModule, CheckboxModule],
  templateUrl: './mis-citas.html',
})
export class MisCitas {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  readonly cambio = output<void>();

  readonly dias = DIAS;
  readonly duraciones = [15, 20, 30, 45, 60];

  readonly agendas = signal<AgendaCitasDto[]>([]);
  readonly editando = signal<AgendaCitasDto | null>(null);
  readonly enFormulario = signal(false);
  readonly guardando = signal(false);

  titulo = '';
  descripcion = '';
  duracionMin = 30;
  grid: DiaGrid[] = gridVacio();

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      this.enFormulario.set(false);
      void this.cargar();
    });
  }

  private async cargar(): Promise<void> {
    this.agendas.set(await this.api.get<AgendaCitasDto[]>('/citas/agendas/mias').catch(() => []));
  }

  nueva(): void {
    this.editando.set(null);
    this.titulo = '';
    this.descripcion = '';
    this.duracionMin = 30;
    this.grid = gridVacio();
    // arranque tipico: lunes a viernes por la maniana
    for (let i = 0; i < 5; i++) this.grid[i] = { activo: true, desde: '09:00', hasta: '12:00' };
    this.enFormulario.set(true);
  }

  editar(a: AgendaCitasDto): void {
    this.editando.set(a);
    this.titulo = a.titulo;
    this.descripcion = a.descripcion ?? '';
    this.duracionMin = a.duracionMin;
    this.grid = gridVacio();
    for (const v of a.disponibilidad ?? []) {
      const fila = this.grid[v.dia];
      if (fila) {
        fila.activo = true;
        fila.desde = v.desde;
        fila.hasta = v.hasta;
      }
    }
    this.enFormulario.set(true);
  }

  resumen(a: AgendaCitasDto): string {
    const dias = (a.disponibilidad ?? []).map((v) => DIAS[v.dia]?.slice(0, 3)).join(', ');
    return `${a.duracionMin} min · ${dias || 'sin dias'}`;
  }

  async alternarActiva(a: AgendaCitasDto): Promise<void> {
    try {
      await this.api.patch(`/citas/agendas/${a.id}`, { activa: !a.activa });
      await this.cargar();
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: msg(e) });
    }
  }

  async guardar(): Promise<void> {
    if (!this.titulo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele un titulo' });
      return;
    }
    const disponibilidad = this.grid
      .map((g, dia) => ({ ...g, dia }))
      .filter((g) => g.activo && g.desde && g.hasta)
      .map((g) => ({ dia: g.dia, desde: g.desde, hasta: g.hasta }));
    if (disponibilidad.length === 0) {
      this.toast.add({ severity: 'warn', summary: 'Marca al menos un dia de atencion' });
      return;
    }
    this.guardando.set(true);
    const cuerpo = {
      titulo: this.titulo.trim(),
      descripcion: this.descripcion.trim() || null,
      duracionMin: this.duracionMin,
      disponibilidad,
    };
    try {
      const a = this.editando();
      if (a) await this.api.patch(`/citas/agendas/${a.id}`, cuerpo);
      else await this.api.post('/citas/agendas', cuerpo);
      this.enFormulario.set(false);
      this.toast.add({ severity: 'success', summary: 'Agenda de citas guardada' });
      await this.cargar();
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

function gridVacio(): DiaGrid[] {
  return Array.from({ length: 7 }, () => ({ activo: false, desde: '09:00', hasta: '12:00' }));
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
