import { afterNextRender, Component, DestroyRef, ElementRef, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import { EMOJIS, type AnuncioDto } from '../anuncios/anuncio-card';
import { estiloEncuadre, partesTexto, urlFotoAnuncio } from '../anuncios/formato-anuncio';

const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;
const PALETA = ['#0b4db5', '#29a8e0', '#21b0a0', '#c98a00', '#e0782f', '#3fa34d', '#6a3fd1', '#d1435b'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Tarjeta del carrusel del tablon en el Inicio v2: la foto (o el texto) arriba,
 * autor, titulo, evento, reacciones y contadores. Los comentarios no estan en
 * la tarjeta (2026-10-16): el contador, "Ver detalle", el titulo o la foto
 * abren el dialogo completo, donde se leen y se escriben. Usa los mismos
 * endpoints que la tarjeta de /anuncios; el "visto" se marca cuando la
 * tarjeta estuvo un segundo en pantalla (no cuenta si solo asoma al costado).
 */
@Component({
  selector: 'app-tablon-inicio',
  imports: [DatePipe],
  templateUrl: './tablon-inicio.html',
})
export class TablonInicio {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly anuncio = input.required<AnuncioDto>();
  readonly nuevo = input(false);
  /** Asoma al costado del carrusel: tocarla la trae al centro en vez de abrir el detalle. */
  readonly lado = input(false);
  readonly elegir = output<void>();
  readonly abrir = output<AnuncioDto>();
  readonly visto = output<number>();

  readonly emojis = EMOJIS;
  /** Formato unico de las tarjetas (ADR-034). */
  readonly estiloEncuadre = estiloEncuadre;
  readonly partesTexto = partesTexto;
  readonly selectorAbierto = signal(false);
  readonly reaccionesLocal = signal<Array<{ emoji: string; total: number }> | null>(null);
  readonly miReaccionLocal = signal<string | null | undefined>(undefined);
  readonly vistoLocal = signal(false);

  constructor() {
    afterNextRender(() => this.observarVisto());
  }

  // ---------- visto ----------

  private observarVisto(): void {
    if (this.anuncio().loVi || typeof IntersectionObserver === 'undefined') return;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const observador = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        // Las que solo asoman al costado no cuentan: tiene que verse al menos el 60 % del ancho
        const ancho = e.intersectionRect.width >= e.boundingClientRect.width * 0.6;
        const alcanza = ancho && (e.intersectionRatio >= 0.6 || e.intersectionRect.height >= window.innerHeight * 0.5);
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
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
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

  /** La version liviana (1080 px): la tarjeta no necesita la original. */
  urlVista(id: number): string {
    return urlFotoAnuncio(id, this.anuncio().creado, true);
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

  /** Cuantos tiene (se leen y se escriben en el detalle). */
  total(): number {
    return this.anuncio().comentarios;
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Algo salió mal';
}
