import { Component, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import type { AnuncioDto } from '../anuncios/anuncio-card';
import { AnuncioDialogo } from '../anuncios/anuncio-dialogo';
import { TablonInicio } from './tablon-inicio';

/**
 * Tablon de anuncios del Inicio (H2, elegido el 2026-10-16): sin tarjeta
 * grande, cada anuncio es su tarjeta y asoman los vecinos, como en Apple; sin
 * flechas: se desliza (dedo o touchpad, scroll-snap), se arrastra con el mouse
 * o se toca el que asoma; abajo los puntos con la raya del que se ve. El
 * detalle se abre en un dialogo sin salir del Inicio.
 */
@Component({
  selector: 'app-tablon-seccion',
  imports: [RouterLink, AnuncioDialogo, TablonInicio],
  templateUrl: './tablon-seccion.html',
  host: { style: 'display: contents' },
})
export class TablonSeccion implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly anuncios = signal<AnuncioDto[]>([]);
  readonly anunciosListos = signal(false);
  readonly nuevosAnuncios = signal<Set<number>>(new Set());
  readonly puedoPublicar = signal(false);
  /** El anuncio abierto en el detalle (por id: el dialogo lo carga completo). */
  readonly anuncioAbierto = signal<number | null>(null);

  ngOnInit(): void {
    void this.cargarAnuncios().finally(() => this.anunciosListos.set(true));
    void this.api
      .get<{ empresa: boolean; areas: unknown[] }>('/anuncios/destinos')
      .then((d) => this.puedoPublicar.set(d.empresa || d.areas.length > 0))
      .catch(() => undefined);
  }

  /** Los 6 que se muestran: primero los no leidos y despues los ultimos; verlos aca cuenta como visto. */
  private async cargarAnuncios(): Promise<void> {
    const [sinLeer, ultimos] = await Promise.all([
      this.api
        .get<AnuncioDto[]>('/anuncios', { filtro: 'noLeidos', limite: 6 })
        .catch(() => [] as AnuncioDto[]),
      this.api
        .get<AnuncioDto[]>('/anuncios', { filtro: 'todos', limite: 6 })
        .catch(() => [] as AnuncioDto[]),
    ]);
    const ya = new Set(sinLeer.map((a) => a.id));
    const lista = [...sinLeer, ...ultimos.filter((a) => !ya.has(a.id))];
    // Los no leidos primero; el resto vive en Ver todos.
    const feed = [...lista].sort((a, b) => Number(a.loVi) - Number(b.loVi)).slice(0, 6);
    this.anuncios.set(feed);
    // El "visto" lo marca cada tarjeta cuando de verdad estuvo en pantalla.
    this.nuevosAnuncios.set(new Set(feed.filter((a) => !a.loVi).map((a) => a.id)));
  }

  recargarAnuncios(): void {
    void this.cargarAnuncios();
  }

  /** Editar se hace en la pagina del tablon: llega con el editor abierto. */
  irAlTablon(a?: AnuncioDto): void {
    void this.router.navigate(['/anuncios'], a ? { queryParams: { editar: a.id } } : {});
  }

  // ---------- carrusel ----------

  private readonly tablon = viewChild<ElementRef<HTMLDivElement>>('tablon');
  /** Cual anuncio esta a la vista (para los puntos y para saber cuales asoman). */
  readonly indiceTablon = signal(0);
  /** Arrastre con el mouse (el dedo y el touchpad ya deslizan solos con scroll-snap). */
  readonly arrastrandoTablon = signal(false);
  private arrastre: {
    id: number;
    x: number;
    scroll: number;
    desde: number;
    movio: boolean;
  } | null = null;

  /** Centra la tarjeta i; la primera y la ultima quedan pegadas al borde (como scroll-snap "center"). */
  irAlAnuncio(i: number): void {
    const el = this.tablon()?.nativeElement;
    const tarjeta = el?.children.item(i) as HTMLElement | null;
    if (!el || !tarjeta) return;
    el.scrollTo({
      left: tarjeta.offsetLeft - (el.clientWidth - tarjeta.offsetWidth) / 2,
      behavior: 'smooth',
    });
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
    this.arrastre = {
      id: e.pointerId,
      x: e.clientX,
      scroll: el.scrollLeft,
      desde: this.indiceTablon(),
      movio: false,
    };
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
}
