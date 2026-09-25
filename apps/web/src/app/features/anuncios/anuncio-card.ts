import { Component, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

export interface AnuncioDto {
  id: number;
  titulo: string;
  cuerpo: string;
  fijado: boolean;
  creado: string;
  eventoFecha: string | null;
  eventoLugar: string | null;
  autor: { id: number; nombreCompleto: string | null; email: string };
  area: { id: number; nombre: string; color: string | null } | null;
  fotos: number[];
  vistosTotal: number;
  meGusta: number;
  comentarios: number;
  yoMeGusta: boolean;
  /** Reacciones con emoji (ADR-031): conteo por emoji y la mia. */
  reacciones?: Array<{ emoji: string; total: number }>;
  miReaccion?: string | null;
  loVi: boolean;
  mio: boolean;
}

/** Los emojis del selector, en el mismo orden que la API. */
export const EMOJIS = ['👍', '❤️', '🎉', '👏', '😂', '🙌'];

export interface ComentarioDto {
  id: number;
  cuerpo: string;
  creado: string;
  usuario: { id: number; nombreCompleto: string | null; email: string };
}

const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;
const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];

/**
 * Tarjeta de anuncio estilo red social: autor con avatar, fotos, video de
 * YouTube embebido, me gusta y comentarios. Se usa en el feed del Inicio y
 * en la pagina /anuncios.
 */
@Component({
  selector: 'app-anuncio-card',
  imports: [DatePipe, FormsModule, ButtonModule, DialogModule, InputTextModule],
  templateUrl: './anuncio-card.html',
  // El host ocupa el alto que le da el contenedor (cuadrado en el carrusel del Inicio)
  host: { class: 'block h-full min-h-0' },
})
export class AnuncioCard {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly sanitizador = inject(DomSanitizer);
  private readonly router = inject(Router);

  readonly anuncio = input.required<AnuncioDto>();
  /** Marcar con el badge Nuevo (lo decide el contenedor). */
  readonly nuevo = input(false);
  /** Version compacta estilo Bizneo (para el Inicio): recorta y enlaza. */
  readonly compacto = input(false);
  readonly editar = output<AnuncioDto>();
  readonly cambio = output<void>();
  /** En compacto: el contenedor decide como abrir el detalle (dialogo en el Inicio). */
  readonly abrir = output<AnuncioDto>();

  // interaccion local (optimista, sin recargar todo el feed)
  readonly meGusta = signal<number | null>(null);
  readonly yoMeGusta = signal<boolean | null>(null);
  readonly reaccionesLocal = signal<Array<{ emoji: string; total: number }> | null>(null);
  readonly miReaccionLocal = signal<string | null | undefined>(undefined);
  readonly selectorAbierto = signal(false);
  readonly emojis = EMOJIS;
  readonly comentariosAbiertos = signal(false);
  readonly listaComentarios = signal<ComentarioDto[]>([]);
  readonly cargandoComentarios = signal(false);
  readonly totalComentarios = signal<number | null>(null);
  readonly fotoAmpliada = signal<number | null>(null);
  nuevoComentario = '';

  private video?: SafeResourceUrl | null;

  urlFoto(fotoId: number): string {
    return `/api/v1/anuncios/fotos/${fotoId}`;
  }

  videoDe(): SafeResourceUrl | null {
    if (this.video === undefined) {
      const id = YOUTUBE.exec(this.anuncio().cuerpo)?.[1];
      this.video = id
        ? this.sanitizador.bypassSecurityTrustResourceUrl(`https://www.youtube.com/embed/${id}`)
        : null;
    }
    return this.video;
  }

  /** En compacto el video va como miniatura (sin iframe), enlazando al tablon. */
  /** El cuerpo sin la URL del video cuando ya se muestra la miniatura: la URL cruda no dice nada. */
  cuerpoVisible(): string {
    const cuerpo = this.anuncio().cuerpo;
    if (!this.miniaturaVideo()) return cuerpo;
    return cuerpo
      .split('\n')
      .filter((l) => !YOUTUBE.test(l))
      .join('\n')
      .trim();
  }

  /** YouTube no tiene la miniatura grande de todos los videos: si falla, la clasica. */
  readonly miniaturaBaja = signal(false);

  miniaturaVideo(): string | null {
    const id = YOUTUBE.exec(this.anuncio().cuerpo)?.[1];
    if (!id) return null;
    return `https://img.youtube.com/vi/${id}/${this.miniaturaBaja() ? 'hqdefault' : 'maxresdefault'}.jpg`;
  }

  /** Texto corto sin saltos: en la tarjeta compacta sin media va grande y centrado. */
  esCorto(texto: string): boolean {
    return texto.length <= 140 && !texto.includes('\n');
  }

  /** En compacto avisa al contenedor; si nadie lo toma, va al tablon completo. */
  irAlTablon(): void {
    this.abrir.emit(this.anuncio());
    if (!this.compacto()) void this.router.navigate(['/anuncios']);
  }

  // ---------- reacciones ----------

  reacciones(): Array<{ emoji: string; total: number }> {
    return this.reaccionesLocal() ?? this.anuncio().reacciones ?? (this.anuncio().meGusta > 0 ? [{ emoji: '👍', total: this.anuncio().meGusta }] : []);
  }

  miReaccion(): string | null {
    const local = this.miReaccionLocal();
    if (local !== undefined) return local;
    return this.anuncio().miReaccion ?? (this.anuncio().yoMeGusta ? '👍' : null);
  }

  totalReacciones(): number {
    return this.reacciones().reduce((n, r) => n + r.total, 0);
  }

  /** Reaccionar: optimista; el mismo emoji quita, otro cambia. */
  async reaccionar(emoji: string): Promise<void> {
    this.selectorAbierto.set(false);
    const antes = { lista: this.reacciones().map((r) => ({ ...r })), mia: this.miReaccion() };
    const conteo = new Map(antes.lista.map((r) => [r.emoji, r.total]));
    if (antes.mia) conteo.set(antes.mia, (conteo.get(antes.mia) ?? 1) - 1);
    const nueva = antes.mia === emoji ? null : emoji;
    if (nueva) conteo.set(nueva, (conteo.get(nueva) ?? 0) + 1);
    this.reaccionesLocal.set([...conteo.entries()].filter(([, t]) => t > 0).map(([e, total]) => ({ emoji: e, total })).sort((a, b) => b.total - a.total));
    this.miReaccionLocal.set(nueva);
    try {
      const r = await this.api.post<{ reacciones: Array<{ emoji: string; total: number }>; miReaccion: string | null }>(
        `/anuncios/${this.anuncio().id}/reaccion`,
        { emoji },
      );
      this.reaccionesLocal.set(r.reacciones);
      this.miReaccionLocal.set(r.miReaccion);
    } catch {
      this.reaccionesLocal.set(antes.lista);
      this.miReaccionLocal.set(antes.mia);
    }
  }

  likes(): number {
    return this.meGusta() ?? this.anuncio().meGusta;
  }

  leGusta(): boolean {
    return this.yoMeGusta() ?? this.anuncio().yoMeGusta;
  }

  cantidadComentarios(): number {
    return this.totalComentarios() ?? this.anuncio().comentarios;
  }

  /** El evento tiene hora (no es "todo el dia" a medianoche). */
  conHora(iso: string): boolean {
    const d = new Date(iso);
    return d.getHours() !== 0 || d.getMinutes() !== 0;
  }

  nombreDe(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto || u.email;
  }

  iniciales(u: { nombreCompleto: string | null; email: string }): string {
    return (
      this.nombreDe(u)
        .split(/[\s@.]+/)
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

  miComentario(c: ComentarioDto): boolean {
    return c.usuario.id === this.auth.usuario()?.id;
  }

  async alternarMeGusta(): Promise<void> {
    // optimista: se refleja al toque y se corrige con la respuesta
    const antes = { likes: this.likes(), yo: this.leGusta() };
    this.yoMeGusta.set(!antes.yo);
    this.meGusta.set(antes.likes + (antes.yo ? -1 : 1));
    try {
      const r = await this.api.post<{ yoMeGusta: boolean; meGusta: number }>(
        `/anuncios/${this.anuncio().id}/megusta`,
        {},
      );
      this.yoMeGusta.set(r.yoMeGusta);
      this.meGusta.set(r.meGusta);
    } catch {
      this.yoMeGusta.set(antes.yo);
      this.meGusta.set(antes.likes);
    }
  }

  async alternarComentarios(): Promise<void> {
    this.comentariosAbiertos.update((v) => !v);
    if (this.comentariosAbiertos() && this.listaComentarios().length === 0) {
      this.cargandoComentarios.set(true);
      try {
        this.listaComentarios.set(
          await this.api.get<ComentarioDto[]>(`/anuncios/${this.anuncio().id}/comentarios`),
        );
      } finally {
        this.cargandoComentarios.set(false);
      }
    }
  }

  async comentar(): Promise<void> {
    const cuerpo = this.nuevoComentario.trim();
    if (!cuerpo) return;
    try {
      const c = await this.api.post<ComentarioDto>(`/anuncios/${this.anuncio().id}/comentarios`, {
        cuerpo,
      });
      this.listaComentarios.update((lista) => [...lista, c]);
      this.totalComentarios.set(this.cantidadComentarios() + 1);
      this.nuevoComentario = '';
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo comentar', detail: msg(e) });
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

  async fijar(): Promise<void> {
    try {
      await this.api.patch(`/anuncios/${this.anuncio().id}`, { fijado: !this.anuncio().fijado });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: msg(e) });
    }
  }

  async archivar(): Promise<void> {
    const a = this.anuncio();
    if (!confirm(`Archivar el anuncio "${a.titulo}"? Deja de verse en el tablon.`)) return;
    try {
      await this.api.patch(`/anuncios/${a.id}`, { archivado: true });
      this.toast.add({ severity: 'success', summary: 'Anuncio archivado' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo archivar', detail: msg(e) });
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
