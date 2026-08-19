import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ICONOS, type NombreIcono } from './iconos';

/**
 * Dibuja un icono Solar. El contenido sale de iconos.ts (archivo propio,
 * generado a partir del set), asi que marcarlo como confiable es seguro.
 */
@Component({
  selector: 'app-icono',
  template: `
    <svg
      [attr.width]="tamano()"
      [attr.height]="tamano()"
      viewBox="0 0 24 24"
      [innerHTML]="svg()"
      aria-hidden="true"
    ></svg>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
  `,
})
export class Icono {
  private readonly sanitizer = inject(DomSanitizer);

  readonly nombre = input.required<NombreIcono>();
  readonly tamano = input(20);

  protected readonly svg = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(ICONOS[this.nombre()]),
  );
}
