import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { FONDOS_ANUNCIO, MAX_TEXTO_FONDO, NOMBRES_FONDO, cssFondoAnuncio } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AnuncioCard, type AnuncioDto } from './anuncio-card';
import { TextoFondo } from './texto-fondo';
import { AnuncioDialogo } from './anuncio-dialogo';
import { EncuadreFoto } from './encuadre-foto';
import { CENTRADO, estiloEncuadre, urlFotoAnuncio, type Encuadre } from './formato-anuncio';
import { pleno } from '../../core/colores';
import { Avatar } from '../../core/avatar';
import { CalendarioRango } from '../../core/calendario-rango';

const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];
const POR_PAGINA = 24;
const MAX_FOTOS = 4;
const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;

/** Lo que se puede publicar (plan de Anuncios, fase 3). */
type TipoPublicacion = 'texto' | 'fondo' | 'fotos' | 'video' | 'evento' | 'encuesta';

type Filtro = 'todos' | 'noLeidos' | 'fijados' | 'eventos' | 'guardados' | 'mios' | 'archivados';

interface ResumenDto {
  todos: number;
  noLeidos: number;
  fijados: number;
  eventos: number;
  mios: number;
  archivados: number;
  /** Los que guarde para despues (ADR-075). */
  guardados?: number;
  /** Cuantos hay por area (id 0 = toda la empresa). */
  porArea?: Array<{ id: number; nombre: string; color: string | null; total: number }>;
}

/** Alguien que cumple anios pronto (capa de cumpleanos de la agenda). */
interface CumpleDto {
  fecha?: string;
  meta: { empleadoId: number; nombre: string; fotoUrl?: string | null };
}

interface DestinosDto {
  empresa: boolean;
  areas: Array<{ id: number; nombre: string }>;
}

interface FotoLista {
  mime: string;
  base64: string;
  vista: string; // dataURL para el preview
  /** Version chica (1080 px) en base64, para el muro. */
  mini: string;
  /** Que parte se ve en las tarjetas (formato unico 16:9). */
  encuadre: Encuadre;
}

/**
 * Tablon de anuncios v2 (maqueta-anuncios.html): muro de una columna con cada
 * publicacion completa (texto, foto, evento, reacciones y comentarios a la
 * vista). A la izquierda los filtros con su conteo y las areas; a la derecha
 * los proximos eventos, cuanto se leyo lo mio y los cumpleanos. El detalle
 * sigue abriendose en un dialogo con enlace propio (?id=). ADR-037.
 */
@Component({
  selector: 'app-anuncios',
  imports: [
    Avatar,
    CalendarioRango,
    DatePipe,
    FormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    CheckboxModule,
    AnuncioCard,
    AnuncioDialogo,
    EncuadreFoto,
    TextoFondo,
    RouterLink,
  ],
  templateUrl: './anuncios.html',
})
export class Anuncios implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);

  readonly lista = signal<AnuncioDto[]>([]);
  readonly cargando = signal(true);
  readonly cargandoMas = signal(false);
  readonly hayMas = signal(false);
  readonly resumen = signal<ResumenDto | null>(null);
  readonly proximos = signal<AnuncioDto[]>([]);
  readonly misAnuncios = signal<AnuncioDto[]>([]);
  readonly destinos = signal<DestinosDto>({ empresa: false, areas: [] });
  /** Los que eran nuevos al cargarlos: mantienen el badge durante la visita. */
  readonly nuevos = signal<Set<number>>(new Set());

  readonly filtro = signal<Filtro>('todos');
  /** Solo los de un area (0 = toda la empresa); null = todas. */
  readonly areaFiltro = signal<number | null>(null);
  readonly areas = computed(() => this.resumen()?.porArea ?? []);
  readonly nombreAreaFiltro = computed(() => this.areas().find((a) => a.id === this.areaFiltro())?.nombre ?? null);
  readonly cumples = signal<Array<{ clave: string; nombre: string; fotoUrl: string | null; fecha: string }>>([]);
  readonly busqueda = signal('');
  private esperaBusqueda: ReturnType<typeof setTimeout> | undefined;

  /** El detalle abierto sale de la URL (?id=): se puede compartir y el Atras lo cierra. */
  readonly abiertoId = toSignal(
    this.ruta.queryParamMap.pipe(
      map((q) => {
        const id = Number(q.get('id'));
        return Number.isInteger(id) && id > 0 ? id : null;
      }),
    ),
    { initialValue: null },
  );

  // ---------- editor ----------
  readonly modal = signal(false);
  readonly editando = signal<AnuncioDto | null>(null);
  readonly guardando = signal(false);
  readonly arrastrando = signal(false);
  titulo = '';
  cuerpo = '';
  destinoId: number | 0 = 0; // 0 = toda la empresa
  /** A quien le va lo proximo que publique (el selector del composer). */
  destinoElegido: number | null = null;
  /** Se entro por "Video": se recuerda donde va el enlace. */
  readonly pistaVideo = signal(false);
  fijado = false;
  fotos: FotoLista[] = [];
  /** Al editar: las fotos que ya tiene y las que se van a sacar. */
  fotosExistentes: number[] = [];
  fotosQuitar = new Set<number>();
  /** Encuadre de las fotos que ya tiene el anuncio (por id). */
  encuadresExistentes: Record<number, Encuadre> = {};
  readonly estiloEncuadre = estiloEncuadre;
  readonly pleno = pleno;

  /** Foto que se esta encuadrando (nueva por indice o existente por id) y el valor en edicion. */
  readonly encuadrando = signal<{ src: string; nueva: number | null; existente: number | null } | null>(null);
  readonly valorEncuadre = signal<Encuadre>(CENTRADO);
  esEvento = false;
  eventoFecha = '';
  eventoHora = '19:00';
  /** El evento puede ir entre dos fechas (YYYY-MM-DD); vacío = el mismo día. */
  eventoHasta = '';
  eventoLugar = '';
  /** Lectura obligatoria y encuesta (ADR-075). */
  lecturaObligatoria = false;
  esEncuesta = false;
  opciones: string[] = ['', ''];
  encuestaCierra = '';
  /** Al editar: si el anuncio ya tenia encuesta (para avisar que se quita). */
  private teniaEncuesta = false;

  // ---------- "¿Qué quieres publicar?" (plan de Anuncios, fase 3; ADR-078) ----------
  /** El tipo elegido; null = todavía no eligió (se ve la grilla). */
  tipo: TipoPublicacion | null = null;
  readonly tipos: Array<{ valor: TipoPublicacion; nombre: string; icono: string; color: string; detalle: string }> = [
    { valor: 'texto', nombre: 'Texto', icono: 'pi-align-left', color: '#101a2e', detalle: 'Un comunicado con título y texto' },
    { valor: 'fondo', nombre: 'Texto con fondo', icono: 'pi-palette', color: 'linear-gradient(135deg, #0b4db5, #3fa34d)', detalle: 'Un mensaje corto sobre un color de la marca' },
    { valor: 'fotos', nombre: 'Fotos', icono: 'pi-images', color: '#3fa34d', detalle: 'Hasta 4 fotos, con su texto' },
    { valor: 'video', nombre: 'Video', icono: 'pi-youtube', color: '#e53935', detalle: 'Un enlace de YouTube que se reproduce en el muro' },
    { valor: 'evento', nombre: 'Evento', icono: 'pi-calendar', color: '#0b4db5', detalle: 'Fecha y lugar; la gente dice "Asistiré"' },
    { valor: 'encuesta', nombre: 'Encuesta', icono: 'pi-chart-bar', color: '#6a4fc9', detalle: 'De 2 a 5 opciones, un voto por persona' },
  ];
  /** "Texto con fondo": un fondo de la marca (nombre) o un color propio (#rrggbb), y el color del texto. */
  fondo: string = 'azul';
  colorTexto = '#ffffff';
  fondoPersonal = '#0b4db5';
  readonly fondos = NOMBRES_FONDO.map((n) => ({ valor: n, nombre: FONDOS_ANUNCIO[n].nombre, css: cssFondoAnuncio(n) }));
  readonly maxTextoFondo = MAX_TEXTO_FONDO;

  elegirTipo(t: TipoPublicacion): void {
    this.tipo = t;
    if (t === 'evento') this.esEvento = true;
    if (t === 'encuesta') this.esEncuesta = true;
    if (t === 'video') this.pistaVideo.set(true);
  }

  cambiarTipo(): void {
    this.tipo = null;
  }

  nombreTipo(): string {
    return this.tipos.find((t) => t.valor === this.tipo)?.nombre ?? '';
  }

  iconoTipo(): string {
    return this.tipos.find((t) => t.valor === this.tipo)?.icono ?? 'pi-align-left';
  }

  /** Las fotos van con todo menos con el texto con fondo y la encuesta. */
  conFotos(): boolean {
    return this.tipo !== 'fondo' && this.tipo !== 'encuesta';
  }

  esFondoPersonal(): boolean {
    return this.fondo.startsWith('#');
  }

  /** El tipo que se deduce de un anuncio que ya existe (al editar). */
  private tipoDe(a: AnuncioDto): TipoPublicacion {
    if (a.fondo) return 'fondo';
    if (a.encuesta) return 'encuesta';
    if (a.eventoFecha || a.eventoLugar) return 'evento';
    if (YOUTUBE.test(a.cuerpo)) return 'video';
    return a.fotos.length > 0 ? 'fotos' : 'texto';
  }

  agregarOpcion(): void {
    if (this.opciones.length < 5) this.opciones = [...this.opciones, ''];
  }

  quitarOpcion(i: number): void {
    if (this.opciones.length > 2) this.opciones = this.opciones.filter((_, k) => k !== i);
  }

  trackOpcion(i: number): number {
    return i;
  }

  readonly puedePublicar = computed(() => this.destinos().empresa || this.destinos().areas.length > 0);

  readonly filtros = computed(() => {
    const r = this.resumen();
    const lista: Array<{ value: Filtro; label: string; n: number | null; icono: string }> = [
      { value: 'todos', label: 'Todos', n: r?.todos ?? null, icono: 'pi-bars' },
      { value: 'noLeidos', label: 'Sin leer', n: r?.noLeidos ?? null, icono: 'pi-circle-fill' },
      { value: 'fijados', label: 'Fijados', n: r?.fijados ?? null, icono: 'pi-thumbtack' },
      { value: 'eventos', label: 'Eventos', n: r?.eventos ?? null, icono: 'pi-calendar' },
      { value: 'guardados', label: 'Guardados', n: r?.guardados ?? null, icono: 'pi-bookmark' },
    ];
    if (this.puedePublicar() || (r?.mios ?? 0) > 0) {
      lista.push({ value: 'mios', label: 'Mis publicaciones', n: r?.mios ?? null, icono: 'pi-user' });
    }
    if (this.puedePublicar() || (r?.archivados ?? 0) > 0) {
      lista.push({ value: 'archivados', label: 'Archivados', n: r?.archivados ?? null, icono: 'pi-inbox' });
    }
    return lista;
  });

  ngOnInit(): void {
    void this.cargar();
    void this.cargarResumen();
    void this.cargarLaterales();
    void this.api
      .get<DestinosDto>('/anuncios/destinos')
      .then((d) => {
        this.destinos.set(d);
        this.destinoId = d.empresa ? 0 : (d.areas[0]?.id ?? 0);
        const q = this.ruta.snapshot.queryParamMap;
        // atajos: /anuncios?nuevo=1 abre el editor; ?editar=5 abre ese anuncio para editar
        if (q.get('nuevo') && this.puedePublicar()) this.nuevo();
        const editar = Number(q.get('editar'));
        if (editar > 0) void this.editarPorId(editar);
      })
      .catch(() => undefined);
    this.destroyRef.onDestroy(() => {
      if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    });
  }

  // ---------- lista ----------

  private consulta(desde: number): string {
    const p = new URLSearchParams({ filtro: this.filtro(), limite: String(POR_PAGINA), desde: String(desde) });
    const area = this.areaFiltro();
    if (area !== null) p.set('area', String(area));
    const q = this.busqueda().trim();
    if (q) p.set('q', q);
    return `/anuncios?${p.toString()}`;
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const lista = await this.api.get<AnuncioDto[]>(this.consulta(0));
      this.lista.set(lista);
      this.hayMas.set(lista.length === POR_PAGINA);
      this.nuevos.set(new Set(lista.filter((a) => !a.loVi).map((a) => a.id)));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cargar el tablon', detail: msg(e) });
    } finally {
      this.cargando.set(false);
    }
  }

  async cargarMas(): Promise<void> {
    this.cargandoMas.set(true);
    try {
      const mas = await this.api.get<AnuncioDto[]>(this.consulta(this.lista().length));
      const ya = new Set(this.lista().map((a) => a.id));
      this.lista.update((l) => [...l, ...mas.filter((a) => !ya.has(a.id))]);
      this.nuevos.update((s) => new Set([...s, ...mas.filter((a) => !a.loVi).map((a) => a.id)]));
      this.hayMas.set(mas.length === POR_PAGINA);
    } finally {
      this.cargandoMas.set(false);
    }
  }

  private async cargarResumen(): Promise<void> {
    this.resumen.set(await this.api.get<ResumenDto>('/anuncios/resumen').catch(() => null));
  }

  private async cargarLaterales(): Promise<void> {
    const hoy = isoDe(new Date());
    const [proximos, mios, cumples] = await Promise.all([
      this.api.get<AnuncioDto[]>('/anuncios?filtro=proximos&limite=5').catch(() => []),
      this.api.get<AnuncioDto[]>('/anuncios?filtro=mios&limite=5').catch(() => []),
      this.api.get<CumpleDto[]>('/agenda/cumpleanos', { desde: hoy, hasta: isoDe(new Date(Date.now() + 30 * 86_400_000)) }).catch(() => []),
    ]);
    this.proximos.set(proximos);
    this.misAnuncios.set(mios);
    this.cumples.set(
      cumples
        .filter((c) => c.fecha)
        .sort((a, b) => a.fecha!.localeCompare(b.fecha!))
        .slice(0, 4)
        .map((c) => ({ clave: `${c.meta.empleadoId}-${c.fecha}`, nombre: c.meta.nombre, fotoUrl: c.meta.fotoUrl ?? null, fecha: c.fecha! })),
    );
  }

  /** "Hoy", "Mañana" o "14 de octubre". */
  diaCumple(iso: string): string {
    const hoy = isoDe(new Date());
    if (iso === hoy) return 'Hoy';
    if (iso === isoDe(new Date(Date.now() + 86_400_000))) return 'Mañana';
    const [, m, d] = iso.split('-').map(Number);
    return `${d} de ${MESES_LARGOS[m! - 1]}`;
  }

  iniciales(nombre: string): string {
    const partes = nombre.split(/[\s.@_-]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  colorDe(nombre: string): string {
    let h = 0;
    for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  /** Despues de publicar, editar, fijar o archivar: todo al dia. */
  recargar(): void {
    void this.cargar();
    void this.cargarResumen();
    void this.cargarLaterales();
  }

  elegirFiltro(f: Filtro): void {
    if (this.filtro() === f && this.areaFiltro() === null) return;
    this.filtro.set(f);
    // "Todos" limpia tambien el area: vuelve al muro completo
    if (f === 'todos') this.areaFiltro.set(null);
    void this.cargar();
  }

  /** Un area se suma al filtro elegido; tocarla de nuevo la quita. */
  elegirArea(id: number): void {
    this.areaFiltro.set(this.areaFiltro() === id ? null : id);
    void this.cargar();
  }

  buscar(texto: string): void {
    this.busqueda.set(texto);
    if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    this.esperaBusqueda = setTimeout(() => void this.cargar(), 300);
  }

  limpiarBusqueda(): void {
    this.busqueda.set('');
    void this.cargar();
  }

  /** Una tarjeta se vio de verdad: baja el contador de "Sin leer". */
  alVer(id: number): void {
    this.resumen.update((r) => (r ? { ...r, noLeidos: Math.max(0, r.noLeidos - 1) } : r));
    this.lista.update((l) => l.map((a) => (a.id === id ? { ...a, loVi: true } : a)));
  }

  // ---------- detalle (por URL) ----------

  abrir(id: number): void {
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { id }, queryParamsHandling: 'merge' });
  }

  cerrarDetalle(): void {
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { id: null }, queryParamsHandling: 'merge' });
  }

  // ---------- lateral ----------

  diaDe(iso: string): string {
    return String(new Date(iso).getDate());
  }

  mesDe(iso: string): string {
    return MESES_CORTOS[new Date(iso).getMonth()] ?? '';
  }

  conHora(iso: string): boolean {
    const d = new Date(iso);
    return d.getHours() !== 0 || d.getMinutes() !== 0;
  }

  porcentaje(l: { vieron: number; audiencia: number } | null | undefined): number {
    return l && l.audiencia > 0 ? Math.round((l.vieron / l.audiencia) * 100) : 0;
  }

  /** El amigo invisible tiene su propio permiso: anuncios.empresa lo tienen tambien los trabajadores (ADR-142). */
  puedeAmigoInvisible(): boolean {
    return this.auth.tiene('anuncios.amigo_invisible');
  }

  miNombre(): string {
    const u = this.auth.usuario();
    return u?.nombreCompleto || u?.email || '';
  }

  miFoto(): string | null {
    return this.auth.usuario()?.fotoUrl ?? null;
  }

  miColor(): string {
    let h = 0;
    for (const c of this.miNombre()) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  primerNombre(): string {
    return this.miNombre().split(/\s+/)[0] ?? '';
  }

  // ---------- editor ----------

  readonly opcionesDestino = computed(() => [
    ...(this.destinos().empresa ? [{ label: 'Toda la empresa', value: 0 }] : []),
    ...this.destinos().areas.map((a) => ({ label: a.nombre, value: a.id })),
  ]);

  /** El calendario del evento (el de Solicitudes): primer toque "desde", segundo "hasta". */
  cambiarFechasEvento(e: { desde: string | null; hasta: string | null }): void {
    this.eventoFecha = e.desde ?? '';
    this.eventoHasta = e.hasta ?? '';
  }

  /** Atajo del composer: publicar directamente como evento. */
  nuevoEvento(): void {
    this.nuevo();
    this.elegirTipo('evento');
  }

  /** "Video" del composer: el editor con la pista de donde va el enlace de YouTube. */
  nuevoVideo(): void {
    this.nuevo();
    this.elegirTipo('video');
  }

  /** "Foto" del composer: las fotos elegidas ya entran al editor. */
  publicarConFotos(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivos = Array.from(input.files ?? []);
    input.value = '';
    if (archivos.length === 0) return;
    this.nuevo();
    this.elegirTipo('fotos');
    void this.sumarFotos(archivos);
  }

  etiquetaDestino(): string {
    const id = this.destinoElegido ?? (this.destinos().empresa ? 0 : (this.destinos().areas[0]?.id ?? 0));
    return this.opcionesDestino().find((o) => o.value === id)?.label ?? 'Toda la empresa';
  }

  nuevo(): void {
    this.editando.set(null);
    this.titulo = '';
    this.cuerpo = '';
    this.destinoId = this.destinoElegido ?? (this.destinos().empresa ? 0 : (this.destinos().areas[0]?.id ?? 0));
    this.pistaVideo.set(false);
    this.fijado = false;
    this.fotos = [];
    this.fotosExistentes = [];
    this.fotosQuitar = new Set();
    this.encuadresExistentes = {};
    this.esEvento = false;
    this.eventoFecha = '';
    this.eventoHasta = '';
    this.eventoHora = '19:00';
    this.eventoLugar = '';
    this.lecturaObligatoria = false;
    this.esEncuesta = false;
    this.opciones = ['', ''];
    this.encuestaCierra = '';
    this.teniaEncuesta = false;
    this.tipo = null;
    this.fondo = 'azul';
    this.colorTexto = '#ffffff';
    this.modal.set(true);
  }

  /** Atajo del composer: una encuesta. */
  nuevaEncuesta(): void {
    this.nuevo();
    this.elegirTipo('encuesta');
  }

  editar(a: AnuncioDto): void {
    this.cerrarDetalle();
    this.editando.set(a);
    this.titulo = a.titulo;
    this.cuerpo = a.cuerpo;
    this.destinoId = a.area?.id ?? 0;
    this.fijado = a.fijado;
    this.fotos = [];
    this.fotosExistentes = [...a.fotos];
    this.fotosQuitar = new Set();
    this.encuadresExistentes = Object.fromEntries(a.fotos.map((id, i) => [id, a.encuadres?.[i] ?? CENTRADO]));
    this.esEvento = !!(a.eventoFecha || a.eventoLugar);
    if (a.eventoFecha) {
      const d = new Date(a.eventoFecha);
      const dos = (n: number) => String(n).padStart(2, '0');
      this.eventoFecha = diaIso(d);
      this.eventoHasta = a.eventoHasta ? diaIso(new Date(a.eventoHasta)) : '';
      this.eventoHora = d.getHours() || d.getMinutes() ? `${dos(d.getHours())}:${dos(d.getMinutes())}` : '';
    } else {
      this.eventoFecha = '';
      this.eventoHasta = '';
      this.eventoHora = '19:00';
    }
    this.eventoLugar = a.eventoLugar ?? '';
    this.lecturaObligatoria = a.lecturaObligatoria ?? false;
    this.teniaEncuesta = !!a.encuesta;
    this.esEncuesta = !!a.encuesta;
    this.opciones = a.encuesta ? a.encuesta.opciones.map((o) => o.texto) : ['', ''];
    this.encuestaCierra = a.encuesta?.cierra ? a.encuesta.cierra.slice(0, 10) : '';
    this.tipo = this.tipoDe(a);
    this.fondo = a.fondo ?? 'azul';
    this.colorTexto = a.colorTexto ?? '#ffffff';
    if (a.fondo?.startsWith('#')) this.fondoPersonal = a.fondo;
    this.modal.set(true);
  }

  private async editarPorId(id: number): Promise<void> {
    try {
      const a = await this.api.get<AnuncioDto>(`/anuncios/${id}`);
      if (a.mio) this.editar(a);
    } catch {
      /* ya no existe o no me toca: queda el tablon */
    }
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { editar: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** Cuantas fotos va a tener: las que quedan mas las nuevas. */
  totalFotos(): number {
    return this.fotosExistentes.filter((f) => !this.fotosQuitar.has(f)).length + this.fotos.length;
  }

  alternarQuitar(fotoId: number): void {
    const s = new Set(this.fotosQuitar);
    if (s.has(fotoId)) {
      if (this.totalFotos() >= MAX_FOTOS) {
        this.toast.add({ severity: 'warn', summary: 'Hasta 4 fotos por anuncio' });
        return;
      }
      s.delete(fotoId);
    } else {
      s.add(fotoId);
    }
    this.fotosQuitar = s;
  }

  /** Fotos que ya tiene el anuncio que se edita. */
  urlFoto(fotoId: number, vista = false): string {
    return urlFotoAnuncio(fotoId, this.editando()?.creado ?? '', vista);
  }

  tieneVideo(): boolean {
    return YOUTUBE.test(this.cuerpo);
  }

  /** Fotos elegidas, arrastradas o pegadas: se achican en el navegador (max 1600px). */
  async sumarFotos(archivos: File[]): Promise<void> {
    for (const archivo of archivos) {
      if (!archivo.type.startsWith('image/')) continue;
      if (this.totalFotos() >= MAX_FOTOS) {
        this.toast.add({ severity: 'warn', summary: 'Hasta 4 fotos por anuncio' });
        break;
      }
      try {
        const { vista, mini, ancho, alto } = await comprimir(archivo);
        this.fotos = [...this.fotos, { mime: 'image/jpeg', base64: vista.split(',')[1] ?? '', mini: mini.split(',')[1] ?? '', vista, encuadre: CENTRADO }];
        // Una foto que no es apaisada (un flyer vertical) se recorta mucho: se abre el encuadre.
        const proporcion = ancho / Math.max(1, alto);
        if (archivos.length === 1 && (proporcion < 1.5 || proporcion > 2.1)) this.abrirEncuadreNueva(this.fotos.length - 1);
      } catch {
        this.toast.add({ severity: 'error', summary: 'No se pudo leer la foto', detail: archivo.name });
      }
    }
  }

  elegirFotos(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivos = Array.from(input.files ?? []);
    input.value = '';
    void this.sumarFotos(archivos);
  }

  alArrastrar(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.arrastrando.set(true);
  }

  alSoltar(e: DragEvent): void {
    e.preventDefault();
    this.arrastrando.set(false);
    void this.sumarFotos(Array.from(e.dataTransfer?.files ?? []));
  }

  /** Pegar una captura o una imagen copiada (Ctrl+V) la suma como foto. */
  alPegar(e: ClipboardEvent): void {
    const archivos = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (archivos.length === 0) return;
    e.preventDefault();
    void this.sumarFotos(archivos);
  }

  abrirEncuadreNueva(i: number): void {
    const f = this.fotos[i];
    if (!f) return;
    this.valorEncuadre.set(f.encuadre);
    this.encuadrando.set({ src: f.vista, nueva: i, existente: null });
  }

  abrirEncuadreExistente(id: number): void {
    this.valorEncuadre.set(this.encuadresExistentes[id] ?? CENTRADO);
    this.encuadrando.set({ src: this.urlFoto(id), nueva: null, existente: id });
  }

  aplicarEncuadre(): void {
    const en = this.encuadrando();
    if (!en) return;
    const v = this.valorEncuadre();
    if (en.nueva !== null) this.fotos = this.fotos.map((f, i) => (i === en.nueva ? { ...f, encuadre: v } : f));
    if (en.existente !== null) this.encuadresExistentes = { ...this.encuadresExistentes, [en.existente]: v };
    this.encuadrando.set(null);
  }

  quitarFoto(indice: number): void {
    this.fotos = this.fotos.filter((_, i) => i !== indice);
  }

  async publicar(): Promise<void> {
    if (!this.tipo) {
      this.toast.add({ severity: 'warn', summary: 'Elige qué quieres publicar' });
      return;
    }
    const conFondo = this.tipo === 'fondo';
    // El texto con fondo no necesita título: se arma con el principio del mensaje.
    const titulo = this.titulo.trim() || (conFondo ? this.cuerpo.trim().replace(/\s+/g, ' ').slice(0, 60) : '');
    if (!titulo || !this.cuerpo.trim()) {
      this.toast.add({ severity: 'warn', summary: conFondo ? 'Escribe el mensaje' : 'Ponle título y contenido' });
      return;
    }
    if (conFondo && this.cuerpo.trim().length > this.maxTextoFondo) {
      this.toast.add({ severity: 'warn', summary: `El texto con fondo va hasta ${this.maxTextoFondo} letras` });
      return;
    }
    if (this.esEvento && !this.eventoFecha && !this.eventoLugar.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Al evento le falta la fecha o el lugar' });
      return;
    }
    const opciones = this.opciones.map((o) => o.trim()).filter(Boolean);
    if (this.esEncuesta && opciones.length < 2) {
      this.toast.add({ severity: 'warn', summary: 'La encuesta necesita al menos 2 opciones' });
      return;
    }
    this.guardando.set(true);
    // hora local del navegador -> ISO UTC, como en la agenda (sin hora = todo el dia)
    const conEvento = this.esEvento && this.eventoFecha;
    const a = this.editando();
    const cuerpo = {
      titulo,
      cuerpo: this.cuerpo.trim(),
      areaId: this.destinoId === 0 ? null : this.destinoId,
      fijado: this.fijado,
      // "Texto con fondo" (ADR-078); al editar, null lo quita
      fondo: conFondo ? this.fondo : null,
      colorTexto: conFondo ? this.colorTexto : null,
      lecturaObligatoria: this.lecturaObligatoria,
      // La encuesta va si la hay; al editar, null la quita (si nadie voto)
      ...(this.esEncuesta
        ? { encuesta: { opciones, cierra: this.encuestaCierra ? new Date(`${this.encuestaCierra}T23:59:00`).toISOString() : null } }
        : a && this.teniaEncuesta
          ? { encuesta: null }
          : {}),
      eventoFecha: conEvento
        ? new Date(`${this.eventoFecha}T${this.eventoHora || '00:00'}:00`).toISOString()
        : null,
      // Entre dos fechas: el ultimo dia, a la misma hora (la API lo guarda como null si es el mismo dia)
      eventoHasta:
        conEvento && this.eventoHasta ? new Date(`${this.eventoHasta}T${this.eventoHora || '00:00'}:00`).toISOString() : null,
      eventoLugar: this.esEvento ? this.eventoLugar.trim() || null : null,
      ...(this.fotos.length ? { fotos: this.fotos.map((f) => ({ mime: f.mime, base64: f.base64, miniatura: f.mini || undefined, encuadre: f.encuadre })) } : {}),
      ...(a && this.fotosQuitar.size ? { fotosQuitar: [...this.fotosQuitar] } : {}),
      ...(a
        ? {
            encuadres: this.fotosExistentes
              .filter((id) => !this.fotosQuitar.has(id))
              .map((id) => ({ id, ...(this.encuadresExistentes[id] ?? CENTRADO) })),
          }
        : {}),
    };
    try {
      let id: number;
      if (a) {
        await this.api.patch(`/anuncios/${a.id}`, cuerpo);
        id = a.id;
      } else {
        id = (await this.api.post<{ id: number }>('/anuncios', cuerpo)).id;
      }
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: a ? 'Anuncio actualizado' : 'Anuncio publicado' });
      if (!a && this.filtro() !== 'todos') this.filtro.set('todos');
      this.recargar();
      this.abrir(id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

function isoDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Achica la imagen a 1600px max y la devuelve como dataURL JPEG, con su tamanio.
 * Arma tambien la version chica (1080 px de ancho) que muestran el muro y las
 * tarjetas: pesa menos de la mitad y a ese tamanio no se nota.
 */
function comprimir(archivo: File): Promise<{ vista: string; mini: string; ancho: number; alto: number }> {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = () => {
      URL.revokeObjectURL(url);
      const MAX = 1600;
      const escala = Math.min(1, MAX / Math.max(imagen.width, imagen.height));
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.round(imagen.width * escala);
      lienzo.height = Math.round(imagen.height * escala);
      const ctx = lienzo.getContext('2d');
      if (!ctx) {
        rechazar(new Error('sin canvas'));
        return;
      }
      ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      const vista = lienzo.toDataURL('image/jpeg', 0.82);
      const escalaMini = Math.min(1, 1080 / lienzo.width);
      let mini = vista;
      if (escalaMini < 1) {
        const chico = document.createElement('canvas');
        chico.width = Math.round(lienzo.width * escalaMini);
        chico.height = Math.round(lienzo.height * escalaMini);
        const c2 = chico.getContext('2d');
        if (c2) {
          c2.imageSmoothingQuality = 'high';
          c2.drawImage(lienzo, 0, 0, chico.width, chico.height);
          mini = chico.toDataURL('image/jpeg', 0.8);
        }
      }
      resolver({ vista, mini, ancho: lienzo.width, alto: lienzo.height });
    };
    imagen.onerror = () => {
      URL.revokeObjectURL(url);
      rechazar(new Error('imagen invalida'));
    };
    imagen.src = url;
  });
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}

/** Fecha local YYYY-MM-DD (de calendario, sin desplazar por zona horaria). */
function diaIso(d: Date): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}
