import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { PomodoroService, SONIDOS, type FasePomodoro } from '../../core/pomodoro.service';
import { colorPrioridad, type TareaDto } from '../agenda/agenda.types';
import type { KpiDia } from '../dashboard/dashboard-base';

interface ResumenAgendaDto {
  hoy: string;
  tareasHoy: number;
  tareasVencidas: number;
  pendientesTotal: number;
  proximosEventos: Array<{
    id: number;
    titulo: string;
    tipo?: string;
    inicia: string;
    lugar: string | null;
    todoElDia: boolean;
  }>;
}

interface PermisoLite {
  id: number;
  tipo: string;
  fechaDesde: string;
  fechaHasta: string;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
}

const ESTADO_PERMISO: Record<PermisoLite['estado'], { label: string; sev: string }> = {
  solicitado: { label: 'Esperando al jefe', sev: 'warn' },
  aprobado_jefe: { label: 'Esperando a RRHH', sev: 'warn' },
  aprobado: { label: 'Aprobado', sev: 'success' },
  rechazado: { label: 'Rechazado', sev: 'danger' },
  cancelado: { label: 'Cancelado', sev: 'secondary' },
};

const ROL_MARCA: Record<string, string> = {
  entrada_jornada: 'Entrada',
  salida_descanso: 'Salida al descanso',
  entrada_descanso: 'Vuelta del descanso',
  salida_jornada: 'Salida',
};

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/**
 * Inicio tipo portal: mi dia (marcas de hoy), mis tareas, proximos eventos,
 * permisos y estado del equipo (para jefes), mas el Pomodoro general.
 * El analisis pesado vive en /dashboard; aca va lo accionable del dia.
 */
@Component({
  selector: 'app-inicio',
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TagModule,
  ],
  templateUrl: './inicio.html',
})
export class Inicio implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  protected readonly pomo = inject(PomodoroService);
  private readonly toast = inject(MessageService);

  readonly resumen = signal<ResumenAgendaDto | null>(null);
  readonly tareas = signal<TareaDto[]>([]);
  readonly miDia = signal<DiaReporteDto | null>(null);
  readonly vinculado = signal(true);
  readonly permisos = signal<PermisoLite[]>([]);
  readonly equipoHoy = signal<(KpiDia & { horasExtra: number }) | null>(null);
  readonly cargando = signal(true);

  quickTitulo = '';
  readonly creandoQuick = signal(false);

  readonly colorPrioridad = colorPrioridad;
  readonly duracionesFoco = [15, 25, 30, 45, 50];
  readonly duracionesDescanso = [5, 10, 15, 20];
  readonly sonidos = SONIDOS;
  readonly volumenes = [0, 20, 40, 60, 80, 100];
  readonly fases: Array<{ value: FasePomodoro; label: string }> = [
    { value: 'foco', label: 'Pomodoro' },
    { value: 'descanso', label: 'Descanso' },
    { value: 'descansoLargo', label: 'Descanso largo' },
  ];
  readonly mostrandoAjustes = signal(false);

  readonly esGestion = computed(() =>
    ['jefe_area', 'rrhh', 'admin'].includes(this.auth.rol() ?? ''),
  );

  /** Vencidas primero, despues las de hoy y las sin fecha; hasta 6. */
  readonly tareasDelDia = computed(() => {
    const hoy = this.resumen()?.hoy ?? '';
    const clave = (t: TareaDto) => {
      const f = t.fechaLimite?.slice(0, 10);
      if (f && f < hoy) return 0;
      if (f === hoy) return 1;
      return 2;
    };
    return [...this.tareas()].sort((a, b) => clave(a) - clave(b)).slice(0, 6);
  });

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const resumen = await this.api.get<ResumenAgendaDto>('/agenda/resumen');
      this.resumen.set(resumen);
      const hoy = resumen.hoy;
      const [tareas, asistencia, permisos, metricas] = await Promise.all([
        this.api.get<TareaDto[]>('/tareas/mias', { estado: 'pendiente' }).catch(() => []),
        this.api
          .get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', {
            desde: hoy,
            hasta: hoy,
          })
          .catch(() => null),
        this.api.get<PermisoLite[]>('/permisos/mios').catch(() => []),
        this.esGestion()
          ? this.api
              .get<{ hoy: KpiDia & { horasExtra: number } }>('/dashboard/metricas', { dia: hoy })
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      this.tareas.set(tareas);
      this.vinculado.set(asistencia?.vinculado ?? false);
      this.miDia.set(asistencia?.empleado?.dias.find((d) => d.fecha === hoy) ?? null);
      this.permisos.set(permisos.slice(0, 3));
      this.equipoHoy.set(metricas?.hoy ?? null);
    } finally {
      this.cargando.set(false);
    }
  }

  // ---------- tareas ----------

  async quickAdd(): Promise<void> {
    const titulo = this.quickTitulo.trim();
    if (!titulo) return;
    this.creandoQuick.set(true);
    try {
      await this.api.post('/tareas', { titulo });
      this.quickTitulo = '';
      this.tareas.set(
        await this.api.get<TareaDto[]>('/tareas/mias', { estado: 'pendiente' }).catch(() => []),
      );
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

  vencida(t: TareaDto): boolean {
    const hoy = this.resumen()?.hoy ?? '';
    const f = t.fechaLimite?.slice(0, 10);
    return !!f && f < hoy;
  }

  // ---------- mi dia ----------

  rolMarca(rol: string): string {
    return ROL_MARCA[rol] ?? rol.replace(/_/g, ' ');
  }

  hora(v: string | null): string {
    return v ? v.slice(0, 5) : '-';
  }

  // ---------- permisos / eventos ----------

  estadoPermiso(p: PermisoLite) {
    return ESTADO_PERMISO[p.estado] ?? { label: p.estado, sev: 'secondary' };
  }

  tipoPermiso(t: string): string {
    return t.replace(/_/g, ' ');
  }

  colorEvento(tipo?: string): string {
    return tipo === 'cita' ? '#21b0a0' : '#004ab1';
  }

  // ---------- pomodoro ----------

  elegirFase(fase: FasePomodoro): void {
    this.pomo.elegirFase(fase);
  }

  fechaLarga(): string {
    const d = new Date();
    return `${DIAS_SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
