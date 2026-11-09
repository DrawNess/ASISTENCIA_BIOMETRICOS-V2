import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

/**
 * El mapa de una marca del celular, dentro de la página (ADR-108): Google Maps
 * con el punto donde marcó, para revisarla sin abrir otra pestaña. Es el mapa
 * para insertar de Google, sin clave; "Abrir en Google Maps" sigue abajo.
 * Ocupa el alto que le da quien lo usa (mínimo 220 px).
 */
@Component({
  selector: 'app-mapa-marca',
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .mm-marco {
      position: relative;
      flex: 1;
      min-height: 220px;
      border-radius: 12px;
      overflow: hidden;
      background: #eef1f5;
      border: 1px solid var(--gx-borde, #e3e7ee);
    }
    .mm-marco iframe {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
    }
    .mm-pie {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px 10px;
      font-size: 12px;
      color: var(--color-gx-muted, #57606a);
    }
    .mm-pie a {
      color: var(--gx-azul, #0049b2);
      font-weight: 700;
      text-decoration: none;
    }
    .mm-pie a:hover {
      text-decoration: underline;
    }
  `,
  template: `
    <div class="mm-marco">
      <iframe
        [src]="src()"
        loading="lazy"
        referrerpolicy="no-referrer"
        title="Mapa: dónde marcó"
      ></iframe>
    </div>
    <div class="mm-pie">
      <span>Unos {{ precisionM() }} m de precisión</span>
      <a [href]="enlace()" target="_blank" rel="noopener">Abrir en Google Maps</a>
    </div>
  `,
})
export class MapaMarca {
  private readonly sanitizer = inject(DomSanitizer);

  readonly latitud = input.required<number>();
  readonly longitud = input.required<number>();
  readonly precisionM = input.required<number>();
  /** El enlace que arma la API (`mapa`), para abrirlo aparte. */
  readonly enlace = input.required<string>();

  /** Solo números en la dirección; con poca precisión, un poco más lejos. */
  readonly src = computed(() => {
    const lat = Number(this.latitud()).toFixed(6);
    const lon = Number(this.longitud()).toFixed(6);
    const zoom = this.precisionM() > 300 ? 15 : 17;
    return this.sanitizer.bypassSecurityTrustResourceUrl(
      `https://maps.google.com/maps?q=${lat},${lon}&z=${zoom}&hl=es&output=embed`,
    );
  });
}
