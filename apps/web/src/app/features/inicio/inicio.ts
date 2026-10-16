import { Component, computed, ElementRef, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { PopoverModule } from 'primeng/popover';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { BrandingService } from '../../core/branding.service';
import { PomodoroService, SONIDOS, type FasePomodoro } from '../../core/pomodoro.service';
import { AvisosService } from '../../core/avisos.service';
import { enlaceAviso, resolverAviso } from '../../core/avisos';
import type { TareaDto } from '../agenda/agenda.types';
import type { AnuncioDto } from '../anuncios/anuncio-card';
import { AnuncioDialogo } from '../anuncios/anuncio-dialogo';
import { TablonInicio } from './tablon-inicio';
import type { KpiDia } from '../dashboard/dashboard-base';
import { etiquetaCategoria, tamanoLegible, type DocumentoDto } from '../configuracion/documentos-config';
import { Avatar } from '../../core/avatar';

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

/** Alguien que cumple anios pronto (capa de cumpleanos de la agenda). */
/** Un cumpleanos o un aniversario en la empresa (Proximas celebraciones). */
interface CelebracionLite {
  id: string;
  tipo: 'cumple' | 'aniversario';
  nombre: string;
  fecha: string;
  fotoUrl: string | null;
  /** Solo los aniversarios: cuantos años cumple en la empresa. */
  anios: number | null;
}

/** Lo que devuelve /agenda/celebraciones (items del calendario). */
interface ItemCelebracion {
  id: string;
  tipo: 'cumple' | 'aniversario' | 'feriado';
  titulo: string;
  fecha?: string;
  meta: { nombre?: string; fotoUrl?: string | null; anios?: number };
}

/** Alguien que trabaja hoy y donde marco la entrada (dashboard/metricas). */
interface PersonaTrabajando {
  nombre: string;
  sucursal: string;
  marcoEn: string | null;
  entrada: string | null;
  fotoUrl: string | null;
}

interface TrabajandoHoy {
  enSuOficina: PersonaTrabajando[];
  enOtraSucursal: PersonaTrabajando[];
  fueraDeOficina: PersonaTrabajando[];
  aMano: PersonaTrabajando[];
}

/** Celda del mini calendario de permisos (estilo Bizneo). */
interface DiaMini {
  fecha: string;
  dia: number;
  delMes: boolean;
  esHoy: boolean;
  estado: 'aprobado' | 'pendiente' | null;
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
/** Rango de la linea del turno en "Mi dia": de 06 a 20 h. */
const LINEA_DESDE = 6 * 60;
const LINEA_HASTA = 20 * 60;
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
    Avatar,
    DatePipe,
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    ButtonModule,
    SelectModule,
    PopoverModule,
    AnuncioDialogo,
    TablonInicio,
  ],
  templateUrl: './inicio.html',
  // Los estilos del Inicio v2 (inicio-v2.css) se cargan desde styles.css: todo cuelga
  // de .inicio-v2, asi alcanzan a la tarjeta del carrusel y al dialogo de detalle.
})
export class Inicio implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  protected readonly pomo = inject(PomodoroService);
  protected readonly marca = inject(BrandingService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);
  /** Los numeritos y la lista de la campana: los trae el menu cada 30 s, aca solo se leen. */
  private readonly notif = inject(AvisosService);

  readonly resumen = signal<ResumenAgendaDto | null>(null);
  readonly tareas = signal<TareaDto[]>([]);
  readonly miDia = signal<DiaReporteDto | null>(null);
  readonly vinculado = signal(true);
  readonly permisos = signal<PermisoLite[]>([]);
  readonly anuncios = signal<AnuncioDto[]>([]);
  readonly nuevosAnuncios = signal<Set<number>>(new Set());
  readonly puedoPublicar = signal(false);
  readonly equipoHoy = signal<(KpiDia & { horasExtra: number }) | null>(null);
  /** Quienes de mi gente todavia no marcaron entrada hoy. */
  readonly sinMarcarHoy = signal<Array<{ nombre: string; sucursal: string; fotoUrl?: string | null }>>([]);
  /** Hoy y los seis dias siguientes, con horario y marcas: las fichas de la semana en "Mi dia". */
  readonly semana = signal<DiaReporteDto[]>([]);
  /** Proximas celebraciones (B, elegida el 2026-10-16): las tres que vienen, el feriado y cuantas mas. */
  readonly celebraciones = signal<CelebracionLite[]>([]);
  readonly feriadoProximo = signal<{ nombre: string; fecha: string } | null>(null);
  readonly celebracionesMas = signal(0);
  /** Quienes trabajan hoy, segun donde marcaron (su oficina, otra sucursal, fuera, a mano). */
  readonly trabajandoHoy = signal<TrabajandoHoy | null>(null);

  /** Recuadros de "Trabajando" en el estado del equipo, como en Bizneo. */
  readonly gruposTrabajando = computed(() => {
    const t = this.trabajandoHoy();
    if (!t) return [];
    const aPila = (lista: PersonaTrabajando[], detalle: (p: PersonaTrabajando) => string) =>
      lista.map((p) => ({ nombre: p.nombre, fotoUrl: p.fotoUrl, detalle: detalle(p) }));
    const hora = (p: PersonaTrabajando) => (p.entrada ? ` a las ${p.entrada}` : '');
    const grupos: Array<{
      clave: string;
      titulo: string;
      icono: string;
      personas: ReturnType<typeof aPila>;
      vacio: string;
      /** A dónde lleva el grupo (por defecto, el Dashboard). */
      ruta?: string;
    }> = [
      {
        clave: 'oficina',
        titulo: 'En su oficina',
        icono: 'pi pi-building',
        personas: aPila(t.enSuOficina, (p) => `${p.nombre} · entró${hora(p)} en ${p.sucursal}`),
        vacio: 'Nadie marcó todavía en su sucursal.',
      },
      {
        clave: 'otra',
        titulo: 'En otra sucursal',
        icono: 'pi pi-directions',
        personas: aPila(t.enOtraSucursal, (p) => `${p.nombre} (${p.sucursal}) · marcó en ${p.marcoEn ?? '?'}${hora(p)}`),
        vacio: 'Nadie marcó en otra sucursal.',
      },
      {
        clave: 'fuera',
        titulo: 'Fuera de la oficina',
        icono: 'pi pi-map-marker',
        personas: aPila(t.fueraDeOficina, (p) => `${p.nombre} · marcó desde la app del celular${hora(p)}`),
        vacio: 'Nadie marcó hoy desde la app del celular.',
        // Lleva a las marcas de afuera, con la foto y la ubicación (ADR-066).
        ruta: '/marcas-fuera',
      },
    ];
    if (t.aMano.length > 0) {
      grupos.push({
        clave: 'mano',
        titulo: 'Registrado a mano',
        icono: 'pi pi-pencil',
        personas: aPila(t.aMano, (p) => `${p.nombre} · marca cargada a mano${hora(p)}`),
        vacio: '',
      });
    }
    return grupos;
  });

  /** Lista de personas para la pila de caras, con el texto que aparece al pasar el mouse. */
  pilaDe(
    lista: Array<{ nombre: string; fotoUrl?: string | null; sucursal?: string; detalle?: string }>,
    tipo: 'sinmarcar' | 'ausencia',
  ): Array<{ nombre: string; fotoUrl: string | null; detalle: string }> {
    return lista.map((p) => ({
      nombre: p.nombre,
      fotoUrl: p.fotoUrl ?? null,
      detalle: tipo === 'sinmarcar' ? `${p.nombre} · ${p.sucursal ?? ''}` : `${p.nombre} · ${p.detalle ?? ''}`,
    }));
  }

  readonly ausenciasHoy = signal<Array<{ nombre: string; detalle: string; fotoUrl?: string | null }>>([]);
  /** Permisos y horas extra que esperan mi aprobacion. */
  readonly bandeja = this.notif.bandeja;
  /** Marcas del celular por revisar y cambios de celular por aprobar (ADR-066). */
  readonly afuera = this.notif.afuera;
  /** Avisos sin leer de la campana (para "Notificaciones · N nuevas"). */
  readonly noLeidas = this.notif.noLeidas;
  /** Los 5 sin leer mas nuevos, con el mismo titulo, detalle y destino que la campana. */
  readonly avisos = computed(() =>
    this.notif
      .lista()
      .filter((n) => !n.leida)
      .slice(0, 5)
      .map((n) => {
        const r = resolverAviso(n);
        const e = enlaceAviso(r.ruta);
        return { id: n.id, creado: n.creado, titulo: r.titulo, detalle: r.detalle, ruta: e.ruta, params: e.params };
      }),
  );
  readonly notifAbiertas = signal(false);
  /** Cada bloque aparece cuando llega lo suyo: la pagina no espera al mas lento. */
  readonly tareasListas = signal(false);
  readonly anunciosListos = signal(false);
  readonly equipoListo = signal(false);

  /** Saldo de vacaciones (ADR-022): ganados, tomados y lo que queda. */
  readonly saldoVac = signal<{ ganados: number; tomados: number; saldo: number } | null>(null);
  /** Mi lugar en el organigrama: cargo, area, a quien reporto y quien aprueba mis permisos. */
  readonly miLugar = signal<{
    cargo: string | null;
    area: { nombre: string; color: string | null } | null;
    sucursal: string | null;
    jefeDirecto: { nombres: string; via: string; fotoUrl?: string | null } | null;
    aprueba: { nombres: string; via: string } | null;
  } | null>(null);
  /** Salud del organigrama, para quien lo administra. */
  readonly saludOrg = signal<{ sinUsuarioConGente: Array<{ nombre: string; aCargo: number }>; rolJefeSinGente: Array<{ nombreCompleto: string | null; email: string }>; sinCargo: number } | null>(null);
  readonly puedoVerSalud = computed(() => this.auth.tiene('configuracion.gestionar'));

  /** Marca leidos los avisos de la campana; lo que requiere accion (la bandeja) se queda. */
  async marcarAvisosLeidos(): Promise<void> {
    await this.notif.marcarLeidas();
    this.notifAbiertas.set(false);
  }

  /** Manuales, politicas y formularios que me tocan (ADR-030). */
  readonly documentos = signal<DocumentoDto[]>([]);
  /** Anuncio abierto en el dialogo de detalle (tarjeta completa: fotos, video, comentarios). */
  /** El anuncio abierto en el detalle (por id: el dialogo lo carga completo). */
  readonly anuncioAbierto = signal<number | null>(null);
  readonly puedoSubirDocs = computed(() => this.auth.tiene('documentos.gestionar'));

  urlDoc(d: DocumentoDto, descargar = false): string {
    return `/api/v1/documentos/${d.id}/archivo${descargar ? '?descargar=1' : ''}`;
  }

  quickTitulo = '';
  readonly creandoQuick = signal(false);

  readonly duracionesFoco = [15, 25, 30, 45, 50];
  readonly duracionesDescanso = [5, 10, 15, 20];
  readonly sonidos = SONIDOS;
  readonly volumenes = [0, 20, 40, 60, 80, 100];
  readonly fases: Array<{ value: FasePomodoro; label: string }> = [
    { value: 'foco', label: 'Pomodoro' },
    { value: 'descanso', label: 'Descanso' },
    { value: 'descansoLargo', label: 'Descanso largo' },
  ];

  readonly esGestion = computed(() => this.auth.tiene('reportes.ver'));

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

  /** Dias sin la "d": 247, 2.5. */
  numeroDias(n: number): string {
    return n % 1 ? n.toFixed(1) : String(n);
  }

  /** Porcentaje de la barra de vacaciones (un minimo visible si hay algo). */
  pctVac(parte: number, total: number): number {
    if (parte <= 0 || total <= 0) return 0;
    return Math.max(1.5, Math.min(100, (parte / total) * 100));
  }

  /** "Septiembre 2026" */
  tituloMesMayus(): string {
    const t = this.tituloMesMini();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  /** Solo las semanas que tienen dias del mes (5 o 6 filas, como la maqueta). */
  readonly diasMiniVisibles = computed(() => {
    const dias = this.diasMini();
    const filas: DiaMini[] = [];
    for (let i = 0; i < dias.length; i += 7) {
      const semana = dias.slice(i, i + 7);
      if (semana.some((d) => d.delMes)) filas.push(...semana);
    }
    return filas;
  });

  /**
   * Recursos del costado: los documentos que me tocan (ADR-030) y los accesos
   * que no estan ya en la pantalla, cada uno con su caja de color.
   */
  readonly recursos = computed(() => {
    const colorDoc: Record<string, { color: string; icono: string }> = {
      politica: { color: 'amarillo', icono: 'pi pi-shield' },
      manual: { color: 'naranja', icono: 'pi pi-book' },
      formulario: { color: 'azul', icono: 'pi pi-file-edit' },
      otro: { color: 'azul', icono: 'pi pi-file' },
    };
    const docs = this.documentos().map((d) => ({
      clave: `doc-${d.id}`,
      texto: d.titulo,
      detalle: `${etiquetaCategoria(d.categoria)} · PDF · ${tamanoLegible(d.tamano)}`,
      href: this.urlDoc(d) as string | null,
      ruta: null as string | null,
      params: null as Record<string, number> | null,
      ...(colorDoc[d.categoria] ?? colorDoc['otro']!),
    }));
    const accesos: Array<{ clave: string; texto: string; detalle: string; href: string | null; ruta: string | null; params?: Record<string, number> | null; color: string; icono: string }> = [];
    if (this.auth.tiene('configuracion.gestionar')) accesos.push({ clave: 'organigrama', texto: 'Organigrama', detalle: 'Áreas, cargos y quién reporta a quién', href: null, ruta: '/configuracion', color: 'azul', icono: 'pi pi-sitemap' });
    // ?celular=1: la agenda abre directo el enlace para suscribirse desde el telefono
    accesos.push({ clave: 'celular', texto: 'Agenda en mi celular', detalle: 'Tu agenda en el calendario del teléfono', href: null, ruta: '/agenda', params: { celular: 1 }, color: 'verde', icono: 'pi pi-mobile' });
    if (this.auth.tiene('reportes.ver')) accesos.push({ clave: 'reportes', texto: 'Reportes de mi equipo', detalle: 'Asistencia de tu equipo', href: null, ruta: '/reportes', color: 'violeta', icono: 'pi pi-chart-bar' });
    accesos.push({ clave: 'ficha', texto: 'Mi ficha', detalle: 'Tus datos personales y de contacto', href: null, ruta: '/mi-perfil', color: 'azul', icono: 'pi pi-id-card' });
    return [...docs, ...accesos];
  });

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
    // Los 6 que se muestran: primero los no leidos y despues los ultimos (antes se traian 50)
    const [sinLeer, ultimos] = await Promise.all([
      this.api.get<AnuncioDto[]>('/anuncios', { filtro: 'noLeidos', limite: 6 }).catch(() => [] as AnuncioDto[]),
      this.api.get<AnuncioDto[]>('/anuncios', { filtro: 'todos', limite: 6 }).catch(() => [] as AnuncioDto[]),
    ]);
    const ya = new Set(sinLeer.map((a) => a.id));
    const lista = [...sinLeer, ...ultimos.filter((a) => !ya.has(a.id))];
    // Un anuncio por vista, de a uno hacia la derecha; los no leidos primero. El resto vive en Ver todos.
    const feed = [...lista].sort((a, b) => Number(a.loVi) - Number(b.loVi)).slice(0, 6);
    this.anuncios.set(feed);
    // El "visto" lo marca cada tarjeta cuando de verdad estuvo en pantalla.
    this.nuevosAnuncios.set(new Set(feed.filter((a) => !a.loVi).map((a) => a.id)));
  }

  recargarAnuncios(): void {
    void this.cargarAnuncios();
  }

  // ---------- carrusel del tablon ----------

  private readonly tablon = viewChild<ElementRef<HTMLDivElement>>('tablon');
  /** Cual anuncio esta a la vista (para los puntos y para saber cuales asoman). */
  readonly indiceTablon = signal(0);
  /** Arrastre con el mouse (el dedo y el touchpad ya deslizan solos con scroll-snap). */
  readonly arrastrandoTablon = signal(false);
  private arrastre: { id: number; x: number; scroll: number; desde: number; movio: boolean } | null = null;

  /** Centra la tarjeta i; la primera y la ultima quedan pegadas al borde (como scroll-snap "center"). */
  irAlAnuncio(i: number): void {
    const el = this.tablon()?.nativeElement;
    const tarjeta = el?.children.item(i) as HTMLElement | null;
    if (!el || !tarjeta) return;
    el.scrollTo({ left: tarjeta.offsetLeft - (el.clientWidth - tarjeta.offsetWidth) / 2, behavior: 'smooth' });
    this.indiceTablon.set(i);
  }

  /** La tarjeta cuyo centro esta mas cerca del centro del carrusel. */
  alScrollTablon(): void {
    const el = this.tablon()?.nativeElement;
    if (!el || el.children.length === 0) return;
    const centro = el.scrollLeft + el.clientWidth / 2;
    let mejor = 0;
    let distancia = Number.POSITIVE_INFINITY;
    Array.from(el.children).forEach((c, i) => {
      const t = c as HTMLElement;
      const d = Math.abs(t.offsetLeft + t.offsetWidth / 2 - centro);
      if (d < distancia) {
        distancia = d;
        mejor = i;
      }
    });
    this.indiceTablon.set(mejor);
  }

  arrastreInicio(e: PointerEvent): void {
    const el = this.tablon()?.nativeElement;
    if (!el || e.pointerType !== 'mouse' || e.button !== 0 || this.anuncios().length < 2) return;
    this.arrastre = { id: e.pointerId, x: e.clientX, scroll: el.scrollLeft, desde: this.indiceTablon(), movio: false };
  }

  arrastreMover(e: PointerEvent): void {
    const a = this.arrastre;
    const el = this.tablon()?.nativeElement;
    if (!a || !el || e.pointerId !== a.id) return;
    const dx = e.clientX - a.x;
    if (!a.movio) {
      if (Math.abs(dx) < 6) return;
      // Recien aca se captura el puntero: un clic sin mover sigue llegando a la tarjeta
      a.movio = true;
      el.setPointerCapture(a.id);
      window.getSelection()?.removeAllRanges();
      this.arrastrandoTablon.set(true);
    }
    el.scrollLeft = a.scroll - dx;
  }

  /** Al soltar: si se arrastro mas de 60 px pasa al vecino, si no vuelve al que estaba. */
  arrastreFin(e: PointerEvent): void {
    const a = this.arrastre;
    this.arrastre = null;
    if (!a?.movio) return;
    this.arrastrandoTablon.set(false);
    const dx = e.clientX - a.x;
    const destino = Math.abs(dx) > 60 ? a.desde + (dx < 0 ? 1 : -1) : a.desde;
    this.irAlAnuncio(Math.min(this.anuncios().length - 1, Math.max(0, destino)));
  }

  /** Editar se hace en la pagina del tablon: llega con el editor abierto. */
  irAlTablon(a?: AnuncioDto): void {
    void this.router.navigate(['/anuncios'], a ? { queryParams: { editar: a.id } } : {});
  }

  ngOnDestroy(): void {
    if (this.reloj !== null) clearInterval(this.reloj);
  }

  /**
   * Primero el resumen de la agenda (dice que dia es hoy en la zona de la
   * empresa) y despues todo lo demas a la vez, cada bloque por su cuenta:
   * lo que llega se muestra, sin esperar al mas lento. Lo que falla deja su
   * bloque vacio. Los avisos y la bandeja los trae el menu (AvisosService).
   */
  private async cargar(): Promise<void> {
    const resumen = await this.api.get<ResumenAgendaDto>('/agenda/resumen').catch(() => null);
    if (!resumen) {
      this.tareasListas.set(true);
      this.anunciosListos.set(true);
      this.equipoListo.set(true);
      return;
    }
    this.resumen.set(resumen);
    const hoy = resumen.hoy;
    const hasta = sumarDias(hoy, 6);
    const veEquipo = this.auth.tiene('agenda.equipo') || this.auth.tiene('agenda.todos');
    await Promise.allSettled([
      this.api
        .get<TareaDto[]>('/tareas/mias', { estado: 'pendiente' })
        .then((t) => this.tareas.set(t))
        .finally(() => this.tareasListas.set(true)),
      this.api
        .get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', { desde: hoy, hasta })
        .then((a) => {
          this.vinculado.set(a.vinculado);
          const dias = a.empleado?.dias ?? [];
          this.miDia.set(dias.find((d) => d.fecha === hoy) ?? null);
          this.semana.set(dias.slice(0, 7));
        })
        .catch(() => this.vinculado.set(false)),
      this.api.get<PermisoLite[]>('/permisos/mios').then((p) => this.permisos.set(p)),
      this.cargarAnuncios().finally(() => this.anunciosListos.set(true)),
      this.esGestion() ? this.cargarEquipo(hoy) : Promise.resolve(this.equipoListo.set(true)),
      this.api.get<ItemCelebracion[]>('/agenda/celebraciones', { desde: hoy, hasta: sumarDias(hoy, 60) }).then((items) => {
        const gente: CelebracionLite[] = [];
        for (const i of items) {
          if (i.tipo === 'feriado') continue;
          gente.push({
            id: i.id,
            tipo: i.tipo,
            nombre: i.meta.nombre ?? i.titulo,
            fecha: i.fecha ?? hoy,
            fotoUrl: i.meta.fotoUrl ?? null,
            anios: i.meta.anios ?? null,
          });
        }
        const feriado = items.find((i) => i.tipo === 'feriado');
        this.celebraciones.set(gente.slice(0, 3));
        this.celebracionesMas.set(Math.max(0, gente.length - 3));
        this.feriadoProximo.set(feriado ? { nombre: feriado.titulo, fecha: feriado.fecha ?? hoy } : null);
      }),
      veEquipo
        ? this.api
            .get<Array<{ meta: { nombre: string; tipoEtiqueta: string; medioDia: boolean; fotoUrl?: string | null } }>>('/agenda/ausencias', { desde: hoy, hasta: hoy })
            .then((ausencias) =>
              this.ausenciasHoy.set(
                ausencias.map((a) => ({ nombre: a.meta.nombre, detalle: a.meta.tipoEtiqueta + (a.meta.medioDia ? ' (medio día)' : ''), fotoUrl: a.meta.fotoUrl ?? null })),
              ),
            )
        : Promise.resolve(),
      this.api.get<DocumentoDto[]>('/documentos').then((d) => this.documentos.set(d)),
      this.api
        .get<{
          vinculado: boolean;
          resumen?: { ganados: number; tomados: number; tomadosPrevios: number; ajustesAFavor: number; saldo: number; proporcionalEnCurso: number; saldoConDuodecimas: number };
        }>('/vacaciones/mias')
        .then((vac) =>
          // Como la pagina de Vacaciones (ADR-060): ganados incluye lo sumado a mano y las
          // duodecimas de la gestion en curso; tomados, lo del sistema mas lo registrado sin fecha.
          this.saldoVac.set(
            vac.vinculado && vac.resumen
              ? {
                  ganados: Math.round((vac.resumen.ganados + vac.resumen.ajustesAFavor + vac.resumen.proporcionalEnCurso) * 100) / 100,
                  tomados: vac.resumen.tomados + vac.resumen.tomadosPrevios,
                  saldo: vac.resumen.saldoConDuodecimas,
                }
              : null,
          ),
        ),
      this.api
        .get<{ vinculado?: boolean; ficha: { cargo: string | null } | null; area: { nombre: string; color: string | null } | null; sucursal: { codigo: string } | null; jefeDirecto: { nombres: string; via: string } | null; aprueba: { nombres: string; via: string } | null }>('/mi-ficha')
        .then((ficha) =>
          this.miLugar.set(
            ficha.vinculado !== false
              ? { cargo: ficha.ficha?.cargo ?? null, area: ficha.area, sucursal: ficha.sucursal?.codigo ?? null, jefeDirecto: ficha.jefeDirecto, aprueba: ficha.aprueba }
              : null,
          ),
        ),
      this.puedoVerSalud()
        ? this.api
            .get<{ sinUsuarioConGente: Array<{ nombre: string; aCargo: number }>; rolJefeSinGente: Array<{ nombreCompleto: string | null; email: string }>; sinCargo: unknown[] }>('/config/flujo-permisos')
            .then((salud) => this.saludOrg.set({ sinUsuarioConGente: salud.sinUsuarioConGente, rolJefeSinGente: salud.rolJefeSinGente, sinCargo: salud.sinCargo.length }))
        : Promise.resolve(),
    ]);
  }

  /** "Estado de mi equipo": solo hoy, con el endpoint liviano (no los 14 dias del dashboard). */
  private async cargarEquipo(hoy: string): Promise<void> {
    try {
      const m = await this.api.get<{ hoy: KpiDia & { horasExtra: number }; sinMarcarHoy: Array<{ nombre: string; sucursal: string; fotoUrl?: string | null }>; trabajandoHoy: TrabajandoHoy }>('/dashboard/hoy', { dia: hoy });
      this.equipoHoy.set(m.hoy);
      this.sinMarcarHoy.set(m.sinMarcarHoy);
      this.trabajandoHoy.set(m.trabajandoHoy);
    } catch {
      this.equipoHoy.set(null);
    } finally {
      this.equipoListo.set(true);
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
      this.creandoTarea.set(false);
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

  /** Nueva tarea en linea (boton "Nueva" de Mis tareas). */
  readonly creandoTarea = signal(false);
  private readonly inputNuevaTarea = viewChild<ElementRef<HTMLInputElement>>('nuevaTarea');

  abrirNuevaTarea(): void {
    this.creandoTarea.set(!this.creandoTarea());
    if (this.creandoTarea()) setTimeout(() => this.inputNuevaTarea()?.nativeElement.focus());
  }

  /** Chip de la fecha limite: Vencida, Vence hoy, Mañana o "30 sep". */
  chipTarea(t: TareaDto): { texto: string; color: 'rojo' | 'naranja' | 'azul' | 'gris' } | null {
    const f = t.fechaLimite?.slice(0, 10);
    if (!f) return null;
    const hoy = this.resumen()?.hoy ?? isoDe(new Date());
    if (f < hoy) return { texto: 'Vencida', color: 'rojo' };
    if (f === hoy) return { texto: 'Vence hoy', color: 'naranja' };
    if (f === sumarDias(hoy, 1)) return { texto: 'Mañana', color: 'azul' };
    const d = new Date(`${f}T12:00:00`);
    return { texto: `${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}`, color: 'gris' };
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

  /** Estado del reloj en palabras, con el color del punto. */
  readonly estadoReloj = computed<{ texto: string; punto: 'naranja' | 'verde' | 'gris' }>(() => {
    if (!this.vinculado()) return { texto: 'Tu cuenta no está vinculada al biométrico', punto: 'gris' };
    const j = this.jornada();
    if (!j) return { texto: 'Hoy no es día laborable', punto: 'gris' };
    switch (j.estado) {
      case 'sin_entrada':
        return { texto: 'Aún no marcaste entrada', punto: 'naranja' };
      case 'trabajando':
        return { texto: 'Trabajando', punto: 'verde' };
      case 'descanso':
        return { texto: 'En descanso', punto: 'naranja' };
      default:
        return { texto: 'Jornada cerrada', punto: 'gris' };
    }
  });

  /**
   * Debajo del reloj: a que hora entraste y cuanto falta para completar la
   * jornada; sin entrada, a que hora es. El estado en si (trabajando, en
   * descanso...) va en el recuadro del final del panel.
   */
  readonly pieReloj = computed<string | null>(() => {
    const dia = this.miDia();
    const j = this.jornada();
    if (!dia || !j) return null;
    if (j.estado === 'sin_entrada') {
      const e = dia.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
      return e ? `Tu entrada es a las ${e.slice(0, 5)}` : null;
    }
    const entro = `Entraste a las ${j.entrada}`;
    if (j.estado === 'cerrada') return entro;
    const esperados = this.minutosEsperados(dia);
    const falta = esperados === null ? null : esperados - Math.floor(j.ms / 60000);
    if (falta === null) return entro;
    return `${entro} · ${falta > 0 ? `te faltan ${duracionTexto(falta)}` : 'ya completaste tu jornada'}`;
  });

  /**
   * La linea del turno de hoy (06 a 20 h): los tramos esperados del horario
   * (dos si hay descanso) y la marca AHORA, en porcentajes del ancho.
   */
  readonly lineaTurno = computed(() => {
    const dia = this.miDia();
    const aMin = (rol: string) => {
      const v = dia?.asignaciones.find((a) => a.rol === rol)?.esperado;
      if (!v) return null;
      const [h, m] = v.split(':').map(Number);
      return (h ?? 0) * 60 + (m ?? 0);
    };
    const pos = (min: number) => ((Math.min(Math.max(min, LINEA_DESDE), LINEA_HASTA) - LINEA_DESDE) / (LINEA_HASTA - LINEA_DESDE)) * 100;
    const e1 = aMin('entrada_jornada');
    const s2 = aMin('salida_jornada');
    const s1 = aMin('salida_descanso');
    const e2 = aMin('entrada_descanso');
    const tramos: Array<{ izq: number; ancho: number }> = [];
    if (e1 !== null && s2 !== null && s2 > e1) {
      const partes = s1 !== null && e2 !== null && s1 > e1 && e2 < s2 ? [[e1, s1], [e2, s2]] : [[e1, s2]];
      for (const [a, b] of partes) tramos.push({ izq: pos(a!), ancho: Math.max(0, pos(b!) - pos(a!)) });
    }
    const ahora = this.ahora();
    const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
    return {
      tramos,
      ahora: minAhora >= LINEA_DESDE && minAhora <= LINEA_HASTA ? pos(minAhora) : null,
      rango: dia ? this.rangoEsperado(dia) : null,
      horas: dia ? this.horasEsperadas(dia) : null,
    };
  });

  readonly horasLinea = ['06', '08', '10', '12', '14', '16', '18', '20'];

  /**
   * Ficha de un dia de la semana. El nombre viene en tres largos y la ficha
   * muestra el que entra (2026-10-16: nunca cortado): "Viernes 16", "Vie 16";
   * hoy, "Hoy · Viernes 16", "Hoy · Vie 16" o "Hoy". Libre, feriado y permiso
   * se distinguen entre si y de un dia con turno.
   */
  fichaDia(d: DiaReporteDto): {
    largo: string;
    medio: string;
    corto: string;
    valor: string;
    tipo: 'hoy' | 'libre' | 'feriado' | 'permiso' | 'normal';
  } {
    const fecha = new Date(`${d.fecha}T12:00:00`);
    const largoDia = `${capitalizar(DIAS_SEMANA[fecha.getDay()] ?? '')} ${fecha.getDate()}`;
    const cortoDia = `${DIAS_CORTOS[fecha.getDay()]} ${fecha.getDate()}`;
    const esHoy = d.fecha === (this.resumen()?.hoy ?? '');
    const n = esHoy
      ? { largo: `Hoy · ${largoDia}`, medio: `Hoy · ${cortoDia}`, corto: 'Hoy' }
      : { largo: largoDia, medio: cortoDia, corto: cortoDia };
    if (d.feriadoNombre) return { ...n, valor: 'Feriado', tipo: esHoy ? 'hoy' : 'feriado' };
    if (d.permiso) return { ...n, valor: 'Permiso', tipo: esHoy ? 'hoy' : 'permiso' };
    if (!d.laborable) return { ...n, valor: 'Libre', tipo: esHoy ? 'hoy' : 'libre' };
    return { ...n, valor: this.horasEsperadas(d) ?? 'Sin horario', tipo: esHoy ? 'hoy' : 'normal' };
  }

  formatoHms(ms: number): string {
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${dos(h)}:${dos(m)}:${dos(s)}`;
  }

  // ---------- turno esperado ----------

  /** "08:30 – 18:30" con lo esperado del turno; null si no hay jornada. */
  rangoEsperado(dia: DiaReporteDto): string | null {
    const entrada = dia.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
    const salida = dia.asignaciones.find((a) => a.rol === 'salida_jornada')?.esperado;
    if (!entrada || !salida) return null;
    return `${entrada.slice(0, 5)} – ${salida.slice(0, 5)}`;
  }

  /** Horas de jornada esperada, sin contar el descanso marcado en el turno. */
  horasEsperadas(dia: DiaReporteDto): string | null {
    const total = this.minutosEsperados(dia);
    if (total === null) return null;
    return total % 60 === 0 ? `${total / 60}h` : `${Math.floor(total / 60)}h ${total % 60}m`;
  }

  /** Los minutos de la jornada esperada, sin el descanso; null si no hay turno. */
  minutosEsperados(dia: DiaReporteDto): number | null {
    const min = (rol: string) => {
      const v = dia.asignaciones.find((a) => a.rol === rol)?.esperado;
      if (!v) return null;
      const [h, m] = v.split(':').map(Number);
      return (h ?? 0) * 60 + (m ?? 0);
    };
    const e1 = min('entrada_jornada'), s2 = min('salida_jornada');
    if (e1 === null || s2 === null) return null;
    const s1 = min('salida_descanso'), e2 = min('entrada_descanso');
    const total = s2 - e1 - (s1 !== null && e2 !== null ? e2 - s1 : 0);
    return total > 0 ? total : null;
  }

  // ---------- celebraciones y avisos ----------

  iniciales(nombre: string): string {
    const partes = nombre.split(/[\s.,_-]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  /** Para el bloque de fecha de los eventos: mes arriba, dia abajo. */
  bloqueFecha(iso: string): { mes: string; dia: number } {
    const d = new Date(iso);
    return { mes: MESES[d.getMonth()]!.slice(0, 3), dia: d.getDate() };
  }

  /** "14 oct" */
  fechaCortaMin(fecha: string): string {
    const d = new Date(`${fecha}T12:00:00`);
    return `${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}`;
  }

  /** Color de fondo para las iniciales cuando no hay foto (siempre el mismo por persona). */
  colorAvatar(nombre: string): string {
    const paleta = ['#0b4db5', '#29a8e0', '#21b0a0', '#c98a00', '#e0782f', '#3fa34d', '#6a3fd1', '#d1435b'];
    let h = 0;
    for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) | 0;
    return paleta[Math.abs(h) % paleta.length]!;
  }

  esHoyCumple(fecha: string): boolean {
    return fecha === (this.resumen()?.hoy ?? '');
  }

  /** "Hoy", "Mañana" o "20 oct". */
  cuandoCelebra(fecha: string): string {
    const hoy = this.resumen()?.hoy;
    if (fecha === hoy) return 'Hoy';
    if (hoy && fecha === sumarDias(hoy, 1)) return 'Mañana';
    return this.fechaCortaMin(fecha);
  }

  /** "Cumpleaños" o "3 años aquí". */
  queCelebra(c: CelebracionLite): string {
    if (c.tipo === 'cumple') return 'Cumpleaños';
    return c.anios === 1 ? '1 año aquí' : `${c.anios ?? ''} años aquí`;
  }

  /** "hoy", "mañana" o "lunes 2 de noviembre" (el feriado que viene). */
  fechaFeriado(fecha: string): string {
    const hoy = this.resumen()?.hoy;
    if (fecha === hoy) return 'hoy';
    if (hoy && fecha === sumarDias(hoy, 1)) return 'mañana';
    const d = new Date(`${fecha}T12:00:00`);
    return `${DIAS_SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  }

  nombresDe(lista: Array<{ nombre: string }>): string {
    return lista.slice(0, 3).map((x) => x.nombre).join(', ');
  }

  // ---------- pomodoro ----------

  elegirFase(fase: FasePomodoro): void {
    this.pomo.elegirFase(fase);
  }

  fechaLarga(): string {
    const d = new Date();
    return `${DIAS_SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  }

  /** "Sábado 26 de septiembre", arriba del reloj de Mi día. */
  fechaSaludo(): string {
    const f = this.fechaLarga();
    return f.charAt(0).toUpperCase() + f.slice(1);
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}

function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDe(d);
}

function isoDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mesDeHoy(): { anio: number; mes: number } {
  const d = new Date();
  return { anio: d.getFullYear(), mes: d.getMonth() };
}

/** 'HH:MM' de hoy -> timestamp en ms (null si no hay marca). */
/** "viernes" -> "Viernes". */
function capitalizar(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** 224 -> "3 h 44 min"; 40 -> "40 min"; 120 -> "2 h". */
function duracionTexto(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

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
