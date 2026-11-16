import { Component, input } from '@angular/core';

/**
 * Un apartado de Configuracion → Integraciones: el titulo con su frase, las
 * acciones, la barra del interruptor, el contenido y, al costado, "Como
 * funciona" en frases cortas (antes era un parrafo largo arriba de cada seccion).
 *
 *   <app-apartado-integracion titulo="Marcas" resumen="…" [como]="[…]">
 *     <p-button igAcciones … />
 *     <div igBarra class="ig-barra">…</div>
 *     … cifras y tablas …
 *     <div igAncho>… lo que necesita todo el ancho …</div>
 *   </app-apartado-integracion>
 */
@Component({
  selector: 'app-apartado-integracion',
  template: `
    <section class="gx-card p-6!">
      <header class="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div class="min-w-0 flex-1">
          <h2 class="ig-titulo">{{ titulo() }}</h2>
          <p class="text-gx-muted mt-1 text-sm">{{ resumen() }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2"><ng-content select="[igAcciones]" /></div>
      </header>
      <ng-content select="[igBarra]" />
      <div class="mt-5 grid gap-x-8 gap-y-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div class="min-w-0"><ng-content /></div>
        @if (como().length) {
          <aside class="xl:border-l xl:border-[#f0eee9] xl:pl-7">
            <h3 class="ig-sub">Cómo funciona</h3>
            <ul class="ig-como">
              @for (c of como(); track c) {
                <li>{{ c }}</li>
              }
            </ul>
          </aside>
        }
      </div>
      <ng-content select="[igAncho]" />
    </section>
  `,
})
export class ApartadoIntegracion {
  readonly titulo = input.required<string>();
  readonly resumen = input.required<string>();
  readonly como = input<string[]>([]);
}
