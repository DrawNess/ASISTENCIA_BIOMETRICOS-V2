import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../core/api.service';
import { horasTurno, type BloqueDto, type TurnoDto } from '../../core/horarios.types';

/** Editor de turnos con N bloques (F3): jornada corrida, con almuerzo, nocturno, doble turno. */
@Component({
  selector: 'app-turnos-config',
  imports: [FormsModule, TableModule, DialogModule, ButtonModule, InputTextModule, TagModule],
  templateUrl: './turnos-config.html',
})
export class TurnosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly turnos = signal<TurnoDto[]>([]);
  readonly cargando = signal(true);
  readonly modal = signal(false);
  readonly editando = signal<TurnoDto | null>(null);
  readonly nombre = signal('');
  readonly bloques = signal<BloqueDto[]>([]);

  readonly horasTurno = horasTurno;

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.turnos.set(await this.api.get<TurnoDto[]>('/horarios/turnos'));
    } finally {
      this.cargando.set(false);
    }
  }

  nocturno(t: TurnoDto): boolean {
    return t.bloques.some((b) => b.horaFin <= b.horaInicio);
  }

  nuevo(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.bloques.set([{ horaInicio: '08:00', horaFin: '17:00' }]);
    this.modal.set(true);
  }

  editar(t: TurnoDto): void {
    this.editando.set(t);
    this.nombre.set(t.nombre);
    this.bloques.set(t.bloques.map((b) => ({ horaInicio: b.horaInicio, horaFin: b.horaFin })));
    this.modal.set(true);
  }

  agregarBloque(): void {
    this.bloques.update((b) => [...b, { horaInicio: '14:00', horaFin: '18:00' }]);
  }
  quitarBloque(i: number): void {
    this.bloques.update((b) => b.filter((_, idx) => idx !== i));
  }
  setBloque(i: number, campo: 'horaInicio' | 'horaFin', valor: string): void {
    this.bloques.update((b) => b.map((x, idx) => (idx === i ? { ...x, [campo]: valor } : x)));
  }

  async guardar(): Promise<void> {
    const nombre = this.nombre().trim();
    const bloques = this.bloques();
    if (!nombre || bloques.length === 0) {
      this.toast.add({ severity: 'warn', summary: 'Completa nombre y al menos un bloque' });
      return;
    }
    const valida = bloques.every(
      (b) =>
        /^([01]\d|2[0-3]):[0-5]\d$/.test(b.horaInicio) &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(b.horaFin),
    );
    if (!valida) {
      this.toast.add({ severity: 'warn', summary: 'Horas invalidas (HH:MM)' });
      return;
    }
    const payload = { nombre, bloques };
    const t = this.editando();
    try {
      if (t) await this.api.patch(`/horarios/turnos/${t.id}`, payload);
      else await this.api.post('/horarios/turnos', payload);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async borrar(t: TurnoDto): Promise<void> {
    try {
      await this.api.del(`/horarios/turnos/${t.id}`);
      this.toast.add({ severity: 'success', summary: 'Borrado' });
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
