import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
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
import { AnuncioCard, type AnuncioDto } from '../anuncios/anuncio-card';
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
  medioDia: boolean;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
}

/** Celda del mini calendario de permisos (estilo Bizneo). */
interface DiaMini {
  fecha: string;
  dia: number;
  delMes: boolean;
  esHoy: boolean;
  estado: 'aprobado' | 'pendiente' | null;
}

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
    AnuncioCard,
  ],
  templateUrl: './inicio.html',
})
export class Inicio implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  protected readonly pomo = inject(PomodoroService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);

  readonly resumen = signal<ResumenAgendaDto | null>(null);
  readonly tareas = signal<TareaDto[]>([]);
  readonly miDia = signal<DiaReporteDto | null>(null);
  readonly vinculado = signal(true);
  readonly permisos = signal<PermisoLite[]>([]);
  readonly anuncios = signal<AnuncioDto[]>([]);
  readonly nuevosAnuncios = signal<Set<number>>(new Set());
  readonly puedoPublicar = signal(false);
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

  // ---------- mi calendario (permisos) ----------

  readonly mesMini = signal<{ anio: number; mes: number }>(mesDeHoy());
  readonly diasSemanaMini = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

  /** Que dias del anio tienen permiso y en que estado (aprobado pisa pendiente). */
  private readonly estadoPorDia = computed(() => {
    const mapa = new Map<string, 'aprobado' | 'pendiente'>();
    for (const p of this.permisos()) {
      const estado =
        p.estado === 'aprobado'
          ? ('aprobado' as const)
          : p.estado === 'solicitado' || p.estado === 'aprobado_jefe'
            ? ('pendiente' as const)
            : null;
      if (!estado) continue;
      let d = new Date(`${p.fechaDesde.slice(0, 10)}T12:00:00`);
      const fin = new Date(`${p.fechaHasta.slice(0, 10)}T12:00:00`);
      for (let paso = 0; d <= fin && paso < 370; paso++) {
        const fecha = isoDe(d);
        if (estado === 'aprobado' || !mapa.has(fecha)) mapa.set(fecha, estado);
        d = new Date(d.getTime() + 86_400_000);
      }
    }
    return mapa;
  });

  /** Las 6 semanas del mes visible, arrancando en lunes. */
  readonly diasMini = computed<DiaMini[]>(() => {
    const { anio, mes } = this.mesMini();
    const corrimiento = (new Date(anio, mes, 1).getDay() + 6) % 7;
    const estados = this.estadoPorDia();
    const hoy = this.resumen()?.hoy ?? isoDe(new Date());
    const celdas: DiaMini[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(anio, mes, 1 - corrimiento + i);
      const fecha = isoDe(d);
      celdas.push({
        fecha,
        dia: d.getDate(),
        delMes: d.getMonth() === mes,
        esHoy: fecha === hoy,
        estado: estados.get(fecha) ?? null,
      });
    }
    return celdas;
  });

  /** Dias de permiso del anio en curso: aprobados y en tramite. */
  readonly resumenPermisos = computed(() => {
    const anio = String(new Date().getFullYear());
    let aprobado = 0;
    let pendiente = 0;
    for (const p of this.permisos()) {
      if (!p.fechaDesde.startsWith(anio)) continue;
      const dias = p.medioDia ? 0.5 : diasEntre(p.fechaDesde, p.fechaHasta);
      if (p.estado === 'aprobado') aprobado += dias;
      else if (p.estado === 'solicitado' || p.estado === 'aprobado_jefe') pendiente += dias;
    }
    return { aprobado, pendiente };
  });

  tituloMesMini(): string {
    const { anio, mes } = this.mesMini();
    return `${MESES[mes]} ${anio}`;
  }

  moverMesMini(paso: number): void {
    const { anio, mes } = this.mesMini();
    const d = new Date(anio, mes + paso, 1);
    this.mesMini.set({ anio: d.getFullYear(), mes: d.getMonth() });
  }

  formatoDias(n: number): string {
    return `${n % 1 ? n.toFixed(1) : n}d`;
  }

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
    this.reloj = setInterval(() => this.ahora.set(new Date()), 1000);
    void this.api
      .get<{ empresa: boolean; areas: unknown[] }>('/anuncios/destinos')
      .then((d) => this.puedoPublicar.set(d.empresa || d.areas.length > 0))
      .catch(() => undefined);
  }

  /** El feed del centro: los ultimos anuncios; verlos aca cuenta como visto. */
  private async cargarAnuncios(): Promise<void> {
    const lista = await this.api.get<AnuncioDto[]>('/anuncios').catch(() => [] as AnuncioDto[]);
    // dos filas de dos, como el tablon de Bizneo; el resto vive en Ver todo
    const feed = lista.slice(0, 4);
    this.anuncios.set(feed);
    this.nuevosAnuncios.set(new Set(feed.filter((a) => !a.loVi).map((a) => a.id)));
    const sinVer = feed.filter((a) => !a.loVi).map((a) => a.id);
    if (sinVer.length) {
      void this.api.post('/anuncios/vistos', { ids: sinVer }).catch(() => undefined);
    }
  }

  recargarAnuncios(): void {
    void this.cargarAnuncios();
  }

  /** Editar se hace en la pagina del tablon. */
  irAlTablon(): void {
    void this.router.navigate(['/anuncios']);
  }

  ngOnDestroy(): void {
    if (this.reloj !== null) clearInterval(this.reloj);
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const resumen = await this.api.get<ResumenAgendaDto>('/agenda/resumen');
      this.resumen.set(resumen);
      const hoy = resumen.hoy;
      const [tareas, asistencia, permisos, , metricas] = await Promise.all([
        this.api.get<TareaDto[]>('/tareas/mias', { estado: 'pendiente' }).catch(() => []),
        this.api
          .get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', {
            desde: hoy,
            hasta: hoy,
          })
          .catch(() => null),
        this.api.get<PermisoLite[]>('/permisos/mios').catch(() => []),
        this.cargarAnuncios().then(() => null),
        this.esGestion()
          ? this.api
              .get<{ hoy: KpiDia & { horasExtra: number } }>('/dashboard/metricas', { dia: hoy })
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      this.tareas.set(tareas);
      this.vinculado.set(asistencia?.vinculado ?? false);
      this.miDia.set(asistencia?.empleado?.dias.find((d) => d.fecha === hoy) ?? null);
      this.permisos.set(permisos);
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

  /** Tic de a un segundo para el cronometro de la jornada. */
  private readonly ahora = signal(new Date());
  private reloj: ReturnType<typeof setInterval> | null = null;

  /**
   * Cronometro de jornada a partir de las marcas de hoy: corre desde la
   * entrada, se congela en el descanso y al marcar la salida queda el total
   * (el descanso marcado se descuenta).
   */
  readonly jornada = computed(() => {
    const dia = this.miDia();
    if (!dia || !this.vinculado()) return null;
    const marca = (rol: string) =>
      dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? null;
    const entrada = marca('entrada_jornada');
    if (!entrada) {
      // sin entrada no hay nada que cronometrar; solo se muestra en dia laborable
      return dia.laborable ? { estado: 'sin_entrada' as const, ms: 0, entrada: null } : null;
    }
    const e1 = horaDeHoy(entrada)!;
    const s1 = horaDeHoy(marca('salida_descanso'));
    const e2 = horaDeHoy(marca('entrada_descanso'));
    const s2 = horaDeHoy(marca('salida_jornada'));
    const ahora = this.ahora().getTime();

    let estado: 'trabajando' | 'descanso' | 'cerrada';
    let ms: number;
    if (s2) {
      estado = 'cerrada';
      ms = s1 && e2 ? s1 - e1 + (s2 - e2) : s2 - e1;
    } else if (e2) {
      estado = 'trabajando';
      ms = (s1 ?? e2) - e1 + (ahora - e2);
    } else if (s1) {
      estado = 'descanso';
      ms = s1 - e1;
    } else {
      estado = 'trabajando';
      ms = ahora - e1;
    }
    return { estado, ms: Math.max(0, ms), entrada };
  });

  formatoHms(ms: number): string {
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${dos(h)}:${dos(m)}:${dos(s)}`;
  }

  rolMarca(rol: string): string {
    return ROL_MARCA[rol] ?? rol.replace(/_/g, ' ');
  }

  hora(v: string | null): string {
    return v ? v.slice(0, 5) : '-';
  }

  // ---------- eventos ----------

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

function isoDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mesDeHoy(): { anio: number; mes: number } {
  const d = new Date();
  return { anio: d.getFullYear(), mes: d.getMonth() };
}

/** 'HH:MM' de hoy -> timestamp en ms (null si no hay marca). */
function horaDeHoy(hhmm: string | null): number | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d.getTime();
}

/** Dias calendario del rango, ambos inclusive (mediodia para esquivar DST). */
function diasEntre(desde: string, hasta: string): number {
  const a = new Date(`${desde.slice(0, 10)}T12:00:00`);
  const b = new Date(`${hasta.slice(0, 10)}T12:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
}
