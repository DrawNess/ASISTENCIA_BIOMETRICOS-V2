import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../core/api.service';
import { DIAS_SEMANA, type HorarioSemanalDto, type TurnoDto } from '../../core/horarios.types';

/** Editor de horarios semanales: turno por dia de la semana (F3). */
@Component({
  selector: 'app-horarios-config',
  imports: [
    FormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TagModule,
  ],
  templateUrl: './horarios-config.html',
})
export class HorariosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly horarios = signal<HorarioSemanalDto[]>([]);
  readonly turnos = signal<TurnoDto[]>([]);
  readonly cargando = signal(true);
  readonly modal = signal(false);
  readonly editando = signal<HorarioSemanalDto | null>(null);
  readonly nombre = signal('');
  /** turnoId por dia 0..6 (null = descanso) */
  readonly diasTurno = signal<Array<number | null>>([null, null, null, null, null, null, null]);

  readonly dias = DIAS_SEMANA;
  readonly opcTurnos = signal<Array<{ label: string; value: number | null }>>([]);

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [horarios, turnos] = await Promise.all([
        this.api.get<HorarioSemanalDto[]>('/horarios/semanales'),
        this.api.get<TurnoDto[]>('/horarios/turnos'),
      ]);
      this.horarios.set(horarios);
      this.turnos.set(turnos);
      this.opcTurnos.set([
        { label: 'Descanso', value: null },
        ...turnos.map((t) => ({ label: t.nombre, value: t.id })),
      ]);
    } finally {
      this.cargando.set(false);
    }
  }

  turnoNombre(h: HorarioSemanalDto, dia: number): string {
    return h.dias.find((d) => d.diaSemana === dia)?.turno?.nombre ?? '—';
  }

  nuevo(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.diasTurno.set([null, null, null, null, null, null, null]);
    this.modal.set(true);
  }

  editar(h: HorarioSemanalDto): void {
    this.editando.set(h);
    this.nombre.set(h.nombre);
    const arr: Array<number | null> = [null, null, null, null, null, null, null];
    for (const d of h.dias) arr[d.diaSemana] = d.turnoId;
    this.diasTurno.set(arr);
    this.modal.set(true);
  }

  setDia(dia: number, turnoId: number | null): void {
    this.diasTurno.update((a) => a.map((v, i) => (i === dia ? turnoId : v)));
  }

  async guardar(): Promise<void> {
    if (!this.nombre().trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponle un nombre' });
      return;
    }
    const dias = this.diasTurno().map((turnoId, diaSemana) => ({ diaSemana, turnoId }));
    const payload = { nombre: this.nombre().trim(), dias };
    const h = this.editando();
    try {
      if (h) await this.api.patch(`/horarios/semanales/${h.id}`, payload);
      else await this.api.post('/horarios/semanales', payload);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async marcarDefault(h: HorarioSemanalDto): Promise<void> {
    try {
      await this.api.post(`/horarios/semanales/${h.id}/default`, {});
      this.toast.add({ severity: 'success', summary: 'Es el horario por defecto' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async borrar(h: HorarioSemanalDto): Promise<void> {
    try {
      await this.api.del(`/horarios/semanales/${h.id}`);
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
