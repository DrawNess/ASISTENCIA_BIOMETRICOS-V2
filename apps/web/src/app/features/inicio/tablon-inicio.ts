import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { EMOJIS, type AnuncioDto, type ComentarioDto } from '../anuncios/anuncio-card';
import { estiloEncuadre, partesTexto } from '../anuncios/formato-anuncio';

const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;
const PALETA = ['#0b4db5', '#29a8e0', '#21b0a0', '#c98a00', '#e0782f', '#3fa34d', '#6a3fd1', '#d1435b'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Tarjeta del carrusel del tablon en el Inicio v2 (maqueta): titulo, autor,
 * chips del evento, texto, foto apaisada, reacciones, contadores y abajo el
 * ultimo comentario con la caja para comentar, que publica directo. "Ver
 * detalle" (y el titulo o la foto) abren el dialogo completo. Usa los mismos
 * endpoints que la tarjeta de /anuncios; el "visto" se marca cuando la
 * tarjeta estuvo un segundo en pantalla.
 */
@Component({
  selector: 'app-tablon-inicio',
  imports: [DatePipe, FormsModule],
  templateUrl: './tablon-inicio.html',
})
export class TablonInicio {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly anuncio = input.required<AnuncioDto>();
  readonly nuevo = input(false);
  /** Esta a la vista en el carrusel: recien ahi se traen los comentarios. */
  readonly activo = input(false);
  readonly abrir = output<AnuncioDto>();
  readonly visto = output<number>();

  readonly emojis = EMOJIS;
  /** Formato unico de las tarjetas (ADR-034). */
  readonly estiloEncuadre = estiloEncuadre;
  readonly partesTexto = partesTexto;
  readonly selectorAbierto = signal(false);
  readonly reaccionesLocal = signal<Array<{ emoji: string; total: number }> | null>(null);
  readonly miReaccionLocal = signal<string | null | undefined>(undefined);
  readonly comentarios = signal<ComentarioDto[]>([]);
  readonly totalLocal = signal<number | null>(null);
  readonly enviando = signal(false);
  readonly vistoLocal = signal(false);
  nuevoComentario = '';
  private cargados = false;

  constructor() {
    // Los comentarios se traen cuando la tarjeta queda a la vista (no las seis de golpe).
    effect(() => {
      const activo = this.activo();
      const a = this.anuncio();
      if (!activo || a.comentarios === 0) return;
      untracked(() => void this.cargarComentarios(a.id));
    });
    afterNextRender(() => this.observarVisto());
  }

  // ---------- visto ----------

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

  private marcarVisto(): void {
    if (this.anuncio().loVi || this.vistoLocal()) return;
    this.vistoLocal.set(true);
    void this.api.post('/anuncios/vistos', { ids: [this.anuncio().id] }).catch(() => undefined);
    this.visto.emit(this.anuncio().id);
  }

  vistos(): number {
    return this.anuncio().vistosTotal + (this.vistoLocal() && !this.anuncio().loVi ? 1 : 0);
  }

  // ---------- contenido ----------

  urlFoto(id: number): string {
    return `/api/v1/anuncios/fotos/${id}`;
  }

  miniaturaVideo(): string | null {
    const id = YOUTUBE.exec(this.anuncio().cuerpo)?.[1];
    return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
  }

  /** El texto sin la linea del link de YouTube (el video ya se ve como miniatura). */
  cuerpo(): string {
    const c = this.anuncio().cuerpo;
    if (!YOUTUBE.test(c)) return c;
    return c
      .split('\n')
      .filter((l) => !YOUTUBE.test(l))
      .join('\n')
      .trim();
  }

  /** "9 oct · 11:30" (sin hora si es de todo el dia). */
  fechaEvento(iso: string): string {
    const d = new Date(iso);
    const base = `${d.getDate()} ${MESES[d.getMonth()]}`;
    if (d.getHours() === 0 && d.getMinutes() === 0) return base;
    return `${base} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  haceCuanto(iso: string): string {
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
    return `${d.getDate()} ${MESES[d.getMonth()]}`;
  }

  nombreDe(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto || u.email;
  }

  iniciales(u: { nombreCompleto: string | null; email: string }): string {
    return (
      this.nombreDe(u)
        .split(/[\s@._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  }

  colorDe(u: { nombreCompleto: string | null; email: string }): string {
    let h = 0;
    for (const c of this.nombreDe(u)) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  yo(): { nombreCompleto: string | null; email: string } {
    const u = this.auth.usuario();
    return { nombreCompleto: u?.nombreCompleto ?? null, email: u?.email ?? '' };
  }

  ver(): void {
    this.abrir.emit(this.anuncio());
  }

  // ---------- reacciones ----------

  reacciones(): Array<{ emoji: string; total: number }> {
    return this.reaccionesLocal() ?? this.anuncio().reacciones ?? [];
  }

  miReaccion(): string | null {
    const local = this.miReaccionLocal();
    return local !== undefined ? local : (this.anuncio().miReaccion ?? null);
  }

  /** Optimista: el mismo emoji quita, otro cambia (ADR-031). */
  async reaccionar(emoji: string): Promise<void> {
    this.selectorAbierto.set(false);
    const antes = { lista: this.reacciones().map((r) => ({ ...r })), mia: this.miReaccion() };
    const conteo = new Map(antes.lista.map((r) => [r.emoji, r.total]));
    if (antes.mia) conteo.set(antes.mia, (conteo.get(antes.mia) ?? 1) - 1);
    const nueva = antes.mia === emoji ? null : emoji;
    if (nueva) conteo.set(nueva, (conteo.get(nueva) ?? 0) + 1);
    this.reaccionesLocal.set(
      [...conteo.entries()]
        .filter(([, t]) => t > 0)
        .map(([e, total]) => ({ emoji: e, total }))
        .sort((a, b) => b.total - a.total),
    );
    this.miReaccionLocal.set(nueva);
    try {
      const r = await this.api.post<{ reacciones: Array<{ emoji: string; total: number }>; miReaccion: string | null }>(
        `/anuncios/${this.anuncio().id}/reaccion`,
        { emoji },
      );
      this.reaccionesLocal.set(r.reacciones);
      this.miReaccionLocal.set(r.miReaccion);
    } catch (e) {
      this.reaccionesLocal.set(antes.lista);
      this.miReaccionLocal.set(antes.mia);
      this.toast.add({ severity: 'error', summary: 'No se pudo reaccionar', detail: msg(e) });
    }
  }

  // ---------- comentarios ----------

  total(): number {
    return this.totalLocal() ?? this.anuncio().comentarios;
  }

  /** Comentarios desplegados en la tarjeta ("Ver N comentarios mas"). */
  readonly expandido = signal(false);

  /** Plegado se ve el primero; desplegado, todos en orden. */
  visibles(): ComentarioDto[] {
    const lista = this.comentarios();
    return this.expandido() ? lista : lista.slice(0, 1);
  }

  restantes(): number {
    return Math.max(0, this.comentarios().length - 1);
  }

  private async cargarComentarios(id: number): Promise<void> {
    if (this.cargados) return;
    this.cargados = true;
    try {
      const lista = await this.api.get<ComentarioDto[]>(`/anuncios/${id}/comentarios`);
      this.comentarios.set(lista);
      this.totalLocal.set(lista.length);
    } catch {
      this.cargados = false;
    }
  }

  async comentar(): Promise<void> {
    const cuerpo = this.nuevoComentario.trim();
    if (!cuerpo || this.enviando()) return;
    this.enviando.set(true);
    try {
      const c = await this.api.post<ComentarioDto>(`/anuncios/${this.anuncio().id}/comentarios`, { cuerpo });
      this.comentarios.update((l) => [...l, c]);
      this.totalLocal.set(this.total() + 1);
      this.nuevoComentario = '';
      // Que se vea lo que acabo de escribir aunque haya otros antes
      if (this.comentarios().length > 1) this.expandido.set(true);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo comentar', detail: msg(e) });
    } finally {
      this.enviando.set(false);
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Algo salió mal';
}
