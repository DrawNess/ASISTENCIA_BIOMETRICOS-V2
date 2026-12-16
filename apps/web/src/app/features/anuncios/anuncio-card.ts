import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService, type MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MenuModule } from 'primeng/menu';
import { ApiService } from '../../core/api.service';
import { pleno, suave } from '../../core/colores';
import { estiloEncuadre, partesTexto, urlFotoAnuncio, diasEvento, finDeEvento, mismoDia } from './formato-anuncio';
import { ReaccionesAnuncio, type Reaccion } from './reacciones';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';
import { Encuesta, type EncuestaDto } from './encuesta';
import { TextoFondo } from './texto-fondo';

export interface AnuncioDto {
  id: number;
  titulo: string;
  cuerpo: string;
  fijado: boolean;
  /** Solo lo ve esta persona (amigo invisible): sin comentarios. */
  soloParaMi?: boolean;
  archivado?: boolean;
  creado: string;
  actualizado?: string;
  eventoFecha: string | null;
  eventoLugar: string | null;
  /** El evento termina ese día (null = el mismo día). */
  eventoHasta?: string | null;
  /** fotoUrl: la foto corporativa del autor, si la subio. */
  autor: { id: number; nombreCompleto: string | null; email: string; fotoUrl?: string | null };
  area: { id: number; nombre: string; color: string | null } | null;
  fotos: number[];
  /** Encuadre de cada foto en las tarjetas (alineado con fotos). */
  encuadres?: Array<{ x: number; y: number; zoom: number }>;
  vistosTotal: number;
  meGusta: number;
  comentarios: number;
  yoMeGusta: boolean;
  /** Reacciones con emoji (ADR-031): conteo por emoji y la mia. */
  reacciones?: Array<{ emoji: string; total: number }>;
  miReaccion?: string | null;
  loVi: boolean;
  /** Lo puedo gestionar: lo publique yo o gestiono el tablon. */
  mio: boolean;
  /** Ya lo sume a mi agenda (anuncio de evento). */
  enMiAgenda?: boolean;
  /** Visto por X de Y (solo si lo gestiono). */
  lectura?: { vieron: number; audiencia: number } | null;
  /** Solo en el detalle: quien reacciono con cada emoji. */
  quienReacciono?: Array<{ emoji: string; nombres: string[] }>;
  /** El primer comentario (el muro lo muestra sin pedir la lista). */
  primerComentario?: ComentarioDto | null;
  /** Lectura obligatoria (ADR-075): si ya confirme y leido por X de Y. */
  lecturaObligatoria?: boolean;
  lecturaConfirmada?: { yoLei: boolean; leidos: number; total: number } | null;
  /** Encuesta (ADR-075). */
  encuesta?: EncuestaDto | null;
  /** Lo guarde para despues. */
  guardado?: boolean;
  /** Cuantos sumaron el evento a su agenda. */
  van?: number;
  /** "Texto con fondo" (ADR-078): un fondo de la marca o #rrggbb, y el color del texto. */
  fondo?: string | null;
  colorTexto?: string | null;
}

export type { EncuestaDto } from './encuesta';

/** Los emojis del selector, en el mismo orden que la API. */
export const EMOJIS = ['👍', '❤️', '🎉', '👏', '😂', '😄', '🙌', '☕'];

export interface ComentarioDto {
  id: number;
  cuerpo: string;
  creado: string;
  usuario: { id: number; nombreCompleto: string | null; email: string; fotoUrl?: string | null };
}

export interface LectorDto {
  id: number;
  nombre: string;
  cargo: string | null;
  area: string | null;
  fotoUrl: string | null;
  visto: string | null;
}

export interface LectoresDto {
  audiencia: number;
  vieron: LectorDto[];
  faltan: LectorDto[];
  otros: LectorDto[];
  ultimoRecordatorio: string | null;
  puedoRecordar: boolean;
}

const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;
const URLS = /https?:\/\/[^\s<]+[^\s<.,;:!?)\]"'»]/g;
const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

/**
 * Tarjeta de anuncio. Compacta (cuadrada, estilo Instagram) en el carrusel del
 * Inicio y en la grilla de /anuncios; completa en el detalle: galeria sin
 * recortes, evento con "Agregar a mi agenda", reacciones con quien reacciono,
 * comentarios y, para quien lo publico, quien lo vio y quien falta.
 * El "visto" se marca cuando la tarjeta estuvo de verdad en pantalla.
 */
@Component({
  selector: 'app-anuncio-card',
  imports: [Avatar, DatePipe, NgTemplateOutlet, FormsModule, ButtonModule, DialogModule, InputTextModule, MenuModule, Encuesta, TextoFondo],
  templateUrl: './anuncio-card.html',
  // El host ocupa el alto que le da el contenedor (cuadrado en el carrusel y la grilla)
  host: { class: 'block h-full min-h-0' },
})
export class AnuncioCard {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly sanitizador = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly anuncio = input.required<AnuncioDto>();
  /** Marcar con el badge Nuevo (lo decide el contenedor). */
  readonly nuevo = input(false);
  /** Version compacta (Inicio y grilla): abre el detalle al tocarla. */
  readonly compacto = input(false);
  /**
   * Publicacion del muro de /anuncios (maqueta-anuncios): todo a la vista
   * (texto, foto, evento, reacciones y comentarios), sin abrir el detalle.
   */
  readonly feed = input(false);
  readonly editar = output<AnuncioDto>();
  readonly cambio = output<void>();
  /** En compacto: el contenedor abre el detalle. */
  readonly abrir = output<AnuncioDto>();
  /** Se marco como visto (para que el contenedor descuente "no leidos"). */
  readonly visto = output<number>();
  /** En un dialogo ancho: con foto o video, la media a la izquierda (estilo Instagram). */
  readonly amplio = input(false);
  /** Muestra la X de cerrar en la cabecera (el dialogo la escucha). */
  readonly cerrable = input(false);
  readonly cerrar = output<void>();
  /** Se borro para todos: el contenedor lo saca de la lista (y el dialogo se cierra). */
  readonly borrado = output<number>();

  /** Pantalla de escritorio (lg): ahi entra el modo de dos columnas. */
  readonly esAncho = signal(typeof matchMedia === 'function' && matchMedia('(min-width: 1024px)').matches);
  /** Proporcion (ancho/alto) de la primera foto: el detalle se acomoda a ella. */
  readonly proporcion = signal<number | null>(null);
  /** Tamano de la ventana, para que el detalle quepa. */
  readonly ventana = signal(
    typeof window === 'undefined' ? { ancho: 1440, alto: 900 } : { ancho: window.innerWidth, alto: window.innerHeight },
  );
  /** La forma de la media del detalle: la foto entre 4:5 y 1.91:1; el video, 16:9. */
  private readonly formaMedia = computed(() => {
    const r = this.anuncio().fotos.length > 0 ? (this.proporcion() ?? 4 / 3) : 16 / 9;
    return Math.min(Math.max(r, 0.8), 1.91);
  });
  /**
   * El marco de la media en dos columnas (estilo Instagram, 2026-10-19), pero sin tomar toda la
   * ventana (2026-10-24: "un gran anuncio, no da"): la media mide hasta 620 px de alto (o el 72 %
   * de la ventana) y de ancho lo que le pida su forma; si no entra junto al panel de 26rem, se
   * achica conservando la forma, asi la foto no queda flotando en negro. El panel necesita al
   * menos 460 px de alto para la conversacion; solo entonces la foto lleva franjas.
   */
  private readonly medidas = computed(() => {
    const { ancho, alto } = this.ventana();
    const panel = 26 * remPx();
    const altoMax = Math.min(Math.round(alto * 0.72), 620);
    const anchoMax = Math.round(ancho * 0.92) - panel - 16;
    const r = this.formaMedia();
    const w = Math.min(Math.round(altoMax * r), anchoMax);
    return { ancho: w, alto: Math.round(w / r) };
  });
  /** Dos columnas: ancho de escritorio, con media, y lugar para una foto de al menos 480 px. */
  readonly dosColumnas = computed(
    () =>
      this.amplio() &&
      this.esAncho() &&
      (this.anuncio().fotos.length > 0 || YOUTUBE.test(this.anuncio().cuerpo)) &&
      this.medidas().ancho >= 480,
  );
  readonly marco = computed(() => {
    if (!this.dosColumnas()) return null;
    const m = this.medidas();
    return { ancho: m.ancho, alto: Math.max(m.alto, 460) };
  });
  /** En una columna (celular): la foto con su forma, entre 4:5 y 1.91:1. */
  readonly proporcionColumna = computed(() => Math.min(Math.max(this.proporcion() ?? 4 / 3, 0.8), 1.91));

  // interaccion local (optimista, sin recargar todo el feed)
  readonly selectorAbierto = signal(false);
  readonly emojis = EMOJIS;
  /** Reacciones (ADR-031): la misma logica que la tarjeta del tablon del Inicio. */
  private readonly reaccion = new ReaccionesAnuncio(this.anuncio, this.api, this.toast);
  readonly listaComentarios = signal<ComentarioDto[]>([]);
  readonly cargandoComentarios = signal(false);
  readonly totalComentarios = signal<number | null>(null);
  readonly enviandoComentario = signal(false);
  nuevoComentario = '';

  /** Galeria del detalle: foto actual y visor a pantalla completa. */
  readonly fotoIndice = signal(0);
  readonly visorAbierto = signal(false);

  readonly vistoLocal = signal(false);
  readonly enAgendaLocal = signal<boolean | null>(null);
  readonly agregandoAgenda = signal(false);
  readonly confirmandoArchivo = signal(false);
  readonly confirmandoBorrado = signal(false);

  /** Quien lo vio (solo para quien lo gestiona). */
  readonly lectoresAbierto = signal(false);
  readonly lectores = signal<LectoresDto | null>(null);
  readonly pestanaLectores = signal<'vieron' | 'faltan' | 'otros'>('vieron');
  readonly buscarLector = signal('');
  readonly recordando = signal(false);

  /** YouTube no tiene la miniatura grande de todos los videos: si falla, la clasica. */
  readonly miniaturaBaja = signal(false);

  // ---------- muro ----------
  /** Texto largo desplegado ("Ver mas"). */
  readonly textoAbierto = signal(false);
  /** Todos los comentarios a la vista (plegado se ve el primero). */
  readonly comentariosAbiertos = signal(false);
  /** El video se reproduce ahi mismo al tocar la miniatura. */
  readonly reproduciendo = signal(false);
  private comentariosPedidos = false;

  private video?: SafeResourceUrl | null;
  private videoDeId?: number;

  // ---------- encuesta, lectura obligatoria y guardados (ADR-075) ----------
  /** La encuesta tal como quedó después de votar (la pieza <app-encuesta> avisa). */
  readonly encuestaLocal = signal<EncuestaDto | null>(null);
  readonly lecturaLocal = signal<{ yoLei: boolean; leidos: number; total: number } | null>(null);
  readonly confirmandoLectura = signal(false);
  readonly guardadoLocal = signal<boolean | null>(null);

  encuesta(): EncuestaDto | null {
    return this.encuestaLocal() ?? this.anuncio().encuesta ?? null;
  }

  lecturaConfirmada(): { yoLei: boolean; leidos: number; total: number } | null {
    return this.lecturaLocal() ?? this.anuncio().lecturaConfirmada ?? null;
  }

  guardado(): boolean {
    return this.guardadoLocal() ?? this.anuncio().guardado ?? false;
  }

  async confirmarLectura(): Promise<void> {
    if (this.confirmandoLectura()) return;
    this.confirmandoLectura.set(true);
    try {
      this.lecturaLocal.set(await this.api.post<{ yoLei: boolean; leidos: number; total: number }>(`/anuncios/${this.anuncio().id}/lectura`, {}));
      this.toast.add({ severity: 'success', summary: 'Confirmaste la lectura' });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo confirmar', detail: msg(e) });
    } finally {
      this.confirmandoLectura.set(false);
    }
  }

  async guardar(): Promise<void> {
    const antes = this.guardado();
    this.guardadoLocal.set(!antes);
    try {
      const r = await this.api.post<{ guardado: boolean }>(`/anuncios/${this.anuncio().id}/guardar`, {});
      this.guardadoLocal.set(r.guardado);
      this.toast.add({ severity: 'success', summary: r.guardado ? 'Guardado' : 'Ya no está en Guardados', detail: r.guardado ? 'Lo encuentras en el filtro Guardados.' : undefined });
    } catch (e) {
      this.guardadoLocal.set(antes);
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    }
  }

  porcentajeLecturaObligatoria(): number {
    const l = this.lecturaConfirmada();
    return l && l.total > 0 ? Math.round((l.leidos / l.total) * 100) : 0;
  }

  constructor() {
    // El detalle trae los comentarios de una.
    effect(() => {
      const id = this.anuncio().id;
      // En el muro se traen recien cuando la publicacion se acerca a la pantalla
      if (this.compacto() || this.feed()) return;
      untracked(() => void this.cargarComentarios(id));
    });
    afterNextRender(() => {
      this.observarVisto();
      if (this.feed()) this.observarComentarios();
      if (this.amplio()) {
        const medir = () => this.ventana.set({ ancho: window.innerWidth, alto: window.innerHeight });
        window.addEventListener('resize', medir);
        this.destroyRef.onDestroy(() => window.removeEventListener('resize', medir));
      }
      if (typeof matchMedia !== 'function') return;
      const consulta = matchMedia('(min-width: 1024px)');
      const cambio = (e: MediaQueryListEvent) => this.esAncho.set(e.matches);
      consulta.addEventListener('change', cambio);
      this.destroyRef.onDestroy(() => consulta.removeEventListener('change', cambio));
    });
  }

  // ---------- visto: cuando la tarjeta estuvo un segundo en pantalla ----------

  private observarVisto(): void {
    if (this.anuncio().loVi || typeof IntersectionObserver === 'undefined') return;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const observador = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        const alcanza = e.intersectionRatio >= 0.6 || e.intersectionRect.height >= window.innerHeight * 0.5;
        if (e.isIntersecting && alcanza) {
          espera ??= setTimeout(() => {
            observador.disconnect();
            this.marcarVisto();
          }, 1000);
        } else if (espera) {
          clearTimeout(espera);
          espera = undefined;
        }
      },
      { threshold: [0, 0.3, 0.6, 1] },
    );
    observador.observe(this.host.nativeElement);
    this.destroyRef.onDestroy(() => {
      observador.disconnect();
      if (espera) clearTimeout(espera);
    });
  }

  /**
   * Muro: el primer comentario ya viene con el anuncio; la lista entera se pide
   * recien con "Ver N comentarios mas". Si la API no lo trae, se pide cuando la
   * publicacion esta por verse.
   */
  private observarComentarios(): void {
    const primero = this.anuncio().primerComentario;
    if (primero) {
      this.listaComentarios.set([primero]);
      return;
    }
    if (this.anuncio().comentarios === 0 || typeof IntersectionObserver === 'undefined') {
      if (this.anuncio().comentarios > 0) this.pedirComentarios();
      return;
    }
    const observador = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        observador.disconnect();
        this.pedirComentarios();
      },
      { rootMargin: '400px 0px' },
    );
    observador.observe(this.host.nativeElement);
    this.destroyRef.onDestroy(() => observador.disconnect());
  }

  private pedirComentarios(): void {
    if (this.comentariosPedidos) return;
    this.comentariosPedidos = true;
    void this.cargarComentarios(this.anuncio().id);
  }

  /** Plegado, el primer comentario; desplegado, todos en orden. */
  comentariosVisibles(): ComentarioDto[] {
    const lista = this.listaComentarios();
    return this.comentariosAbiertos() ? lista : lista.slice(0, 1);
  }

  comentariosRestantes(): number {
    return Math.max(0, this.cantidadComentarios() - this.comentariosVisibles().length);
  }

  verComentarios(): void {
    this.pedirComentarios();
    this.comentariosAbiertos.set(true);
  }

  /** "Comentar": lleva a la caja de escribir de esta publicacion. */
  enfocarComentario(): void {
    this.host.nativeElement.querySelector<HTMLInputElement>('.an-escribir input, input.an-escribir-detalle')?.focus();
  }

  /** Texto que se corta con "Ver mas" (mas de 6 renglones o ~420 letras). */
  textoLargo(texto: string): boolean {
    return texto.length > 420 || texto.split('\n').length > 6;
  }

  /** Los emojis mas usados (hasta 3) y el total de reacciones. */
  resumenReacciones(): { emojis: string; total: number } {
    const lista = [...this.reacciones()].sort((a, b) => b.total - a.total);
    return { emojis: lista.slice(0, 3).map((r) => r.emoji).join(' '), total: lista.reduce((n, r) => n + r.total, 0) };
  }

  /** "Me gusta": reacciona con 👍; si ya reaccione (con lo que sea), lo quita. */
  meGusta(): void {
    void this.reaccionar(this.miReaccion() ?? '👍');
  }

  // ---------- el muro como "Hilos" (fase 2 del plan de Anuncios) ----------
  readonly fotoFeed = signal(0);
  /** El corazon grande del doble clic en la foto (0,9 s). */
  readonly corazon = signal(false);
  private clicFotoTimer: ReturnType<typeof setTimeout> | null = null;

  /** "Comedor · hace 2 min" o "Toda la empresa · ayer", como la cabecera de la app. */
  subtitulo(): string {
    const a = this.anuncio();
    const donde = a.soloParaMi ? 'Solo para ti' : (a.eventoLugar ?? a.area?.nombre ?? 'Toda la empresa');
    return `${donde} · ${this.haceCuanto(a.creado)}`;
  }

  /** "Hoy", "Mañana" o "Viernes 23". */
  cuandoDia(iso: string): string {
    const d = new Date(iso);
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const dia = new Date(d);
    dia.setHours(0, 0, 0, 0);
    const dif = Math.round((dia.getTime() - hoy.getTime()) / 86_400_000);
    if (dif === 0) return 'Hoy';
    if (dif === 1) return 'Mañana';
    const n = DIAS[d.getDay()]!;
    return `${n[0]!.toUpperCase()}${n.slice(1)} ${d.getDate()}`;
  }

  /** "Viernes 23"; entre dos fechas, "Viernes 23 – Domingo 25". */
  cuandoEvento(): string {
    const a = this.anuncio();
    if (!a.eventoFecha) return '';
    const h = a.eventoHasta;
    return h && !mismoDia(a.eventoFecha, h) ? `${this.cuandoDia(a.eventoFecha)} – ${this.cuandoDia(h)}` : this.cuandoDia(a.eventoFecha);
  }

  /** "23 oct"; entre dos fechas, "23 – 25 oct" o "30 oct – 2 nov". */
  diasEvento(): string {
    const a = this.anuncio();
    return a.eventoFecha ? diasEvento(a.eventoFecha, a.eventoHasta) : '';
  }

  /** "Viernes 23 de octubre"; entre dos fechas, "Del viernes 23 al domingo 25 de octubre". */
  fechaLargaEvento(): string {
    const a = this.anuncio();
    if (!a.eventoFecha) return '';
    const h = a.eventoHasta;
    if (!h || mismoDia(a.eventoFecha, h)) return this.fechaLarga(a.eventoFecha);
    const d = new Date(a.eventoFecha);
    const f = new Date(h);
    const diaDe = (x: Date) => `${DIAS[x.getDay()]} ${x.getDate()}`;
    if (d.getMonth() === f.getMonth() && d.getFullYear() === f.getFullYear()) return `Del ${diaDe(d)} al ${diaDe(f)} de ${MESES[f.getMonth()]}`;
    return `Del ${diaDe(d)} de ${MESES[d.getMonth()]} al ${diaDe(f)} de ${MESES[f.getMonth()]}`;
  }

  /** "faltan 4 días", "en curso" (ya empezó y no terminó) o nada si ya pasó. */
  estadoEvento(): string | null {
    const a = this.anuncio();
    if (!a.eventoFecha) return null;
    const inicio = new Date(a.eventoFecha);
    if (Date.now() < inicio.getTime()) return this.faltan(inicio);
    return Date.now() <= finDeEvento(a.eventoFecha, a.eventoHasta).getTime() ? 'en curso' : null;
  }

  /** "Comedor · faltan 4 días · 3 van". */
  detalleEvento(): string {
    const a = this.anuncio();
    const partes: string[] = [];
    if (a.eventoLugar) partes.push(a.eventoLugar);
    const falta = this.estadoEvento();
    if (falta) partes.push(falta);
    const van = a.van ?? 0;
    if (van > 0) partes.push(`${van} ${van === 1 ? 'va' : 'van'}`);
    return partes.join(' · ');
  }

  private faltan(d: Date): string | null {
    const min = Math.round((d.getTime() - Date.now()) / 60_000);
    if (min < 0) return null;
    if (min < 60) return `faltan ${min} min`;
    if (min < 48 * 60) return `faltan ${Math.round(min / 60)} h`;
    return `faltan ${Math.round(min / 1440)} días`;
  }

  /** La respuesta que cuelga del hilo: la ultima cargada o la primera que trajo el anuncio. */
  ultimaRespuesta(): ComentarioDto | null {
    const lista = this.listaComentarios();
    return lista.length ? lista[lista.length - 1]! : (this.anuncio().primerComentario ?? null);
  }

  /** El corazon: ❤️, o quitar lo que haya. */
  gustar(): void {
    void this.reaccionar(this.miReaccion() ?? '❤️');
  }

  /** Un clic en la foto abre el detalle, salvo que venga un segundo clic (doble = me gusta). */
  clicFoto(): void {
    if (this.clicFotoTimer) clearTimeout(this.clicFotoTimer);
    this.clicFotoTimer = setTimeout(() => {
      this.clicFotoTimer = null;
      this.abrir.emit(this.anuncio());
    }, 260);
  }

  dobleClic(): void {
    if (this.clicFotoTimer) {
      clearTimeout(this.clicFotoTimer);
      this.clicFotoTimer = null;
    }
    this.corazon.set(true);
    setTimeout(() => this.corazon.set(false), 900);
    if (!this.miReaccion()) void this.reaccionar('❤️');
  }

  moverFotoFeed(paso: number): void {
    const n = this.anuncio().fotos.length;
    if (n < 2) return;
    this.fotoFeed.set((this.fotoFeed() + paso + n) % n);
  }

  /** Abre las respuestas (las trae si hacen falta) y deja el cursor para escribir. */
  abrirComentarios(): void {
    this.verComentarios();
    setTimeout(() => this.enfocarComentario(), 50);
  }

  async copiarEnlace(): Promise<void> {
    const url = `${window.location.origin}/anuncios?id=${this.anuncio().id}`;
    try {
      await navigator.clipboard.writeText(url);
      this.toast.add({ severity: 'success', summary: 'Enlace copiado', detail: 'Pegalo donde quieras: abre este anuncio.' });
    } catch {
      this.toast.add({ severity: 'info', summary: 'Copialo a mano', detail: url, life: 10000 });
    }
  }

  /** Menu "..." del muro: lo de siempre para quien lo publico; abrir y copiar el enlace para todos. */
  readonly accionesFeed = computed<MenuItem[]>(() => {
    const comunes: MenuItem[] = [
      { label: 'Abrir en grande', icon: 'pi pi-window-maximize', command: () => this.abrir.emit(this.anuncio()) },
      { label: 'Copiar enlace', icon: 'pi pi-link', command: () => void this.copiarEnlace() },
    ];
    return this.anuncio().mio ? [...this.acciones(), { separator: true }, ...comunes] : comunes;
  });

  /** Menu "..." del detalle: lo de siempre para quien lo publico; copiar el enlace para todos. */
  readonly accionesDetalle = computed<MenuItem[]>(() => {
    const copiar: MenuItem = { label: 'Copiar enlace', icon: 'pi pi-link', command: () => void this.copiarEnlace() };
    return this.anuncio().mio ? [...this.acciones(), { separator: true }, copiar] : [copiar];
  });

  /** "19 de octubre" (con el año si no es este), como la fecha al pie del detalle de Instagram. */
  fechaPublicacion(): string {
    const d = new Date(this.anuncio().creado);
    const base = `${d.getDate()} de ${MESES[d.getMonth()]}`;
    return d.getFullYear() === new Date().getFullYear() ? base : `${base} de ${d.getFullYear()}`;
  }

  /** Quien reacciono, emoji por emoji, para el titulo del total. */
  quienesTodos(): string {
    return this.reacciones()
      .map((r) => `${r.emoji} ${this.quienes(r.emoji)}`)
      .join('\n');
  }

  private marcarVisto(): void {
    if (this.anuncio().loVi || this.vistoLocal()) return;
    this.vistoLocal.set(true);
    void this.api.post('/anuncios/vistos', { ids: [this.anuncio().id] }).catch(() => undefined);
    this.visto.emit(this.anuncio().id);
  }

  vistos(): number {
    return this.anuncio().vistosTotal + (this.vistoLocal() && !this.anuncio().loVi ? 1 : 0);
  }

  // ---------- media ----------

  urlFoto(fotoId: number): string {
    return urlFotoAnuncio(fotoId, this.anuncio().creado);
  }

  /** La version liviana (1080 px): muro, tarjetas y miniaturas. El detalle y el visor usan la original. */
  urlVista(fotoId: number): string {
    return urlFotoAnuncio(fotoId, this.anuncio().creado, true);
  }

  videoDe(): SafeResourceUrl | null {
    if (this.videoDeId !== this.anuncio().id) {
      const id = YOUTUBE.exec(this.anuncio().cuerpo)?.[1];
      this.video = id
        ? this.sanitizador.bypassSecurityTrustResourceUrl(`https://www.youtube.com/embed/${id}`)
        : null;
      this.videoDeId = this.anuncio().id;
    }
    return this.video ?? null;
  }

  miniaturaVideo(): string | null {
    const id = YOUTUBE.exec(this.anuncio().cuerpo)?.[1];
    if (!id) return null;
    return `https://img.youtube.com/vi/${id}/${this.miniaturaBaja() ? 'hqdefault' : 'maxresdefault'}.jpg`;
  }

  /** El cuerpo sin la URL del video cuando ya se muestra el video: la URL cruda no dice nada. */
  cuerpoVisible(): string {
    const cuerpo = this.anuncio().cuerpo;
    if (!YOUTUBE.test(cuerpo)) return cuerpo;
    return cuerpo
      .split('\n')
      .filter((l) => !YOUTUBE.test(l))
      .join('\n')
      .trim();
  }

  /** Texto en pedazos para que los enlaces se puedan tocar (sin innerHTML). */
  segmentos(texto: string): Array<{ t: string; url?: string }> {
    const partes: Array<{ t: string; url?: string }> = [];
    let ultimo = 0;
    for (const m of texto.matchAll(URLS)) {
      const i = m.index ?? 0;
      if (i > ultimo) partes.push({ t: texto.slice(ultimo, i) });
      partes.push({ t: m[0], url: m[0] });
      ultimo = i + m[0].length;
    }
    if (ultimo < texto.length) partes.push({ t: texto.slice(ultimo) });
    return partes;
  }

  /** Mide la primera foto al cargar: con su forma se arma el marco del detalle. */
  medirFoto(e: Event): void {
    if (this.proporcion() !== null || this.fotoIndice() !== 0) return;
    const img = e.target as HTMLImageElement;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) this.proporcion.set(img.naturalWidth / img.naturalHeight);
  }

  /** La foto que muestra la galeria (o la primera si el indice quedo fuera). */
  fotoActual(): number {
    const fotos = this.anuncio().fotos;
    return fotos[this.fotoIndice()] ?? fotos[0] ?? 0;
  }

  moverFoto(paso: number): void {
    const n = this.anuncio().fotos.length;
    if (n < 2) return;
    this.fotoIndice.set((this.fotoIndice() + paso + n) % n);
  }

  @HostListener('document:keydown', ['$event'])
  teclas(e: KeyboardEvent): void {
    if (!this.visorAbierto()) return;
    if (e.key === 'ArrowRight') this.moverFoto(1);
    if (e.key === 'ArrowLeft') this.moverFoto(-1);
  }

  /** En compacto avisa al contenedor para que abra el detalle. */
  irAlTablon(): void {
    this.abrir.emit(this.anuncio());
  }

  // ---------- fechas ----------

  /** "hace 5 min", "hace 3 h", "ayer", "hace 4 días" o la fecha. */
  haceCuanto(iso: string | null | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    const seg = (Date.now() - d.getTime()) / 1000;
    if (seg < 60) return 'recién';
    const min = Math.floor(seg / 60);
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `hace ${h} h`;
    const dias = Math.floor(h / 24);
    if (dias === 1) return 'ayer';
    if (dias < 7) return `hace ${dias} días`;
    const anio = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
    return `${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}${anio}`;
  }

  /** "Viernes 14 de octubre". */
  fechaLarga(iso: string): string {
    const d = new Date(iso);
    const dia = DIAS[d.getDay()]!;
    return `${dia[0]!.toUpperCase()}${dia.slice(1)} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  }

  mesCorto(iso: string): string {
    return MESES[new Date(iso).getMonth()]!.slice(0, 3);
  }

  diaDe(iso: string): number {
    return new Date(iso).getDate();
  }

  /** El evento tiene hora (no es "todo el dia" a medianoche). */
  conHora(iso: string): boolean {
    const d = new Date(iso);
    return d.getHours() !== 0 || d.getMinutes() !== 0;
  }

  /** El evento es hoy o mas adelante. */
  eventoPorVenir(iso: string): boolean {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return new Date(iso) >= hoy;
  }

  // ---------- personas ----------

  nombreDe(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto || u.email;
  }

  iniciales(u: { nombreCompleto: string | null; email: string } | string): string {
    const nombre = typeof u === 'string' ? u : this.nombreDe(u);
    return (
      nombre
        .split(/[\s@.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  }

  colorDe(u: { nombreCompleto: string | null; email: string } | string): string {
    const nombre = typeof u === 'string' ? u : this.nombreDe(u);
    let h = 0;
    for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  yo(): { nombreCompleto: string | null; email: string; fotoUrl: string | null } {
    const u = this.auth.usuario();
    return { nombreCompleto: u?.nombreCompleto ?? null, email: u?.email ?? '', fotoUrl: u?.fotoUrl ?? null };
  }

  miComentario(c: ComentarioDto): boolean {
    return c.usuario.id === this.auth.usuario()?.id;
  }

  // ---------- reacciones ----------

  reacciones(): Reaccion[] {
    return this.reaccion.lista();
  }

  miReaccion(): string | null {
    return this.reaccion.mia();
  }

  /** Quien reacciono con ese emoji (en el detalle), con "Tú" si fui yo. */
  quienes(emoji: string): string {
    const lista = this.anuncio().quienReacciono;
    const base = (lista?.find((r) => r.emoji === emoji)?.nombres ?? []).filter(
      (n) => n !== this.nombreDe(this.yo()),
    );
    const nombres = this.miReaccion() === emoji ? ['Tú', ...base] : base;
    if (!lista) return this.miReaccion() === emoji ? 'Quitar mi reaccion' : `Reaccionar con ${emoji}`;
    return nombres.length ? nombres.join(', ') : `Reaccionar con ${emoji}`;
  }

  /** Reaccionar: optimista; el mismo emoji quita, otro cambia (la logica, en reacciones.ts). */
  async reaccionar(emoji: string): Promise<void> {
    this.selectorAbierto.set(false);
    await this.reaccion.reaccionar(emoji);
  }

  // ---------- comentarios ----------

  cantidadComentarios(): number {
    return this.totalComentarios() ?? this.anuncio().comentarios;
  }

  private async cargarComentarios(id: number): Promise<void> {
    this.cargandoComentarios.set(true);
    try {
      this.listaComentarios.set(await this.api.get<ComentarioDto[]>(`/anuncios/${id}/comentarios`));
      this.totalComentarios.set(this.listaComentarios().length);
    } catch {
      this.listaComentarios.set([]);
    } finally {
      this.cargandoComentarios.set(false);
    }
  }

  async comentar(): Promise<void> {
    const cuerpo = this.nuevoComentario.trim();
    if (!cuerpo || this.enviandoComentario()) return;
    this.enviandoComentario.set(true);
    try {
      const c = await this.api.post<ComentarioDto>(`/anuncios/${this.anuncio().id}/comentarios`, { cuerpo });
      this.listaComentarios.update((lista) => [...lista, c]);
      this.totalComentarios.set(this.cantidadComentarios() + 1);
      this.nuevoComentario = '';
      // En el muro, que se vea lo que acabo de escribir aunque haya otros antes
      if (this.listaComentarios().length > 1) this.comentariosAbiertos.set(true);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo comentar', detail: msg(e) });
    } finally {
      this.enviandoComentario.set(false);
    }
  }

  async borrarComentario(c: ComentarioDto): Promise<void> {
    try {
      await this.api.del(`/anuncios/${this.anuncio().id}/comentarios/${c.id}`);
      this.listaComentarios.update((lista) => lista.filter((x) => x.id !== c.id));
      this.totalComentarios.set(Math.max(0, this.cantidadComentarios() - 1));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo borrar', detail: msg(e) });
    }
  }

  // ---------- agenda ----------

  enAgenda(): boolean {
    return this.enAgendaLocal() ?? this.anuncio().enMiAgenda ?? false;
  }

  async agregarAgenda(): Promise<void> {
    if (this.agregandoAgenda()) return;
    this.agregandoAgenda.set(true);
    try {
      await this.api.post(`/anuncios/${this.anuncio().id}/agenda`, {});
      this.enAgendaLocal.set(true);
      this.toast.add({
        severity: 'success',
        summary: 'Listo, esta en tu agenda',
        detail: 'Si cambia la fecha del anuncio, tu agenda se actualiza sola.',
      });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo agregar', detail: msg(e) });
    } finally {
      this.agregandoAgenda.set(false);
    }
  }

  irAgenda(): void {
    void this.router.navigate(['/agenda']);
  }

  // ---------- quien lo vio ----------

  async abrirLectores(): Promise<void> {
    this.lectoresAbierto.set(true);
    this.pestanaLectores.set('vieron');
    this.buscarLector.set('');
    this.lectores.set(null);
    try {
      this.lectores.set(await this.api.get<LectoresDto>(`/anuncios/${this.anuncio().id}/lectores`));
    } catch (e) {
      this.lectoresAbierto.set(false);
      this.toast.add({ severity: 'error', summary: 'No se pudo cargar', detail: msg(e) });
    }
  }

  readonly listaLectores = computed(() => {
    const l = this.lectores();
    if (!l) return [];
    const lista = l[this.pestanaLectores()];
    const q = this.buscarLector().trim().toLowerCase();
    return q
      ? lista.filter((p) => `${p.nombre} ${p.cargo ?? ''} ${p.area ?? ''}`.toLowerCase().includes(q))
      : lista;
  });

  readonly suave = suave;
  readonly pleno = pleno;
  /** Formato unico de las tarjetas (ADR-034). */
  readonly estiloEncuadre = estiloEncuadre;
  readonly partesTexto = partesTexto;

  porcentaje(parte: number, total: number): number {
    return total > 0 ? Math.round((parte / total) * 100) : 0;
  }

  /** "Cajero · Finanzas" */
  detallePersona(p: LectorDto): string {
    return [p.cargo, p.area].filter((x): x is string => !!x).join(' · ') || 'Sin cargo asignado';
  }

  porcentajeLectura(): number {
    const l = this.anuncio().lectura;
    return l && l.audiencia > 0 ? Math.round((l.vieron / l.audiencia) * 100) : 0;
  }

  async recordar(): Promise<void> {
    this.recordando.set(true);
    try {
      const r = await this.api.post<{ avisados: number }>(`/anuncios/${this.anuncio().id}/recordar`, {});
      this.toast.add({
        severity: 'success',
        summary: 'Recordatorio enviado',
        detail: `Le llego un aviso a ${r.avisados} ${r.avisados === 1 ? 'persona' : 'personas'}.`,
      });
      this.lectores.set(await this.api.get<LectoresDto>(`/anuncios/${this.anuncio().id}/lectores`));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo recordar', detail: msg(e) });
    } finally {
      this.recordando.set(false);
    }
  }

  // ---------- gestion (quien lo publico) ----------

  readonly acciones = computed<MenuItem[]>(() => {
    const a = this.anuncio();
    // Archivar lo esconde y se puede restaurar; eliminar lo borra para todos. Cada uno pregunta antes.
    const eliminar: MenuItem = {
      label: 'Eliminar',
      icon: 'pi pi-trash',
      command: () => {
        this.confirmandoArchivo.set(false);
        this.confirmandoBorrado.set(true);
      },
    };
    if (a.archivado) {
      return [
        { label: 'Restaurar al tablon', icon: 'pi pi-replay', command: () => void this.archivar(false) },
        { label: 'Quién lo vio', icon: 'pi pi-eye', command: () => void this.abrirLectores() },
        { separator: true },
        eliminar,
      ];
    }
    return [
      {
        label: a.fijado ? 'Desfijar' : 'Fijar arriba',
        icon: 'pi pi-thumbtack',
        command: () => void this.fijar(),
      },
      { label: 'Editar', icon: 'pi pi-pencil', command: () => this.editar.emit(a) },
      { label: 'Quién lo vio', icon: 'pi pi-eye', command: () => void this.abrirLectores() },
      { separator: true },
      {
        label: 'Archivar',
        icon: 'pi pi-inbox',
        command: () => {
          this.confirmandoBorrado.set(false);
          this.confirmandoArchivo.set(true);
        },
      },
      eliminar,
    ];
  });

  async fijar(): Promise<void> {
    try {
      await this.api.patch(`/anuncios/${this.anuncio().id}`, { fijado: !this.anuncio().fijado });
      this.toast.add({ severity: 'success', summary: this.anuncio().fijado ? 'Anuncio desfijado' : 'Fijado arriba del tablón' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: msg(e) });
    }
  }

  async archivar(archivar = true): Promise<void> {
    this.confirmandoArchivo.set(false);
    try {
      await this.api.patch(`/anuncios/${this.anuncio().id}`, { archivado: archivar });
      this.toast.add({ severity: 'success', summary: archivar ? 'Anuncio archivado' : 'Anuncio restaurado' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: msg(e) });
    }
  }

  async borrar(): Promise<void> {
    this.confirmandoBorrado.set(false);
    const id = this.anuncio().id;
    try {
      await this.api.del(`/anuncios/${id}`);
      this.toast.add({ severity: 'success', summary: 'Anuncio eliminado' });
      this.borrado.emit(id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo eliminar', detail: msg(e) });
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}

/** El tamano de 1rem en px (la app usa 14 px), para medir el panel del detalle en px. */
function remPx(): number {
  if (typeof document === 'undefined') return 14;
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
}
