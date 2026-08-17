import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import type { PatronDto, TurnoDto } from '../../core/horarios.types';

/** Editor de patrones rotativos: secuencia de turnos que se repite (ej. 6x2, mañana/tarde/noche). */
@Component({
  selector: 'app-patrones-config',
  imports: [FormsModule, TableModule, DialogModule, ButtonModule, InputTextModule, SelectModule],
  templateUrl: './patrones-config.html',
})
export class PatronesConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly patrones = signal<PatronDto[]>([]);
  readonly cargando = signal(true);
  readonly modal = signal(false);
  readonly editando = signal<PatronDto | null>(null);
  readonly nombre = signal('');
  readonly dias = signal<Array<number | null>>([null, null]);
  readonly opcTurnos = signal<Array<{ label: string; value: number | null }>>([]);
  private turnosById = new Map<number, string>();

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [patrones, turnos] = await Promise.all([
        this.api.get<PatronDto[]>('/horarios/patrones'),
        this.api.get<TurnoDto[]>('/horarios/turnos'),
      ]);
      this.patrones.set(patrones);
      this.turnosById = new Map(turnos.map((t) => [t.id, t.nombre]));
      this.opcTurnos.set([
        { label: 'Descanso', value: null },
        ...turnos.map((t) => ({ label: t.nombre, value: t.id })),
      ]);
    } finally {
      this.cargando.set(false);
    }
  }

  resumen(p: PatronDto): string {
    return p.dias.map((d) => d.turno?.nombre ?? 'Descanso').join(' → ');
  }
  nombreTurno(id: number | null): string {
    return id === null ? 'Descanso' : (this.turnosById.get(id) ?? '?');
  }

  nuevo(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.dias.set([null, null]);
    this.modal.set(true);
  }
  editar(p: PatronDto): void {
    this.editando.set(p);
    this.nombre.set(p.nombre);
    this.dias.set([...p.dias].sort((a, b) => a.indice - b.indice).map((d) => d.turnoId));
    this.modal.set(true);
  }
  agregarDia(): void {
    this.dias.update((d) => [...d, null]);
  }
  quitarDia(i: number): void {
    this.dias.update((d) => d.filter((_, idx) => idx !== i));
  }
  setDia(i: number, turnoId: number | null): void {
    this.dias.update((d) => d.map((v, idx) => (idx === i ? turnoId : v)));
  }

  async guardar(): Promise<void> {
    if (!this.nombre().trim() || this.dias().length < 1) {
      this.toast.add({ severity: 'warn', summary: 'Nombre y al menos un dia' });
      return;
    }
    const payload = {
      nombre: this.nombre().trim(),
      dias: this.dias().map((turnoId) => ({ turnoId })),
    };
    const p = this.editando();
    try {
      if (p) await this.api.patch(`/horarios/patrones/${p.id}`, payload);
      else await this.api.post('/horarios/patrones', payload);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async borrar(p: PatronDto): Promise<void> {
    try {
      await this.api.del(`/horarios/patrones/${p.id}`);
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
