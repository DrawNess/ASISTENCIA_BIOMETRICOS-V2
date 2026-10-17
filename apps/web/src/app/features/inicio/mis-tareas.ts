import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import type { TareaDto } from '../agenda/agenda.types';
import { isoDe, MESES, msg, sumarDias } from './inicio-util';

/** Mis tareas pendientes: vencidas primero, despues las de hoy; crear y completar sin salir. */
@Component({
  selector: 'app-mis-tareas',
  imports: [FormsModule, RouterLink],
  templateUrl: './mis-tareas.html',
  host: { style: 'display: contents' },
})
export class MisTareas implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly hoy = input<string | null>(null);

  private readonly tareas = signal<TareaDto[]>([]);
  readonly tareasListas = signal(false);
  quickTitulo = '';
  readonly creandoQuick = signal(false);
  /** Nueva tarea en linea (boton "Nueva"). */
  readonly creandoTarea = signal(false);
  private readonly inputNuevaTarea = viewChild<ElementRef<HTMLInputElement>>('nuevaTarea');

  ngOnInit(): void {
    void this.cargar().finally(() => this.tareasListas.set(true));
  }

  private async cargar(): Promise<void> {
    this.tareas.set(
      await this.api.get<TareaDto[]>('/tareas/mias', { estado: 'pendiente' }).catch(() => []),
    );
  }

  /** Vencidas primero, despues las de hoy y las sin fecha; hasta 6. */
  readonly tareasDelDia = computed(() => {
    const hoy = this.hoy() ?? '';
    const clave = (t: TareaDto) => {
      const f = t.fechaLimite?.slice(0, 10);
      if (f && f < hoy) return 0;
      if (f === hoy) return 1;
      return 2;
    };
    return [...this.tareas()].sort((a, b) => clave(a) - clave(b)).slice(0, 6);
  });

  async quickAdd(): Promise<void> {
    const titulo = this.quickTitulo.trim();
    if (!titulo) return;
    this.creandoQuick.set(true);
    try {
      await this.api.post('/tareas', { titulo });
      this.quickTitulo = '';
      this.creandoTarea.set(false);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo crear', detail: msg(e) });
    } finally {
      this.creandoQuick.set(false);
    }
  }

  async completar(t: TareaDto): Promise<void> {
    this.tareas.update((lista) => lista.filter((x) => x.id !== t.id));
    try {
      await this.api.post(`/tareas/${t.id}/completar`, {});
    } catch (e) {
      this.tareas.update((lista) => [t, ...lista]);
      this.toast.add({ severity: 'error', summary: 'No se pudo completar', detail: msg(e) });
    }
  }

  abrirNuevaTarea(): void {
    this.creandoTarea.set(!this.creandoTarea());
    if (this.creandoTarea()) setTimeout(() => this.inputNuevaTarea()?.nativeElement.focus());
  }

  /** Chip de la fecha limite: Vencida, Vence hoy, Mañana o "30 sep". */
  chipTarea(t: TareaDto): { texto: string; color: 'rojo' | 'naranja' | 'azul' | 'gris' } | null {
    const f = t.fechaLimite?.slice(0, 10);
    if (!f) return null;
    const hoy = this.hoy() ?? isoDe(new Date());
    if (f < hoy) return { texto: 'Vencida', color: 'rojo' };
    if (f === hoy) return { texto: 'Vence hoy', color: 'naranja' };
    if (f === sumarDias(hoy, 1)) return { texto: 'Mañana', color: 'azul' };
    const d = new Date(`${f}T12:00:00`);
    return { texto: `${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}`, color: 'gris' };
  }
}
