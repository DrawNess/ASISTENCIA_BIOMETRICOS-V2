import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../core/api.service';
import { DIAS_SEMANA, type HorarioSemanalDto } from '../../core/horarios.types';

/** Un dia del grid estilo V1: horas directas. */
interface GridDia {
  laborable: boolean;
  entrada: string;
  salidaAlmuerzo: string;
  entradaAlmuerzo: string;
  salida: string;
}

/** Editor de horarios semanales tipo grid (una fila por dia, horas directas). */
@Component({
  selector: 'app-horarios-config',
  imports: [
    FormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    CheckboxModule,
    TagModule,
  ],
  templateUrl: './horarios-config.html',
})
export class HorariosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly horarios = signal<HorarioSemanalDto[]>([]);
  readonly cargando = signal(true);
  readonly modal = signal(false);
  readonly editando = signal<HorarioSemanalDto | null>(null);
  readonly nombre = signal('');
  readonly guardando = signal(false);
  readonly grid = signal<GridDia[]>(nuevaSemana());

  readonly dias = DIAS_SEMANA;

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.horarios.set(await this.api.get<HorarioSemanalDto[]>('/horarios/semanales'));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Resumen compacto de un dia para la tabla (o null si descanso). */
  horasDia(h: HorarioSemanalDto, dia: number): { entrada: string; rango: string } | null {
    const bloques = h.dias.find((d) => d.diaSemana === dia)?.turno?.bloques;
    if (!bloques || bloques.length === 0) return null;
    const entrada = bloques[0]!.horaInicio;
    const salida = bloques[bloques.length - 1]!.horaFin;
    return { entrada, rango: `${entrada}–${salida}` };
  }

  nuevo(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.grid.set(nuevaSemana());
    this.modal.set(true);
  }

  editar(h: HorarioSemanalDto): void {
    this.editando.set(h);
    this.nombre.set(h.nombre);
    const semana = nuevaSemana().map(() => vacio());
    for (const d of h.dias) {
      const g = semana[d.diaSemana];
      const bloques = d.turno?.bloques ?? [];
      if (!g || !d.turnoId || bloques.length === 0) continue;
      g.laborable = true;
      g.entrada = bloques[0]!.horaInicio;
      if (bloques.length >= 2) {
        g.salidaAlmuerzo = bloques[0]!.horaFin;
        g.entradaAlmuerzo = bloques[1]!.horaInicio;
        g.salida = bloques[1]!.horaFin;
      } else {
        g.salida = bloques[0]!.horaFin;
      }
    }
    this.grid.set(semana);
    this.modal.set(true);
  }

  setDia(dia: number, patch: Partial<GridDia>): void {
    this.grid.update((s) => s.map((g, i) => (i === dia ? { ...g, ...patch } : g)));
  }

  /** Copia el horario del lunes a martes-viernes (el caso mas comun). */
  copiarLaV(): void {
    const lunes = this.grid()[0];
    if (!lunes) return;
    this.grid.update((s) => s.map((g, i) => (i >= 1 && i <= 4 ? { ...lunes } : g)));
    this.toast.add({ severity: 'info', summary: 'Lunes copiado a martes-viernes' });
  }

  async guardar(): Promise<void> {
    if (!this.nombre().trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponle un nombre al horario' });
      return;
    }
    const dias = this.grid().map((g, diaSemana) => ({
      diaSemana,
      laborable: g.laborable,
      entrada: g.entrada || null,
      salidaAlmuerzo: g.salidaAlmuerzo || null,
      entradaAlmuerzo: g.entradaAlmuerzo || null,
      salida: g.salida || null,
    }));
    const payload = { nombre: this.nombre().trim(), dias };
    const h = this.editando();
    this.guardando.set(true);
    try {
      if (h) await this.api.patch(`/horarios/semanales/${h.id}/grid`, payload);
      else await this.api.post('/horarios/semanales/grid', payload);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Horario guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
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

function vacio(): GridDia {
  return { laborable: false, entrada: '', salidaAlmuerzo: '', entradaAlmuerzo: '', salida: '' };
}

/** Semana nueva: lunes-sabado laborable (a completar horas), domingo descanso. */
function nuevaSemana(): GridDia[] {
  return [0, 1, 2, 3, 4, 5, 6].map((i) => ({ ...vacio(), laborable: i <= 5 }));
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
