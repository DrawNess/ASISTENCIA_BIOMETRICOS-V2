import { Component, DestroyRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService, type MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MenuModule } from 'primeng/menu';
import { SelectModule } from 'primeng/select';
import { FullCalendarComponent, FullCalendarModule } from '@fullcalendar/angular';
import type {
  CalendarOptions,
  DateSelectArg,
  DatesSetArg,
  EventApi,
  EventDropArg,
  EventInput,
} from '@fullcalendar/core';
import esLocale from '@fullcalendar/core/locales/es';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import multiMonthPlugin from '@fullcalendar/multimonth';
import interactionPlugin, { type EventResizeDoneArg } from '@fullcalendar/interaction';
import { textoDuracion } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { ActivatedRoute, Router, RouterLink, type ParamMap } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/auth.service';
import { Avatar, fotoDe } from '../../core/avatar';
import { colorPrioridad, nombreDe, PRIORIDADES, type TareaDto, type UsuarioMinDto } from './agenda.types';
import { TareaForm } from './tarea-form';
import { CrearAgenda, type EventoEdicion, type RangoSeleccion } from './crear-agenda';
import { MisCitas } from './mis-citas';

/** Item del calendario tal como lo manda la API. */
interface AgendaItem {
  id: string;
  tipo: 'tarea' | 'evento' | 'cita' | 'feriado' | 'permiso' | 'ocupado' | 'ausencia' | 'cumple' | 'aniversario';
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

/** Capas del calendario que se prenden y apagan desde el panel izquierdo. */
type Capa = 'evento' | 'cita' | 'tarea' | 'permiso' | 'ausencia' | 'cumple' | 'aniversario' | 'feriado';

/** Una ausencia que viene (panel derecho). */
interface ProximaAusencia {
  clave: string;
  nombre: string;
  fotoUrl: string | null;
  desde: string;
  hasta: string;
  medioDia: boolean;
  /** Lo que dura un permiso de un día (ADR-096): "medio día por la tarde", "de 16:00 a 18:30" o vacío. */
  duracion: string;
  etiqueta: string;
  /** Para el detalle: la meta de la ausencia del equipo, o el id del permiso propio. */
  meta: Record<string, unknown> | null;
  permisoId: number | null;
}

/** Un item de un dia en la vista de anio (lo que lista el recuadro del dia). */
interface ItemDia {
  ev: EventApi;
  titulo: string;
  color: string;
  /** "Todo el día", "09:00 – 10:30" o "27 – 30 sep". */
  detalle: string;
  orden: number;
}

/** Un dia de los meses chicos de la vista de anio. */
interface DiaAnio {
  iso: string;
  dia: number;
  esHoy: boolean;
  items: ItemDia[];
  /** Hasta tres colores distintos, uno por tipo de item. */
  puntos: string[];
}

/** Una fila de la tabla de tareas (vista Lista). */
interface FilaTarea {
  clave: string;
  ev: EventApi;
  /** Tarea propia: se marca como hecha desde la tabla. */
  tarea: TareaDto | null;
  /** La tarea con todo su detalle (propia o de mi equipo): se abre al tocar la fila. */
  tareaVer: TareaDto | null;
  titulo: string;
  nota: string | null;
  prioridad: { texto: string; color: string; orden: number } | null;
  para: string | null;
  /** A quien esta asignada, para su circulo: nombre (iniciales) y foto de perfil. */
  paraPersona: { nombre: string; fotoUrl: string | null };
  por: string | null;
  fechaIso: string;
  /** "Hoy · lun 28 sep", "Mañana · mar 29 sep", "jue 1 oct" */
  fecha: string;
  estado: 'pendiente' | 'hecha' | 'vencida';
}

/** "Tambien esta semana": ausencias, permisos, eventos... una fila cada uno (no una por dia). */
interface FilaOtro {
  clave: string;
  ev: EventApi;
  tipo: string;
  tipoTexto: string;
  color: string;
  titulo: string;
  persona: { nombre: string; fotoUrl: string | null } | null;
  desdeIso: string;
  /** "27 – 30 sep", "mar 29 sep" o "mar 29 sep · 09:00 – 10:30" */
  cuando: string;
  detalle: string;
}

/** Orden de lo que no es tarea: primero lo que afecta a todos. */
const ORDEN_TIPO: Record<string, number> = { feriado: 0, cumple: 1, aniversario: 2, ausencia: 3, permiso: 4, evento: 5, cita: 6, tarea: 7, ocupado: 8 };
const TIPO_TEXTO: Record<string, string> = {
  feriado: 'Feriado',
  cumple: 'Cumpleaños',
  aniversario: 'Aniversario',
  ausencia: 'Ausencia',
  permiso: 'Permiso',
  evento: 'Evento',
  cita: 'Cita',
  ocupado: 'Ocupado',
};
const ORDEN_PRIORIDAD: Record<string, number> = { alta: 0, media: 1, baja: 2 };

const VISTAS: Array<{ valor: string; etiqueta: string }> = [
  { valor: 'multiMonthYear', etiqueta: 'Año' },
  { valor: 'dayGridMonth', etiqueta: 'Mes' },
  { valor: 'timeGridWeek', etiqueta: 'Semana' },
  { valor: 'timeGridDay', etiqueta: 'Día' },
  { valor: 'listWeek', etiqueta: 'Lista' },
];

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Color del punto de los items de un dia (paleta de la maqueta); las tareas usan su prioridad. */
const COLOR_PUNTO: Record<string, string> = {
  evento: '#0b4db5',
  cita: '#0e9f8e',
  feriado: '#1c8fc6',
  cumple: '#d13b96',
  aniversario: '#c98a00',
  ausencia: '#e8710a',
  permiso: '#7a5ae0',
  ocupado: '#94a3b8',
};

/**
 * Agenda v2 (maqueta-agenda (1).html): barra propia del calendario, panel
 * izquierdo ocultable (crear, mini calendario, buscar personas y las capas
 * de calendarios) y panel derecho (mis tareas y proximas ausencias).
 * FullCalendar conserva sus datos, arrastre y edicion; aca solo cambia como
 * se ve (ADR-036).
 */
@Component({
  selector: 'app-agenda',
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, DialogModule, MenuModule, SelectModule, FullCalendarModule, TareaForm, CrearAgenda, MisCitas, Avatar],
  templateUrl: './agenda.html',
  host: {
    '(document:click)': 'alClickDocumento($event)',
    '(document:keydown.escape)': 'cerrarDia()',
  },
})
export class Agenda implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(MessageService);

  private readonly calendario = viewChild<FullCalendarComponent>('calendario');

  readonly mias = signal<TareaDto[]>([]);
  readonly equipo = signal<TareaDto[]>([]);
  readonly cargando = signal(true);
  readonly tab = signal<'pendientes' | 'completadas' | 'equipo'>('pendientes');
  /** "Ver todas": la lista completa en vez de las primeras. */
  readonly tareasTodas = signal(false);

  quickTitulo = '';
  readonly creandoQuick = signal(false);

  readonly modal = signal(false);
  readonly editando = signal<TareaDto | null>(null);

  /** Ver la agenda de un companiero superpuesta (estilo Google): "Buscar personas". */
  readonly usuariosEmpresa = signal<UsuarioMinDto[]>([]);
  verDeId: number | null = null;
  readonly viendoA = signal<UsuarioMinDto | null>(null);
  readonly consultaPersona = signal('');
  readonly buscandoPersona = signal(false);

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
  /** Con que tipo abrir el formulario desde "Crear". */
  readonly tipoInicial = signal<'tarea' | 'evento' | 'cita' | null>(null);

  /** Ausencia tocada en el calendario: quien, que y cuando, con enlace al permiso. */
  readonly ausenciaDetalle = signal<Record<string, unknown> | null>(null);

  // ---------- capas, panel y barra (v2) ----------

  /** Que capas se ven. Se recuerdan en el navegador. */
  readonly capas = signal<Record<Capa, boolean>>(leerCapas());
  readonly verCumples = computed(() => this.capas().cumple);
  readonly verAniversarios = computed(() => this.capas().aniversario);
  readonly verAusencias = computed(() => this.capas().ausencia);

  /** Panel izquierdo oculto (boton ☰). Se recuerda en el navegador. */
  readonly panelOculto = signal<boolean>(leerPreferencia('agenda.panel.oculto', typeof window !== 'undefined' && window.innerWidth < 1200));
  readonly misCalendariosAbierto = signal(true);
  readonly otrosCalendariosAbierto = signal(true);

  /** Titulo de la barra ("Septiembre 2026"), vista y fecha que muestra el calendario. */
  readonly titulo = signal('');
  readonly vista = signal('dayGridMonth');
  readonly vistas = VISTAS;
  readonly etiquetaVista = computed(() => VISTAS.find((v) => v.valor === this.vista())?.etiqueta ?? 'Mes');
  readonly menuVistas = computed<MenuItem[]>(() =>
    VISTAS.map((v) => ({
      label: v.etiqueta,
      icon: v.valor === this.vista() ? 'pi pi-check' : 'pi pi-fw',
      command: () => this.cambiarVistaCalendario(v.valor),
    })),
  );

  /** Lupa: filtra por titulo lo que se ve en el calendario. */
  readonly buscando = signal(false);
  readonly busqueda = signal('');
  private esperaBusqueda: ReturnType<typeof setTimeout> | undefined;

  /** Mini calendario del panel izquierdo. */
  readonly mesMini = signal<{ anio: number; mes: number }>(mesDe(new Date()));
  readonly diasSemanaMini = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

  /**
   * Vista de anio (estilo Google): doce meses chicos con un punto en los dias
   * que tienen algo. FullCalendar sigue en su vista de anio (oculta) y trae los
   * datos de siempre; aca se dibujan a partir de lo que cargo (eventsSet).
   */
  readonly anioVista = signal(new Date().getFullYear());
  private readonly itemsPorDia = signal<Map<string, ItemDia[]>>(new Map());
  /** Recuadro del dia tocado: sus items y donde se dibuja. */
  readonly diaAbierto = signal<{ iso: string; items: ItemDia[]; x: number; y: number; arriba: boolean } | null>(null);
  readonly mesesAnio = computed(() => {
    const anio = this.anioVista();
    const porDia = this.itemsPorDia();
    const hoy = new Date();
    return MESES.map((nombre, mes) => {
      const corrimiento = (new Date(anio, mes, 1).getDay() + 6) % 7;
      const largo = new Date(anio, mes + 1, 0).getDate();
      // Siempre seis semanas, asi los meses de una fila quedan parejos
      const dias: Array<DiaAnio | null> = Array.from({ length: 42 }, (_, i) => {
        const n = i - corrimiento + 1;
        if (n < 1 || n > largo) return null;
        const iso = isoDe(new Date(anio, mes, n));
        const items = porDia.get(iso) ?? [];
        return { iso, dia: n, esHoy: iso === this.hoy, items, puntos: [...new Set(items.map((x) => x.color))].slice(0, 3) };
      });
      return { mes, nombre: mayuscula(nombre), actual: anio === hoy.getFullYear() && mes === hoy.getMonth(), dias };
    });
  });

  /**
   * Vista Lista: una tabla con las tareas que vencen en la semana (de quien
   * es, quien la asigno, fecha limite, estado) y debajo, una vez cada uno, lo
   * demas de la semana. Igual que el anio, se arma con lo que cargo FullCalendar.
   */
  readonly rangoVista = signal<{ desde: Date; hasta: Date } | null>(null);
  readonly listaSemana = computed(() => {
    const rango = this.rangoVista();
    const tareas: FilaTarea[] = [];
    const otros: FilaOtro[] = [];
    if (!rango) return { tareas, otros };
    const porDia = this.itemsPorDia();
    // Mis tareas y, para el jefe, las de su equipo (asi la agenda de alguien de su gente trae el detalle)
    const detalle = new Map([...this.equipo(), ...this.mias()].map((t) => [t.id, t]));
    const vistos = new Set<string>();
    const d = new Date(rango.desde);
    for (let i = 0; d < rango.hasta && i < 62; i++, d.setDate(d.getDate() + 1)) {
      for (const x of porDia.get(isoDe(d)) ?? []) {
        const tipo = String(x.ev.extendedProps['tipo'] ?? '');
        const clave = `${tipo}:${x.ev.id}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        if (tipo === 'tarea') tareas.push(this.filaTarea(x.ev, clave, detalle));
        else otros.push(this.filaOtro(x.ev, clave, tipo));
      }
    }
    tareas.sort(
      (a, b) =>
        a.fechaIso.localeCompare(b.fechaIso) ||
        Number(a.estado === 'hecha') - Number(b.estado === 'hecha') ||
        (a.prioridad?.orden ?? 3) - (b.prioridad?.orden ?? 3),
    );
    otros.sort((a, b) => a.desdeIso.localeCompare(b.desdeIso) || (ORDEN_TIPO[a.tipo] ?? 9) - (ORDEN_TIPO[b.tipo] ?? 9));
    return { tareas, otros };
  });
  /** "7 pendientes · 1 hecha · 2 vencidas" */
  readonly resumenTareas = computed(() => {
    const filas = this.listaSemana().tareas;
    const n = (e: FilaTarea['estado']) => filas.filter((f) => f.estado === e).length;
    const partes = [
      [n('pendiente'), 'pendiente', 'pendientes'],
      [n('vencida'), 'vencida', 'vencidas'],
      [n('hecha'), 'hecha', 'hechas'],
    ] as const;
    return partes.filter(([c]) => c > 0).map(([c, uno, varios]) => `${c} ${c === 1 ? uno : varios}`).join(' · ');
  });

  /** Proximas ausencias (panel derecho). */
  readonly proximasAusencias = signal<ProximaAusencia[]>([]);

  readonly colorPrioridad = colorPrioridad;
  readonly nombreDe = nombreDe;
  readonly fotoDe = fotoDe;

  readonly esGestor = computed(() => {
    const rol = this.auth.usuario()?.rol;
    return this.auth.tiene('tareas.equipo') || this.auth.tiene('tareas.todas') || rol === 'jefe_area';
  });
  /** Ve las ausencias del equipo (o de todos). */
  readonly veEquipo = computed(() => this.auth.tiene('agenda.equipo') || this.auth.tiene('agenda.todos'));

  readonly companieros = computed(() =>
    this.usuariosEmpresa().filter((x) => x.id !== this.auth.usuario()?.id),
  );

  /** Sugerencias de "Buscar personas". */
  readonly sugerenciasPersona = computed(() => {
    const q = this.consultaPersona().trim().toLowerCase();
    if (!q) return [];
    return this.companieros()
      .filter((u) => `${u.nombreCompleto ?? ''} ${u.email}`.toLowerCase().includes(q))
      .slice(0, 8);
  });

  readonly pendientes = computed(() => this.mias().filter((t) => t.estado === 'pendiente'));
  readonly completadas = computed(() => this.mias().filter((t) => t.estado === 'completada'));
  readonly hoy = hoyIso();

  /** Las tareas de la pestania elegida (las primeras 6, o todas con "Ver todas"). */
  readonly listaTareas = computed(() => {
    const lista = this.tab() === 'pendientes' ? this.pendientes() : this.tab() === 'completadas' ? this.completadas() : this.equipo();
    return this.tareasTodas() ? lista : lista.slice(0, 6);
  });
  readonly totalTab = computed(() =>
    this.tab() === 'pendientes' ? this.pendientes().length : this.tab() === 'completadas' ? this.completadas().length : this.equipo().length,
  );

  /** Las 6 semanas del mes del mini calendario, arrancando en lunes. */
  readonly diasMini = computed(() => {
    const { anio, mes } = this.mesMini();
    const corrimiento = (new Date(anio, mes, 1).getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(anio, mes, 1 - corrimiento + i);
      const iso = isoDe(d);
      return { iso, dia: d.getDate(), delMes: d.getMonth() === mes, esHoy: iso === this.hoy };
    });
  });
  readonly tituloMini = computed(() => {
    const { anio, mes } = this.mesMini();
    return `${mayuscula(MESES[mes]!)} ${anio}`;
  });

  /**
   * Opciones de FullCalendar como propiedad comun, nunca signal/computed:
   * recrear el objeto reinstancia el calendario entero. Los datos, la seleccion
   * y el arrastre son los de siempre; lo nuevo es solo apariencia (sin barra
   * propia de FullCalendar, dias centrados, barras y puntos).
   */
  readonly opcionesCalendario: CalendarOptions = {
    plugins: [dayGridPlugin, timeGridPlugin, listPlugin, multiMonthPlugin, interactionPlugin],
    locale: esLocale,
    initialView: typeof window !== 'undefined' && window.innerWidth < 768 ? 'listWeek' : 'dayGridMonth',
    // La barra es la de la Agenda v2 (hoy, flechas, titulo y vistas)
    headerToolbar: false,
    stickyHeaderDates: true,
    buttonText: { list: 'Lista' },
    // Escritorio: llena su tarjeta (la pagina mide el alto de la ventana); celular: natural
    height: typeof window !== 'undefined' && window.innerWidth >= 1024 ? '100%' : 'auto',
    expandRows: true,
    views: {
      dayGridMonth: { dayHeaderFormat: { weekday: 'short' } },
      timeGridWeek: { dayHeaderFormat: { weekday: 'short', day: 'numeric', omitCommas: true } },
      timeGridDay: { dayHeaderFormat: { weekday: 'long', day: 'numeric', month: 'long' } },
      // Oculta: la vista de anio visible es la de la Agenda (meses chicos)
      multiMonthYear: { eventDisplay: 'none' },
      listWeek: { eventDisplay: 'none' },
    },
    // "lun." -> "lun" (en mayusculas por CSS)
    dayHeaderContent: (arg) => arg.text.replace(/\./g, ''),
    // En el mes, el 1 de los meses vecinos dice "1 oct"
    dayCellContent: (arg) => {
      const n = arg.date.getDate();
      if (arg.view.type === 'dayGridMonth' && arg.isOther && n === 1) return `${n} ${MESES[arg.date.getMonth()]!.slice(0, 3)}`;
      return String(n);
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
      const aniversarios = this.verAniversarios()
        ? this.api.get<AgendaItem[]>('/agenda/aniversarios', rango).catch(() => [])
        : Promise.resolve([] as AgendaItem[]);
      Promise.all([propios, ajenos, ausencias, cumples, aniversarios])
        .then(([mios, otros, faltan, festejan, cumplenAnios]) =>
          exito(
            [
              ...mios.map(aEvento),
              ...otros.map((i) => ({ ...aEvento(i), classNames: ['ajeno'], editable: false })),
              ...faltan.map((i) => ({ ...aEvento(i), classNames: ['ausencia'], editable: false })),
              ...festejan.map((i) => ({ ...aEvento(i), classNames: ['cumple'], editable: false })),
              ...cumplenAnios.map((i) => ({ ...aEvento(i), classNames: ['aniversario'], editable: false })),
            ].filter((e) => this.seVe(e)),
          ),
        )
        .catch((e) => fallo(e as Error));
    },
    // Barras para lo de varios dias; punto + titulo para lo de un dia (en las vistas de grilla)
    eventClassNames: (arg) => {
      const clases = [`tipo-${String(arg.event.extendedProps['tipo'] ?? '')}`];
      if (arg.view.type.startsWith('dayGrid')) clases.push(esVariosDias(arg.event) ? 'ag-barra' : 'ag-punto');
      return clases;
    },
    eventContent: (arg) => {
      if (!arg.view.type.startsWith('dayGrid') || esVariosDias(arg.event)) return true;
      const punto = document.createElement('span');
      punto.className = 'ag-ev-punto';
      punto.style.background = colorPunto(arg.event);
      const texto = document.createElement('span');
      texto.className = 'ag-ev-titulo';
      texto.textContent = `${arg.timeText ? arg.timeText + ' ' : ''}${arg.event.title}`;
      return { domNodes: [punto, texto] };
    },
    datesSet: (arg) => this.alCambiarFechas(arg),
    eventsSet: (eventos) => this.alCargarEventos(eventos),
    select: (info) => this.alSeleccionar(info),
    eventClick: (info) => this.abrirItem(info.event),
    // Tooltip nativo: en la vista de anio las etiquetas se cortan y asi se lee entero.
    eventDidMount: (info) => {
      info.el.title = (info.event.extendedProps['tooltip'] as string | undefined) ?? info.event.title;
    },
    eventDrop: (info) => void this.alMoverItem(info),
    eventResize: (info) => void this.alEstirarEvento(info),
  };

  async ngOnInit(): Promise<void> {
    await this.cargar();
    void this.cargarAusencias();
    // Tambien si ya estaba en la agenda y toca un aviso de la campanita
    this.ruta.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => void this.abrirDesdeEnlace(q));
  }

  // ---------- enlaces (campanita e Inicio) ----------

  /** Evento que pidio un enlace y todavia no llego al calendario. */
  private eventoPedido: { id: number; hasta: number } | null = null;

  /**
   * ?evento=ID abre ese evento (responder la invitacion, ver el cambio, la
   * cita reservada), ?tarea=ID esa tarea y ?celular=1 el enlace para el
   * telefono. Despues se limpia la URL para que Atras no lo vuelva a abrir.
   */
  private async abrirDesdeEnlace(q: ParamMap): Promise<void> {
    if (q.keys.length === 0) return;
    const evento = Number(q.get('evento'));
    const tarea = Number(q.get('tarea'));
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: {}, replaceUrl: true });
    if (q.get('celular')) {
      void this.abrirSuscripcion();
    } else if (tarea > 0) {
      const t = [...this.mias(), ...this.equipo()].find((x) => x.id === tarea);
      if (t) this.editar(t);
      else this.toast.add({ severity: 'info', summary: 'Esa tarea ya no está', detail: 'Se completó, se canceló o se la asignaron a otra persona.' });
    } else if (evento > 0) {
      try {
        const d = await this.api.get<{ inicia: string }>(`/eventos/${evento}`);
        this.eventoPedido = { id: evento, hasta: Date.now() + 10_000 };
        this.api_()?.gotoDate(d.inicia);
        this.buscarEventoPedido(this.api_()?.getEvents() ?? []);
      } catch {
        this.toast.add({ severity: 'info', summary: 'Ese evento ya no está', detail: 'Se canceló o ya no estás invitado.' });
      }
    }
  }

  /** Cuando el calendario tiene el evento pedido, se abre como si lo tocaran. */
  private buscarEventoPedido(eventos: EventApi[]): void {
    const pedido = this.eventoPedido;
    if (!pedido) return;
    if (Date.now() > pedido.hasta) {
      this.eventoPedido = null;
      return;
    }
    const ev = eventos.find((e) => Number(e.extendedProps['eventoId']) === pedido.id && !e.classNames.includes('ajeno'));
    if (!ev) return;
    this.eventoPedido = null;
    this.abrirItem(ev);
  }

  // ---------- barra del calendario ----------

  private api_(): ReturnType<FullCalendarComponent['getApi']> | undefined {
    return this.calendario()?.getApi();
  }

  irHoy(): void {
    this.api_()?.today();
  }

  anterior(): void {
    this.api_()?.prev();
  }

  siguiente(): void {
    this.api_()?.next();
  }

  cambiarVistaCalendario(vista: string): void {
    this.api_()?.changeView(vista);
  }

  /** El calendario cambio de fecha o de vista: titulo, vista y mini calendario al dia. */
  private alCambiarFechas(arg: DatesSetArg): void {
    const fecha = arg.view.calendar.getDate();
    this.vista.set(arg.view.type);
    this.titulo.set(
      arg.view.type === 'dayGridMonth'
        ? `${mayuscula(MESES[fecha.getMonth()]!)} ${fecha.getFullYear()}`
        : arg.view.type === 'multiMonthYear'
          ? String(fecha.getFullYear())
          : mayuscula(arg.view.title),
    );
    this.mesMini.set(mesDe(fecha));
    this.anioVista.set(fecha.getFullYear());
    this.rangoVista.set({ desde: arg.start, hasta: arg.end });
    this.diaAbierto.set(null);
    // Al entrar al anio en curso, si no entra todo, que se vea el mes de hoy
    if (arg.view.type === 'multiMonthYear' && fecha.getFullYear() === new Date().getFullYear()) {
      setTimeout(() => document.querySelector('.ag-anio-actual')?.scrollIntoView({ block: 'nearest' }));
    }
  }

  // ---------- vista lista ----------

  private filaTarea(ev: EventApi, clave: string, detalle: Map<number, TareaDto>): FilaTarea {
    const p = ev.extendedProps as Record<string, unknown>;
    const ajena = ev.classNames.includes('ajeno');
    // La de otro llega como "ajena-tarea-N"; si es de mi equipo, ya tengo su detalle
    const id = ajena ? Number(/tarea-(\d+)$/.exec(String(ev.id))?.[1]) : Number(p['tareaId']);
    const t = detalle.get(id) ?? null;
    const sesion = this.auth.usuario();
    const yo = sesion?.id;
    const fechaIso = t?.fechaLimite?.slice(0, 10) ?? isoDe(ev.start!);
    const prioridad = (t?.prioridad ?? p['prioridad']) as TareaDto['prioridad'] | undefined;
    const hecha = (t?.estado ?? p['estado']) === 'completada';
    const otro = this.viendoA();
    // De quien es: la persona de la tarea; si no hay detalle, la agenda que estoy viendo o yo
    const mia = t ? t.asignadoId === yo : !(ajena && otro);
    const paraPersona = mia
      ? { nombre: sesion?.nombreCompleto || sesion?.email || 'Tú', fotoUrl: sesion?.fotoUrl ?? null }
      : t
        ? { nombre: nombreDe(t.asignado), fotoUrl: fotoDe(t.asignado) }
        : { nombre: nombreDe(otro), fotoUrl: fotoDe(otro) };
    return {
      clave,
      ev,
      tarea: ajena ? null : t,
      tareaVer: t,
      titulo: ev.title,
      nota: t?.descripcion ?? null,
      prioridad: prioridad
        ? { texto: this.etiquetaPrioridad(prioridad), color: colorPrioridad(prioridad), orden: ORDEN_PRIORIDAD[prioridad] ?? 3 }
        : null,
      para: t ? (t.asignadoId === yo ? 'Tú' : nombreDe(t.asignado)) : ajena && otro ? otro.nombreCompleto || otro.email : 'Tú',
      paraPersona,
      por: t ? (t.creadaPorId === yo ? 'Tú' : nombreDe(t.creadaPor)) : null,
      fechaIso,
      fecha: this.fechaCortaDia(fechaIso),
      estado: hecha ? 'hecha' : fechaIso < this.hoy ? 'vencida' : 'pendiente',
    };
  }

  private filaOtro(ev: EventApi, clave: string, tipo: string): FilaOtro {
    const p = ev.extendedProps as Record<string, unknown>;
    const fin = ev.end ? new Date(ev.end.getTime() - 1) : ev.start!;
    const desdeIso = isoDe(ev.start!);
    const finIso = isoDe(fin);
    const cuando = ev.allDay
      ? desdeIso === finIso
        ? this.fechaCortaDia(desdeIso, false)
        : this.rangoCorto(desdeIso, finIso)
      : `${this.fechaCortaDia(desdeIso, false)} · ${horaDe(ev.start!)}${ev.end ? ' – ' + horaDe(ev.end) : ''}`;
    let titulo = ev.title;
    let persona: FilaOtro['persona'] = null;
    let detalle: Array<string | null> = [];
    switch (tipo) {
      case 'ausencia':
        titulo = String(p['nombre'] ?? ev.title);
        persona = { nombre: titulo, fotoUrl: (p['fotoUrl'] as string | null) ?? null };
        detalle = [
          `${mayuscula(String(p['tipoEtiqueta'] ?? 'Ausencia'))}${p['duracion'] ? ` (${String(p['duracion'])})` : p['medioDia'] ? ' (medio día)' : ''}`,
          (p['cargo'] as string | null) ?? (p['area'] as string | null),
          (p['motivo'] as string | null) ?? null,
        ];
        break;
      case 'cumple':
        titulo = String(p['nombre'] ?? ev.title.replace(/^Cumple /, ''));
        persona = { nombre: titulo, fotoUrl: (p['fotoUrl'] as string | null) ?? null };
        break;
      case 'aniversario': {
        const anios = Number(p['anios'] ?? 0);
        titulo = String(p['nombre'] ?? ev.title);
        persona = { nombre: titulo, fotoUrl: (p['fotoUrl'] as string | null) ?? null };
        detalle = [anios === 1 ? 'Cumple 1 año en la empresa' : `Cumple ${anios} años en la empresa`];
        break;
      }
      case 'permiso':
        titulo = mayuscula(ev.title.replace(/^Permiso: /, 'Permiso de '));
        detalle = ['Aprobado', p['duracion'] ? mayuscula(String(p['duracion'])) : p['medioDia'] ? 'Medio día' : null];
        break;
      case 'evento':
      case 'cita':
        detalle = [(p['lugar'] as string | null) ?? null, p['serie'] ? 'Se repite' : null, (p['descripcion'] as string | null) ?? null];
        break;
    }
    if (ev.classNames.includes('ajeno') && this.viendoA()) detalle.push(`Agenda de ${this.viendoA()!.nombreCompleto || this.viendoA()!.email}`);
    return {
      clave,
      ev,
      tipo,
      tipoTexto: TIPO_TEXTO[tipo] ?? mayuscula(tipo),
      color: colorPunto(ev),
      titulo,
      persona,
      desdeIso,
      cuando,
      detalle: detalle.filter((x): x is string => !!x).join(' · '),
    };
  }

  /** "Hoy · lun 28 sep", "Mañana · mar 29 sep" o "jue 1 oct" (sin el hoy/mañana si relativo es false). */
  private fechaCortaDia(iso: string, relativo = true): string {
    const [a, m, d] = iso.split('-').map(Number);
    const f = new Date(a!, m! - 1, d!);
    const corta = `${DIAS[f.getDay()]!.slice(0, 3)} ${f.getDate()} ${MESES[f.getMonth()]!.slice(0, 3)}`;
    if (!relativo) return corta;
    if (iso === this.hoy) return `Hoy · ${corta}`;
    return iso === isoDe(new Date(Date.now() + 86_400_000)) ? `Mañana · ${corta}` : corta;
  }

  abrirFilaTarea(f: FilaTarea): void {
    if (f.tareaVer) this.editar(f.tareaVer);
    else this.abrirItem(f.ev);
  }

  marcarDesdeTabla(f: FilaTarea, e: Event): void {
    e.stopPropagation();
    if (f.tarea) void this.alternar(f.tarea);
  }

  // ---------- vista de anio ----------

  /** Lo que cargo el calendario, repartido por dia (un item de varios dias va en cada uno). */
  private alCargarEventos(eventos: EventApi[]): void {
    const porDia = new Map<string, ItemDia[]>();
    for (const ev of eventos) {
      if (!ev.start) continue;
      const fin = ev.end ? new Date(ev.end.getTime() - 1) : ev.start;
      const item: ItemDia = {
        ev,
        titulo: ev.title,
        color: colorPunto(ev),
        detalle: detalleItem(ev, fin),
        orden: ev.allDay ? 0 : ev.start.getHours() * 60 + ev.start.getMinutes() + 1,
      };
      const d = new Date(ev.start.getFullYear(), ev.start.getMonth(), ev.start.getDate());
      for (let i = 0; d <= fin && i < 370; i++, d.setDate(d.getDate() + 1)) {
        const iso = isoDe(d);
        const lista = porDia.get(iso);
        if (lista) lista.push(item);
        else porDia.set(iso, [item]);
      }
    }
    for (const lista of porDia.values()) lista.sort((a, b) => a.orden - b.orden);
    this.itemsPorDia.set(porDia);
    this.buscarEventoPedido(eventos);
  }

  /** Clic en un dia: recuadro con lo que tiene, debajo del dia (o encima si no entra). */
  abrirDia(c: DiaAnio, e: MouseEvent): void {
    if (this.diaAbierto()?.iso === c.iso) {
      this.diaAbierto.set(null);
      return;
    }
    const boton = e.currentTarget as HTMLElement;
    const cont = boton.closest('.ag-anio') as HTMLElement | null;
    if (!cont) return;
    const b = boton.getBoundingClientRect();
    const r = cont.getBoundingClientRect();
    const ancho = 288;
    const x = Math.max(8, Math.min(b.left - r.left + b.width / 2 - ancho / 2, cont.clientWidth - ancho - 8));
    const arriba = r.bottom - b.bottom < 260 && b.top - r.top > 260;
    const y = (arriba ? b.top - r.top - 6 : b.bottom - r.top + 6) + cont.scrollTop;
    this.diaAbierto.set({ iso: c.iso, items: c.items, x, y, arriba });
    setTimeout(() => cont.querySelector<HTMLElement>('.ag-dia-pop')?.focus());
  }

  cerrarDia(): void {
    this.diaAbierto.set(null);
  }

  alClickDocumento(e: MouseEvent): void {
    if (!this.diaAbierto()) return;
    const t = e.target as HTMLElement | null;
    if (!t?.closest('.ag-dia-pop, .ag-anio-dia')) this.diaAbierto.set(null);
  }

  abrirItemDia(item: ItemDia): void {
    this.diaAbierto.set(null);
    this.abrirItem(item.ev);
  }

  irAMes(mes: number): void {
    this.api_()?.changeView('dayGridMonth', isoDe(new Date(this.anioVista(), mes, 1)));
  }

  verDia(iso: string): void {
    this.api_()?.changeView('timeGridDay', iso);
  }

  /** "Agendar" desde el recuadro: el formulario de siempre, para ese dia. */
  agendarDia(iso: string): void {
    this.diaAbierto.set(null);
    this.rango.set({ fecha: iso, todoElDia: true });
    this.tipoInicial.set(null);
    this.eventoEdit.set(null);
    this.modalAgendar.set(true);
  }

  /** "Lunes 28 de septiembre" */
  fechaLarga(iso: string): string {
    const [a, m, d] = iso.split('-').map(Number);
    const f = new Date(a!, m! - 1, d!);
    return `${mayuscula(DIAS[f.getDay()]!)} ${f.getDate()} de ${MESES[f.getMonth()]}`;
  }

  etiquetaDia(c: DiaAnio): string {
    const n = c.items.length;
    return `${this.fechaLarga(c.iso)}${c.esHoy ? ', hoy' : ''}: ${n === 0 ? 'nada agendado' : n === 1 ? '1 item' : n + ' items'}`;
  }

  /** Tooltip del dia: los primeros titulos. */
  resumenDia(c: DiaAnio): string | null {
    if (c.items.length === 0) return null;
    const primeros = c.items.slice(0, 3).map((x) => x.titulo);
    return c.items.length > 3 ? `${primeros.join('\n')}\n+${c.items.length - 3} más` : primeros.join('\n');
  }

  /** ☰: oculta o muestra el panel izquierdo y el calendario se redibuja con el ancho nuevo. */
  alternarPanel(): void {
    this.panelOculto.set(!this.panelOculto());
    guardarPreferencia('agenda.panel.oculto', this.panelOculto());
    // Una vez al toque y otra al terminar la transicion de la grilla
    requestAnimationFrame(() => this.api_()?.updateSize());
    setTimeout(() => this.api_()?.updateSize(), 260);
  }

  alternarBusqueda(): void {
    this.buscando.set(!this.buscando());
    if (!this.buscando() && this.busqueda()) {
      this.busqueda.set('');
      this.cambiarVista();
    }
  }

  buscar(texto: string): void {
    this.busqueda.set(texto);
    if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    this.esperaBusqueda = setTimeout(() => this.cambiarVista(), 250);
  }

  /** Filtro de la vista: capas apagadas y busqueda por titulo. */
  private seVe(e: EventInput): boolean {
    const tipo = String(e.extendedProps?.['tipo'] ?? '');
    const capas = this.capas();
    if (tipo in capas && !capas[tipo as Capa]) return false;
    const q = this.busqueda().trim().toLowerCase();
    return !q || String(e.title ?? '').toLowerCase().includes(q);
  }

  // ---------- panel izquierdo ----------

  alternarCapa(capa: Capa, valor: boolean): void {
    this.capas.update((c) => ({ ...c, [capa]: valor }));
    guardarCapas(this.capas());
    this.cambiarVista();
  }

  irAFecha(iso: string): void {
    this.api_()?.gotoDate(iso);
  }

  moverMesMini(paso: number): void {
    const { anio, mes } = this.mesMini();
    this.mesMini.set(mesDe(new Date(anio, mes + paso, 1)));
  }

  elegirPersona(u: UsuarioMinDto): void {
    this.verDeId = u.id;
    this.viendoA.set(u);
    this.consultaPersona.set('');
    this.cambiarVista();
  }

  elegirPrimeraPersona(): void {
    const u = this.sugerenciasPersona()[0];
    if (u) this.elegirPersona(u);
  }

  quitarPersona(): void {
    this.verDeId = null;
    this.viendoA.set(null);
    this.cambiarVista();
  }

  /** Al salir del buscador, se cierran las sugerencias (despues del clic en una). */
  cerrarSugerencias(): void {
    setTimeout(() => this.buscandoPersona.set(false), 150);
  }

  // ---------- panel derecho: proximas ausencias ----------

  /**
   * Jefes, RRHH y admin: las ausencias aprobadas de su gente en los proximos 30
   * dias. El resto: sus propios permisos aprobados que vienen.
   */
  private async cargarAusencias(): Promise<void> {
    const hasta = isoDe(new Date(Date.now() + 30 * 86_400_000));
    if (this.veEquipo()) {
      const items = await this.api.get<AgendaItem[]>('/agenda/ausencias', { desde: this.hoy, hasta }).catch(() => []);
      const vistas = new Set<string>();
      const lista: ProximaAusencia[] = [];
      for (const i of items) {
        const m = i.meta;
        const clave = String(m['permisoId'] ?? i.id);
        if (vistas.has(clave)) continue;
        vistas.add(clave);
        lista.push({
          clave,
          nombre: String(m['nombre'] ?? i.titulo),
          fotoUrl: (m['fotoUrl'] as string | null) ?? null,
          desde: String(m['desde'] ?? i.fecha ?? ''),
          hasta: String(m['hasta'] ?? m['desde'] ?? ''),
          medioDia: Boolean(m['medioDia']),
          duracion: String(m['duracion'] ?? (m['medioDia'] ? 'medio día' : '')),
          etiqueta: String(m['tipoEtiqueta'] ?? 'Ausencia'),
          meta: m,
          permisoId: typeof m['permisoId'] === 'number' ? m['permisoId'] : null,
        });
      }
      this.proximasAusencias.set(lista.sort((a, b) => a.desde.localeCompare(b.desde)).slice(0, 8));
      return;
    }
    const mios = await this.api
      .get<
        Array<{
          id: number;
          tipo: string;
          fechaDesde: string;
          fechaHasta: string;
          medioDia: boolean;
          mitad?: string | null;
          horaDesde?: string | null;
          horaHasta?: string | null;
          estado: string;
        }>
      >('/permisos/mios')
      .catch(() => []);
    const yo = this.auth.usuario();
    this.proximasAusencias.set(
      mios
        .filter((p) => p.estado === 'aprobado' && p.fechaHasta.slice(0, 10) >= this.hoy)
        .sort((a, b) => a.fechaDesde.localeCompare(b.fechaDesde))
        .slice(0, 8)
        .map((p) => ({
          clave: String(p.id),
          nombre: yo?.nombreCompleto || yo?.email || 'Yo',
          fotoUrl: yo?.fotoUrl ?? null,
          desde: p.fechaDesde.slice(0, 10),
          hasta: p.fechaHasta.slice(0, 10),
          medioDia: p.medioDia,
          duracion: textoDuracion(p),
          etiqueta: mayuscula(p.tipo.replace(/_/g, ' ')),
          meta: null,
          permisoId: p.id,
        })),
    );
  }

  abrirAusencia(a: ProximaAusencia): void {
    if (a.meta) this.ausenciaDetalle.set(a.meta);
    else if (a.permisoId) void this.router.navigate(['/permisos', a.permisoId]);
  }

  /** "27 – 30 sep" o "8 oct" si es un solo dia. */
  rangoCorto(desde: string, hasta: string): string {
    const d = new Date(`${desde}T12:00:00`);
    const h = new Date(`${hasta}T12:00:00`);
    const mes = (x: Date) => MESES[x.getMonth()]!.slice(0, 3);
    if (desde === hasta) return `${d.getDate()} ${mes(d)}`;
    if (d.getMonth() === h.getMonth()) return `${d.getDate()} – ${h.getDate()} ${mes(h)}`;
    return `${d.getDate()} ${mes(d)} – ${h.getDate()} ${mes(h)}`;
  }

  // ---------- panel derecho: tareas ----------

  etiquetaPrioridad(p: TareaDto['prioridad']): string {
    return PRIORIDADES.find((x) => x.value === p)?.label ?? p;
  }

  /** "Vence hoy", "Mañana", "Vencida · 25 sep", "30 sep" o "Sin fecha". */
  vencimiento(t: TareaDto): string {
    const f = t.fechaLimite?.slice(0, 10);
    if (!f) return 'Sin fecha';
    const d = new Date(`${f}T12:00:00`);
    const corta = `${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}`;
    if (t.estado === 'pendiente' && f < this.hoy) return `Vencida · ${corta}`;
    if (f === this.hoy) return 'Vence hoy';
    if (f === isoDe(new Date(Date.now() + 86_400_000))) return 'Mañana';
    return corta;
  }

  // ---------- lo de siempre ----------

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

  cambiarVista(): void {
    this.api_()?.refetchEvents();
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
    this.api_()?.refetchEvents();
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
    this.api_()?.unselect();
  }

  /** Clic en un item del calendario (o del recuadro de un dia en la vista de anio). */
  abrirItem(ev: EventApi): void {
    const props = ev.extendedProps as AgendaItem['meta'] & { tipo?: string };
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
          this.toast.add({ severity: 'info', summary: 'Tarea de otra persona', detail: ev.title });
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
          titulo: ev.title,
          descripcion: (props['descripcion'] as string | null) ?? null,
          lugar: (props['lugar'] as string | null) ?? null,
          inicia: ev.start?.toISOString() ?? '',
          termina: ev.end?.toISOString() ?? ev.start?.toISOString() ?? '',
          todoElDia: ev.allDay,
          editable: Boolean(props['puedeGestionar']),
          esCita: props['tipo'] === 'cita',
          fechaOcurrencia: (props['fechaOcurrencia'] as string | undefined) ?? undefined,
          serie: Boolean(props['serie']),
          anuncioId: (props['anuncioId'] as number | null | undefined) ?? null,
        });
        this.rango.set(null);
        this.modalAgendar.set(true);
        break;
      }
      case 'ausencia':
        this.ausenciaDetalle.set(props as Record<string, unknown>);
        break;
      case 'cumple':
        this.toast.add({ severity: 'info', summary: 'Cumpleaños', detail: ev.title, life: 4000 });
        break;
      case 'aniversario':
        this.toast.add({ severity: 'info', summary: 'Aniversario en la empresa', detail: ev.title, life: 4000 });
        break;
      case 'feriado':
        this.toast.add({ severity: 'info', summary: 'Feriado', detail: ev.title });
        break;
      case 'permiso':
        this.toast.add({ severity: 'info', summary: 'Permiso aprobado', detail: ev.title });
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

  /**
   * "+ Crear": abre el formulario de siempre (ahi se elige evento, tarea o
   * cita), para hoy.
   */
  nuevo(tipo: 'evento' | 'cita'): void {
    this.tipoInicial.set(tipo);
    this.rango.set({ fecha: this.hoy, todoElDia: tipo !== 'evento' });
    this.eventoEdit.set(null);
    this.modalAgendar.set(true);
  }

  // ---------- panel de tareas ----------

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
      this.api_()?.refetchEvents();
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
    // Lo sumado desde un anuncio tampoco: su fecha la pone el anuncio.
    editable: item.tipo === 'cita' || item.meta['anuncioId'] ? false : item.editable,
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

/** Un item de todo el dia que ocupa mas de un dia: se dibuja como barra. */
function esVariosDias(e: EventApi): boolean {
  if (!e.start || !e.end) return false;
  return e.allDay && e.end.getTime() - e.start.getTime() > 26 * 3_600_000;
}

/** Cuando es un item, para el recuadro del dia: "Todo el día", "09:00 – 10:30" o "27 – 30 sep". */
function detalleItem(e: EventApi, fin: Date): string {
  const inicio = e.start!;
  if (e.allDay) {
    if (isoDe(inicio) === isoDe(fin)) return 'Todo el día';
    const mes = (x: Date) => MESES[x.getMonth()]!.slice(0, 3);
    return inicio.getMonth() === fin.getMonth()
      ? `${inicio.getDate()} – ${fin.getDate()} ${mes(fin)}`
      : `${inicio.getDate()} ${mes(inicio)} – ${fin.getDate()} ${mes(fin)}`;
  }
  const hora = (x: Date) => `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
  return e.end ? `${hora(inicio)} – ${hora(e.end)}` : hora(inicio);
}

function colorPunto(e: EventApi): string {
  const tipo = String(e.extendedProps['tipo'] ?? '');
  if (tipo === 'tarea') return e.backgroundColor || '#3fa34d';
  return COLOR_PUNTO[tipo] ?? (e.backgroundColor || '#0b4db5');
}

function horaDe(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isoDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hoyIso(): string {
  return isoDe(new Date());
}

function mesDe(d: Date): { anio: number; mes: number } {
  return { anio: d.getFullYear(), mes: d.getMonth() };
}

function mayuscula(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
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

/** Capas prendidas: todo por defecto; respeta lo que ya estaba guardado de cumpleanos y ausencias. */
function leerCapas(): Record<Capa, boolean> {
  const base: Record<Capa, boolean> = {
    evento: true,
    cita: true,
    tarea: true,
    permiso: true,
    ausencia: leerPreferencia('agenda.ausencias', true),
    cumple: leerPreferencia('agenda.cumples', true),
    aniversario: true,
    feriado: true,
  };
  try {
    const guardado = localStorage.getItem('agenda.capas');
    return guardado ? { ...base, ...(JSON.parse(guardado) as Partial<Record<Capa, boolean>>) } : base;
  } catch {
    return base;
  }
}

function guardarCapas(capas: Record<Capa, boolean>): void {
  try {
    localStorage.setItem('agenda.capas', JSON.stringify(capas));
    // compatibilidad con las preferencias anteriores
    localStorage.setItem('agenda.ausencias', capas.ausencia ? '1' : '0');
    localStorage.setItem('agenda.cumples', capas.cumple ? '1' : '0');
  } catch {
    // sin almacenamiento: no pasa nada
  }
}
