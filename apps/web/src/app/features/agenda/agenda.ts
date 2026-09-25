import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService, type MenuItem } from 'primeng/api';
import { SplitButtonModule } from 'primeng/splitbutton';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { TabsModule } from 'primeng/tabs';
import { SelectModule } from 'primeng/select';
import { FullCalendarComponent, FullCalendarModule } from '@fullcalendar/angular';
import type {
  CalendarOptions,
  DateSelectArg,
  EventClickArg,
  EventDropArg,
  EventInput,
} from '@fullcalendar/core';
import esLocale from '@fullcalendar/core/locales/es';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import multiMonthPlugin from '@fullcalendar/multimonth';
import interactionPlugin, { type EventResizeDoneArg } from '@fullcalendar/interaction';
import { ApiService } from '../../core/api.service';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { colorPrioridad, nombreDe, type TareaDto, type UsuarioMinDto } from './agenda.types';
import { TareaForm } from './tarea-form';
import { CrearAgenda, type EventoEdicion, type RangoSeleccion } from './crear-agenda';
import { MisCitas } from './mis-citas';

/** Item del calendario tal como lo manda la API. */
interface AgendaItem {
  id: string;
  tipo: 'tarea' | 'evento' | 'cita' | 'feriado' | 'permiso' | 'ocupado' | 'ausencia' | 'cumple';
  titulo: string;
  fecha?: string;
  fechaFin?: string;
  inicia?: string;
  termina?: string;
  todoElDia: boolean;
  color: string;
  editable: boolean;
  meta: Record<string, unknown>;
}

/**
 * Agenda: calendario dia/semana/mes/anio (crear arrastrando, como Google
 * Calendar) + panel de tareas. Capas: tareas, eventos, feriados y permisos.
 */
@Component({
  selector: 'app-agenda',
  imports: [
    DatePipe,
    FormsModule,
    ButtonModule,
    InputTextModule,
    CheckboxModule,
    TabsModule,
    SelectModule,
    FullCalendarModule,
    TareaForm,
    CrearAgenda,
    MisCitas, DialogModule, SplitButtonModule],
  templateUrl: './agenda.html',
})
export class Agenda implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);

  private readonly calendario = viewChild<FullCalendarComponent>('calendario');

  readonly mias = signal<TareaDto[]>([]);
  readonly equipo = signal<TareaDto[]>([]);
  readonly cargando = signal(true);
  readonly tab = signal('pendientes');

  quickTitulo = '';
  readonly creandoQuick = signal(false);

  readonly modal = signal(false);
  readonly editando = signal<TareaDto | null>(null);

  /** Ver la agenda de un companiero superpuesta (estilo Google). */
  readonly usuariosEmpresa = signal<UsuarioMinDto[]>([]);
  verDeId: number | null = null;

  readonly modalAgendar = signal(false);
  readonly mostrarMisCitas = signal(false);
  readonly rango = signal<RangoSeleccion | null>(null);
  readonly eventoEdit = signal<EventoEdicion | null>(null);
  // Suscripcion de la agenda al celular (ADR-027)
  readonly suscripcionAbierta = signal(false);
  readonly enlaceIcs = signal<string | null>(null);
  readonly copiado = signal(false);
  readonly regenerando = signal(false);

  /** Modulos de la agenda de la empresa: las citas se pueden apagar en Configuracion → Empresa. */
  readonly citas = signal(true);
  /** Con que tipo abrir el formulario desde "Nuevo". */
  readonly tipoInicial = signal<'tarea' | 'evento' | 'cita' | null>(null);
  /** Capa de cumpleanos de la gente cercana. Se recuerda en el navegador. */
  readonly verCumples = signal<boolean>(leerPreferencia('agenda.cumples', true));

  /** El menu del boton "Nuevo": tarea, evento y, si estan prendidas, cita. */
  readonly menuNuevo = computed<MenuItem[]>(() => [
    { label: 'Evento', icon: 'pi pi-calendar-plus', command: () => this.nuevo('evento') },
    { label: 'Tarea', icon: 'pi pi-check-square', command: () => this.nueva() },
    ...(this.citas() ? [{ label: 'Cita', icon: 'pi pi-clock', command: () => this.nuevo('cita') }] : []),
  ]);

  /** Ausencia tocada en el calendario: quien, que y cuando, con enlace al permiso. */
  readonly ausenciaDetalle = signal<Record<string, unknown> | null>(null);

  /** Capa del jefe: quien de mi equipo falta cada dia (permisos aprobados). Se recuerda en el navegador. */
  readonly verAusencias = signal<boolean>(leerPreferencia('agenda.ausencias', true));

  readonly colorPrioridad = colorPrioridad;
  readonly nombreDe = nombreDe;

  readonly esGestor = computed(() => {
    const rol = this.auth.usuario()?.rol;
    return this.auth.tiene('tareas.equipo') || this.auth.tiene('tareas.todas') || rol === 'jefe_area';
  });
  /** Ve las ausencias del equipo (o de todos). */
  readonly veEquipo = computed(() => this.auth.tiene('agenda.equipo') || this.auth.tiene('agenda.todos'));

  readonly companieros = computed(() =>
    this.usuariosEmpresa().filter((x) => x.id !== this.auth.usuario()?.id),
  );

  readonly pendientes = computed(() => this.mias().filter((t) => t.estado === 'pendiente'));
  readonly completadas = computed(() => this.mias().filter((t) => t.estado === 'completada'));
  readonly hoy = hoyIso();

  /**
   * Opciones de FullCalendar como propiedad comun, nunca signal/computed:
   * recrear el objeto reinstancia el calendario entero.
   */
  readonly opcionesCalendario: CalendarOptions = {
    plugins: [dayGridPlugin, timeGridPlugin, listPlugin, multiMonthPlugin, interactionPlugin],
    locale: esLocale,
    initialView: typeof window !== 'undefined' && window.innerWidth < 768 ? 'listWeek' : 'dayGridMonth',
    headerToolbar: {
      left: 'today prev,next title',
      center: '',
      right: 'multiMonthYear,dayGridMonth,timeGridWeek,timeGridDay,listWeek',
    },
    stickyHeaderDates: true,
    buttonText: { list: 'Lista' },
    // Escritorio: alto de ventana con scroll interno (como Google); celular: natural
    height:
      typeof window !== 'undefined' && window.innerWidth >= 768
        ? 'calc(100dvh - 150px)'
        : 'auto',
    expandRows: true,
    views: {
      timeGridWeek: { dayHeaderFormat: { weekday: 'short', day: 'numeric', omitCommas: true } },
      timeGridDay: { dayHeaderFormat: { weekday: 'long', day: 'numeric', month: 'long' } },
    },
    firstDay: 1,
    dayMaxEvents: 3,
    nowIndicator: true,
    // crear arrastrando (en celular: manteniendo apretado)
    selectable: true,
    selectMirror: true,
    selectLongPressDelay: 250,
    eventLongPressDelay: 250,
    longPressDelay: 250,
    // mover lo propio arrastrando; cada item dice si se puede (editable)
    editable: true,
    events: (info, exito, fallo) => {
      const rango = {
        desde: info.startStr.slice(0, 10),
        hasta: isoDe(new Date(info.end.getTime() - 1)),
      };
      const propios = this.api.get<AgendaItem[]>('/agenda', rango);
      const ajenos = this.verDeId
        ? this.api.get<AgendaItem[]>(`/agenda/de/${this.verDeId}`, rango).catch(() => [])
        : Promise.resolve([] as AgendaItem[]);
      // Ausencias de mi equipo: solo para quien tiene equipo, y si la capa esta prendida.
      const ausencias =
        this.esGestor() && this.verAusencias()
          ? this.api.get<AgendaItem[]>('/agenda/ausencias', rango).catch(() => [])
          : Promise.resolve([] as AgendaItem[]);
      const cumples = this.verCumples()
        ? this.api.get<AgendaItem[]>('/agenda/cumpleanos', rango).catch(() => [])
        : Promise.resolve([] as AgendaItem[]);
      Promise.all([propios, ajenos, ausencias, cumples])
        .then(([mios, otros, faltan, festejan]) =>
          exito([
            ...mios.map(aEvento),
            ...otros.map((i) => ({ ...aEvento(i), classNames: ['ajeno'], editable: false })),
            ...faltan.map((i) => ({ ...aEvento(i), classNames: ['ausencia'], editable: false })),
            ...festejan.map((i) => ({ ...aEvento(i), classNames: ['cumple'], editable: false })),
          ]),
        )
        .catch((e) => fallo(e as Error));
    },
    select: (info) => this.alSeleccionar(info),
    eventClick: (info) => this.alClickearItem(info),
    // Tooltip nativo: en la vista de anio las etiquetas se cortan y asi se lee entero.
    eventDidMount: (info) => {
      info.el.title = (info.event.extendedProps['tooltip'] as string | undefined) ?? info.event.title;
    },
    eventDrop: (info) => void this.alMoverItem(info),
    eventResize: (info) => void this.alEstirarEvento(info),
  };

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async abrirSuscripcion(): Promise<void> {
    this.suscripcionAbierta.set(true);
    this.copiado.set(false);
    if (this.enlaceIcs()) return;
    try {
      const r = await this.api.post<{ ruta: string }>('/agenda/ics/enlace', {});
      this.enlaceIcs.set(`${window.location.origin}${r.ruta}`);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo crear el enlace', detail: msg(e) });
    }
  }

  async copiarEnlace(): Promise<void> {
    const url = this.enlaceIcs();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 2500);
    } catch {
      this.toast.add({ severity: 'warn', summary: 'Copialo a mano', detail: url, life: 10000 });
    }
  }

  async regenerarEnlace(): Promise<void> {
    this.regenerando.set(true);
    try {
      const r = await this.api.post<{ ruta: string }>('/agenda/ics/enlace/regenerar', {});
      this.enlaceIcs.set(`${window.location.origin}${r.ruta}`);
      this.copiado.set(false);
      this.toast.add({ severity: 'success', summary: 'Enlace nuevo', detail: 'El anterior ya no funciona. Vuelve a agregarlo en tu celular.', life: 7000 });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.regenerando.set(false);
    }
  }

  /** Tras separar una ocurrencia, se abre el evento nuevo para editarlo. */
  async abrirEventoPorId(id: number): Promise<void> {
    try {
      const d = await this.api.get<{ id: number; titulo: string; descripcion: string | null; lugar: string | null; inicia: string; termina: string; todoElDia: boolean }>(`/eventos/${id}`);
      this.eventoEdit.set({
        eventoId: d.id,
        titulo: d.titulo,
        descripcion: d.descripcion,
        lugar: d.lugar,
        inicia: d.inicia,
        termina: d.termina,
        todoElDia: d.todoElDia,
        editable: true,
      });
      this.rango.set(null);
      this.modalAgendar.set(true);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo abrir', detail: msg(e) });
    }
  }

  /** Del detalle de la ausencia al permiso completo (el jefe lo puede leer). */
  abrirPermiso(): void {
    const id = this.ausenciaDetalle()?.['permisoId'];
    this.ausenciaDetalle.set(null);
    if (typeof id === 'number') void this.router.navigate(['/permisos', id]);
  }

  fechaCorta(iso: unknown): string {
    return typeof iso === 'string' ? iso.split('-').reverse().join('/') : '';
  }

  alternarAusencias(valor: boolean): void {
    this.verAusencias.set(valor);
    guardarPreferencia('agenda.ausencias', valor);
    this.cambiarVista();
  }

  cambiarVista(): void {
    this.calendario()?.getApi().refetchEvents();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      if (this.usuariosEmpresa().length === 0) {
        const [usuarios, config] = await Promise.all([
          this.api.get<UsuarioMinDto[]>('/agenda/usuarios').catch(() => []),
          this.api.get<{ citas: boolean }>('/agenda/config').catch(() => ({ citas: true })),
        ]);
        this.usuariosEmpresa.set(usuarios);
        this.citas.set(config.citas);
      }
      this.mias.set(await this.api.get<TareaDto[]>('/tareas/mias'));
      if (this.esGestor()) {
        this.equipo.set(await this.api.get<TareaDto[]>('/tareas/equipo').catch(() => []));
      }
    } finally {
      this.cargando.set(false);
    }
    this.calendario()?.getApi().refetchEvents();
  }

  // ---------- interacciones del calendario ----------

  /** Arrastrar en el calendario: abre el modal con el rango precargado. */
  private alSeleccionar(info: DateSelectArg): void {
    const finInclusive = new Date(info.end.getTime() - 1);
    this.rango.set({
      fecha: info.startStr.slice(0, 10),
      fechaFin: info.allDay ? isoDe(finInclusive) : undefined,
      horaInicio: info.allDay ? undefined : info.startStr.slice(11, 16),
      horaFin: info.allDay ? undefined : info.endStr.slice(11, 16),
      todoElDia: info.allDay,
    });
    this.tipoInicial.set(null);
    this.eventoEdit.set(null);
    this.modalAgendar.set(true);
    this.calendario()?.getApi().unselect();
  }

  private alClickearItem(info: EventClickArg): void {
    const props = info.event.extendedProps as AgendaItem['meta'] & { tipo?: string };
    switch (props['tipo']) {
      case 'ocupado':
        this.toast.add({
          severity: 'info',
          summary: 'Ocupado',
          detail: 'Sin detalle: no es de tu area.',
        });
        break;
      case 'tarea': {
        if (props['ajena']) {
          this.toast.add({ severity: 'info', summary: 'Tarea de otra persona', detail: info.event.title });
          break;
        }
        const tarea = this.mias().find((t) => t.id === props['tareaId']);
        if (tarea) this.editar(tarea);
        break;
      }
      case 'evento':
      case 'cita': {
        this.eventoEdit.set({
          eventoId: Number(props['eventoId']),
          titulo: info.event.title,
          descripcion: (props['descripcion'] as string | null) ?? null,
          lugar: (props['lugar'] as string | null) ?? null,
          inicia: info.event.start?.toISOString() ?? '',
          termina: info.event.end?.toISOString() ?? info.event.start?.toISOString() ?? '',
          todoElDia: info.event.allDay,
          editable: Boolean(props['puedeGestionar']),
          esCita: props['tipo'] === 'cita',
          fechaOcurrencia: (props['fechaOcurrencia'] as string | undefined) ?? undefined,
          serie: Boolean(props['serie']),
        });
        this.rango.set(null);
        this.modalAgendar.set(true);
        break;
      }
      case 'ausencia':
        this.ausenciaDetalle.set(props as Record<string, unknown>);
        break;
      case 'cumple':
        this.toast.add({ severity: 'info', summary: 'Cumpleanos', detail: info.event.title, life: 4000 });
        break;
      case 'feriado':
        this.toast.add({ severity: 'info', summary: 'Feriado', detail: info.event.title });
        break;
      case 'permiso':
        this.toast.add({ severity: 'info', summary: 'Permiso aprobado', detail: info.event.title });
        break;
    }
  }

  /** Arrastrar un item a otro dia/hora. */
  private async alMoverItem(info: EventDropArg): Promise<void> {
    const props = info.event.extendedProps as Record<string, unknown>;
    try {
      if (props['tipo'] === 'tarea') {
        await this.api.patch(`/tareas/${props['tareaId']}`, {
          fechaLimite: info.event.startStr.slice(0, 10),
        });
        await this.cargar();
      } else if (props['tipo'] === 'evento') {
        await this.api.patch(`/eventos/${props['eventoId']}`, {
          inicia: info.event.start?.toISOString(),
          termina: (info.event.end ?? info.event.start)?.toISOString(),
          todoElDia: info.event.allDay,
        });
      } else {
        info.revert();
      }
    } catch (e) {
      info.revert();
      this.toast.add({ severity: 'error', summary: 'No se pudo mover', detail: msg(e) });
    }
  }

  private async alEstirarEvento(info: EventResizeDoneArg): Promise<void> {
    const props = info.event.extendedProps as Record<string, unknown>;
    if (props['tipo'] !== 'evento') {
      info.revert();
      return;
    }
    try {
      await this.api.patch(`/eventos/${props['eventoId']}`, {
        inicia: info.event.start?.toISOString(),
        termina: (info.event.end ?? info.event.start)?.toISOString(),
      });
    } catch (e) {
      info.revert();
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: msg(e) });
    }
  }

  /** Boton flotante del celular: agendar para hoy. */
  agendarRapido(): void {
    this.nuevo('evento');
  }

  /** Abre el formulario con el tipo elegido en "Nuevo". */
  nuevo(tipo: 'evento' | 'cita'): void {
    this.tipoInicial.set(tipo);
    this.rango.set({ fecha: this.hoy, todoElDia: tipo !== 'evento' });
    this.eventoEdit.set(null);
    this.modalAgendar.set(true);
  }

  alternarCumples(valor: boolean): void {
    this.verCumples.set(valor);
    guardarPreferencia('agenda.cumples', valor);
    this.cambiarVista();
  }

  // ---------- panel de tareas (fase 1) ----------

  async quickAdd(): Promise<void> {
    const titulo = this.quickTitulo.trim();
    if (!titulo || this.creandoQuick()) return;
    this.creandoQuick.set(true);
    try {
      await this.api.post('/tareas', { titulo });
      this.quickTitulo = '';
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo crear', detail: msg(e) });
    } finally {
      this.creandoQuick.set(false);
    }
  }

  async alternar(t: TareaDto): Promise<void> {
    const accion = t.estado === 'pendiente' ? 'completar' : 'reabrir';
    const previo = t.estado;
    this.marcarLocal(t.id, accion === 'completar' ? 'completada' : 'pendiente');
    try {
      await this.api.post(`/tareas/${t.id}/${accion}`, {});
      this.calendario()?.getApi().refetchEvents();
    } catch (e) {
      this.marcarLocal(t.id, previo);
      this.toast.add({ severity: 'error', summary: 'No se pudo actualizar', detail: msg(e) });
    }
  }

  private marcarLocal(id: number, estado: TareaDto['estado']): void {
    const cambiar = (lista: TareaDto[]) => lista.map((x) => (x.id === id ? { ...x, estado } : x));
    this.mias.update(cambiar);
    this.equipo.update(cambiar);
  }

  async cancelar(t: TareaDto): Promise<void> {
    if (!confirm(`Cancelar la tarea "${t.titulo}"?`)) return;
    try {
      await this.api.post(`/tareas/${t.id}/cancelar`, {});
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cancelar', detail: msg(e) });
    }
  }

  nueva(): void {
    this.editando.set(null);
    this.modal.set(true);
  }

  editar(t: TareaDto): void {
    this.editando.set(t);
    this.modal.set(true);
  }

  vencida(t: TareaDto): boolean {
    return t.estado === 'pendiente' && !!t.fechaLimite && t.fechaLimite.slice(0, 10) < this.hoy;
  }
}

/** AgendaItem de la API -> evento de FullCalendar. */
function aEvento(item: AgendaItem): EventInput {
  return {
    id: item.id,
    title: item.titulo,
    start: item.fecha ?? item.inicia,
    end: item.fechaFin ?? item.termina,
    allDay: item.todoElDia,
    color: item.color,
    // Las citas no se arrastran: el horario salio de la disponibilidad del
    // otro; se cancelan y se reserva otro hueco.
    editable: item.tipo === 'cita' ? false : item.editable,
    // Las ocurrencias de una serie no se arrastran, pero su dueno si las gestiona desde el modal.
    extendedProps: {
      tipo: item.tipo,
      puedeGestionar: (item.meta['puedeGestionar'] as boolean | undefined) ?? item.editable,
      ...item.meta,
      tooltip:
        item.tipo === 'ausencia'
          ? `${item.titulo} · ${String(item.meta['desde']).split('-').reverse().join('/')}${item.meta['hasta'] !== item.meta['desde'] ? ' al ' + String(item.meta['hasta']).split('-').reverse().join('/') : ''}`
          : item.titulo,
    },
  };
}

function isoDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hoyIso(): string {
  return isoDe(new Date());
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}

/** Preferencias chicas del calendario, por navegador (nunca datos). */
function leerPreferencia(clave: string, porDefecto: boolean): boolean {
  try {
    const v = localStorage.getItem(clave);
    return v === null ? porDefecto : v === '1';
  } catch {
    return porDefecto;
  }
}

function guardarPreferencia(clave: string, valor: boolean): void {
  try {
    localStorage.setItem(clave, valor ? '1' : '0');
  } catch {
    // sin almacenamiento (modo privado): no pasa nada
  }
}
