import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import { AnuncioCard, type AnuncioDto } from './anuncio-card';

/**
 * El detalle de un anuncio en un dialogo, cargado por id: sirve para el
 * Inicio, la grilla de /anuncios y los enlaces directos (/anuncios?id=5)
 * que abren las notificaciones.
 */
@Component({
  selector: 'app-anuncio-dialogo',
  imports: [DialogModule, AnuncioCard],
  template: `
    <p-dialog
      [visible]="anuncioId() !== null"
      (visibleChange)="!$event && cerrar.emit()"
      [modal]="true"
      [showHeader]="false"
      [dismissableMask]="true"
      [draggable]="false"
      [blockScroll]="true"
      [style]="{ width: 'auto', maxWidth: '96vw' }"
      styleClass="inicio-detalle"
      maskStyleClass="inicio-detalle-mask"
    >
      <div>
        @if (anuncio(); as a) {
          <app-anuncio-card
            [anuncio]="a"
            [nuevo]="nuevo()"
            [amplio]="true"
            [cerrable]="true"
            (cerrar)="cerrar.emit()"
            (editar)="editar.emit($event)"
            (cambio)="recargar()"
            (borrado)="cambio.emit(); cerrar.emit()"
            (visto)="visto.emit($event)"
          />
        } @else if (error(); as e) {
          <div class="inicio-card py-12 text-center" [style.width]="anchoTexto">
            <i class="pi pi-inbox text-gx-muted mb-2 block text-4xl"></i>
            <p class="text-gx-muted text-sm">{{ e }}</p>
            <button type="button" class="inicio-link mt-3" (click)="cerrar.emit()">Volver al tablon</button>
          </div>
        } @else {
          <div class="inicio-card text-gx-muted py-12 text-center text-sm" [style.width]="anchoTexto">Cargando el anuncio...</div>
        }
      </div>
    </p-dialog>
  `,
})
export class AnuncioDialogo {
  private readonly api = inject(ApiService);

  /** El anuncio a mostrar; null = cerrado. */
  readonly anuncioId = input<number | null>(null);
  readonly nuevo = input(false);
  readonly cerrar = output<void>();
  readonly editar = output<AnuncioDto>();
  /** Algo cambio (fijar, archivar, restaurar, eliminar): el contenedor recarga su lista. */
  readonly cambio = output<void>();
  readonly visto = output<number>();

  readonly anuncio = signal<AnuncioDto | null>(null);
  readonly error = signal<string | null>(null);

  /**
   * El dialogo siempre mide `auto`: es la tarjeta la que decide su ancho (con foto o video, el
   * marco de la media mas el panel; solo texto, 46rem). Antes el dialogo recibia '46rem' o 'auto'
   * segun el anuncio, pero p-dialog aplica ese ancho al abrirse, cuando el anuncio todavia no
   * llego, y no lo vuelve a aplicar: con una red lenta (produccion, 2026-10-24) la foto y el panel
   * quedaban recortados a 46rem. Mientras carga, el aviso mide lo que mide la tarjeta de texto.
   */
  readonly anchoTexto = 'min(calc(96vw - 1rem), 46rem)';

  constructor() {
    effect(() => {
      const id = this.anuncioId();
      untracked(() => {
        this.anuncio.set(null);
        this.error.set(null);
        if (id !== null) void this.cargar(id);
      });
    });
  }

  private async cargar(id: number): Promise<void> {
    try {
      const a = await this.api.get<AnuncioDto>(`/anuncios/${id}`);
      if (this.anuncioId() === id) this.anuncio.set(a);
    } catch (e) {
      if (this.anuncioId() !== id) return;
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'No se pudo abrir el anuncio.',
      );
    }
  }

  async recargar(): Promise<void> {
    const id = this.anuncioId();
    if (id !== null) await this.cargar(id);
    this.cambio.emit();
  }
}
