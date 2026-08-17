import { Component, effect, inject, input, model, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../core/api.service';
import type { AsignacionDto, HorarioSemanalDto, PatronDto } from '../../core/horarios.types';

/** Asignar horario semanal o patron rotativo a un empleado, con vigencia (F3). */
@Component({
  selector: 'app-asignar-horario',
  imports: [
    DatePipe,
    FormsModule,
    DialogModule,
    ButtonModule,
    SelectModule,
    DatePickerModule,
    TagModule,
  ],
  templateUrl: './asignar-horario.html',
})
export class AsignarHorario {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  readonly empleadoId = input<number | null>(null);
  readonly nombre = input('');

  readonly asignaciones = signal<AsignacionDto[]>([]);
  readonly horarios = signal<HorarioSemanalDto[]>([]);
  readonly patrones = signal<PatronDto[]>([]);
  readonly tipo = signal<'horario' | 'patron'>('horario');
  readonly horarioId = signal<number | null>(null);
  readonly patronId = signal<number | null>(null);
  readonly desde = signal<Date>(new Date());
  readonly ancla = signal<Date>(new Date());
  readonly guardando = signal(false);

  constructor() {
    effect(() => {
      if (this.visible() && this.empleadoId()) void this.cargar();
    });
  }

  private async cargar(): Promise<void> {
    const id = this.empleadoId();
    if (!id) return;
    const [asignaciones, horarios, patrones] = await Promise.all([
      this.api.get<AsignacionDto[]>(`/horarios/empleado/${id}`),
      this.api.get<HorarioSemanalDto[]>('/horarios/semanales'),
      this.api.get<PatronDto[]>('/horarios/patrones'),
    ]);
    this.asignaciones.set(asignaciones);
    this.horarios.set(horarios);
    this.patrones.set(patrones);
  }

  async asignar(): Promise<void> {
    const id = this.empleadoId();
    if (!id) return;
    const esHorario = this.tipo() === 'horario';
    if (esHorario && !this.horarioId()) {
      this.toast.add({ severity: 'warn', summary: 'Elige un horario' });
      return;
    }
    if (!esHorario && !this.patronId()) {
      this.toast.add({ severity: 'warn', summary: 'Elige un patron' });
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.post('/horarios/empleado', {
        empleadoId: id,
        desde: iso(this.desde()),
        horarioId: esHorario ? this.horarioId() : null,
        patronId: esHorario ? null : this.patronId(),
        patronAncla: esHorario ? null : iso(this.ancla()),
      });
      this.toast.add({ severity: 'success', summary: 'Horario asignado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  async quitar(a: AsignacionDto): Promise<void> {
    try {
      await this.api.del(`/horarios/empleado/asignacion/${a.id}`);
      this.toast.add({ severity: 'success', summary: 'Quitada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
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
