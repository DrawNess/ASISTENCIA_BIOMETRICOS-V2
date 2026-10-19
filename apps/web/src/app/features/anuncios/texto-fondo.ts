import { Component, computed, input } from '@angular/core';
import { cssFondoAnuncio } from '@asistencia/shared';

/**
 * "Texto con fondo" (ADR-078): el mensaje corto sobre un fondo de la marca o
 * un color elegido, centrado y grande; cuanto mas largo, mas chica la letra.
 * La misma pieza en el muro, el detalle, el tablon del Inicio y la vista
 * previa del editor.
 */
@Component({
  selector: 'app-texto-fondo',
  template: `<div class="tf" [class.tf-compacto]="compacto()" [class.tf-m]="largo() === 'm'" [class.tf-l]="largo() === 'l'" [style.background]="css()" [style.color]="colorTexto() || '#ffffff'"><span>{{ texto() }}</span></div>`,
  styleUrl: './texto-fondo.css',
})
export class TextoFondo {
  readonly texto = input.required<string>();
  /** El nombre de un fondo de la marca o un color #rrggbb. */
  readonly fondo = input.required<string>();
  readonly colorTexto = input<string | null>(null);
  /** Dentro de un marco que ya tiene su tamaño (el tablón del Inicio). */
  readonly compacto = input(false);

  readonly css = computed(() => cssFondoAnuncio(this.fondo()));
  readonly largo = computed(() => {
    const n = this.texto().length;
    return n <= 70 ? 's' : n <= 150 ? 'm' : 'l';
  });
}
