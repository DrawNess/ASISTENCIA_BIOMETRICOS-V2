import { Component, input, output } from '@angular/core';

/**
 * Un interruptor que no cambia solo: muestra `prendido` y avisa lo que se
 * pidio. Asi, si prender pide confirmacion y la persona dice que no, no queda
 * dibujado al reves de lo guardado.
 */
@Component({
  selector: 'app-interruptor',
  template: `
    <button
      type="button"
      role="switch"
      class="ig-sw"
      [class.es-on]="prendido()"
      [attr.aria-checked]="prendido()"
      [attr.aria-label]="etiqueta() || null"
      [disabled]="disabled()"
      (click)="cambio.emit(!prendido())"
    >
      <i></i>
    </button>
  `,
  host: { class: 'inline-flex' },
})
export class Interruptor {
  readonly prendido = input.required<boolean>();
  readonly disabled = input(false);
  /** Solo si no va dentro de un label con su texto. */
  readonly etiqueta = input('');
  readonly cambio = output<boolean>();
}
