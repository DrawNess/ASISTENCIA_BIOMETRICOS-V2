import { Component, computed, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import { UsoService } from '../../core/uso.service';

export interface EncuestaDto {
  opciones: Array<{ id: number; texto: string; votos: number; porcentaje: number }>;
  miVoto: number | null;
  total: number;
  cierra: string | null;
  cerrada: boolean;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * La encuesta de un anuncio (ADR-075), una sola pieza para el muro, el detalle
 * y el tablón del Inicio. Antes de votar, las opciones son píldoras; al tocar
 * una, cada opción se llena de izquierda a derecha con su porcentaje y la mía
 * queda marcada (se puede cambiar hasta el cierre). El padre recibe `cambio`
 * con la encuesta nueva para quedarse con ella.
 */
@Component({
  selector: 'app-encuesta',
  templateUrl: './encuesta.html',
  styleUrl: './encuesta.css',
})
export class Encuesta {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly uso = inject(UsoService);

  readonly anuncioId = input.required<number>();
  readonly encuesta = input.required<EncuestaDto>();
  /** En el tablón del Inicio: más chica. */
  readonly compacto = input(false);
  readonly cambio = output<EncuestaDto>();

  private readonly local = signal<EncuestaDto | null>(null);
  readonly votando = signal(false);

  /** Lo último que se sabe: lo que devolvió el voto, o lo que trajo el anuncio. */
  readonly datos = computed(() => this.local() ?? this.encuesta());
  /** Se ven las barras cuando ya voté o cuando cerró. */
  readonly conResultados = computed(() => this.datos().miVoto !== null || this.datos().cerrada);
  /** La opción que va ganando: se resalta un poco más. */
  readonly lider = computed(() => {
    const d = this.datos();
    if (d.total === 0) return null;
    return d.opciones.reduce((m, o) => (o.votos > m.votos ? o : m), d.opciones[0]!).id;
  });
  readonly miTexto = computed(() => {
    const d = this.datos();
    return d.opciones.find((o) => o.id === d.miVoto)?.texto ?? null;
  });

  /** "cierra el viernes 24" o "cerrada". */
  readonly cierre = computed(() => {
    const d = this.datos();
    if (!d.cierra) return '';
    if (d.cerrada) return 'cerrada';
    const f = new Date(d.cierra);
    return `cierra el ${DIAS[f.getDay()]} ${f.getDate()}`;
  });

  async votar(opcionId: number): Promise<void> {
    const d = this.datos();
    if (this.votando() || d.cerrada || d.miVoto === opcionId) return;
    this.votando.set(true);
    try {
      const nueva = await this.api.post<EncuestaDto>(`/anuncios/${this.anuncioId()}/voto`, { opcionId });
      this.local.set(nueva);
      this.cambio.emit(nueva);
      this.uso.accion('anuncio.votar');
    } catch (e) {
      const detail = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
      this.toast.add({ severity: 'error', summary: 'No se pudo votar', detail });
    } finally {
      this.votando.set(false);
    }
  }
}
