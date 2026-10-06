import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/**
 * "Solicitudes" es una sola entrada del menu con dos pantallas (ADR-063).
 * Este conmutador va arriba de las dos, para pasar de una a otra.
 */
@Component({
  selector: 'app-ausencias-nav',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav
      class="border-gx-border mb-4 inline-flex overflow-hidden rounded-lg border text-sm"
      aria-label="Solicitudes y vacaciones"
    >
      <a
        routerLink="/permisos"
        routerLinkActive="bg-gx-active text-gx-primary font-semibold"
        [routerLinkActiveOptions]="{ exact: true }"
        class="hover:bg-gx-hover border-gx-border text-gx-ink border-r px-4 py-1.5"
      >
        Solicitudes
      </a>
      <a
        routerLink="/permisos/vacaciones"
        routerLinkActive="bg-gx-active text-gx-primary font-semibold"
        class="hover:bg-gx-hover text-gx-ink px-4 py-1.5"
      >
        Vacaciones
      </a>
    </nav>
  `,
})
export class AusenciasNav {}
