import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/auth.service';

/**
 * "Solicitudes" es una sola entrada del menu con dos pantallas (ADR-063).
 * Este conmutador va arriba de las dos, para pasar de una a otra. Quien no ve sus
 * vacaciones (sin `vacaciones.ver`, ADR-110) y no es RR.HH. tiene solo Solicitudes: no va.
 */
@Component({
  selector: 'app-ausencias-nav',
  imports: [RouterLink, RouterLinkActive],
  template: `
    @if (conVacaciones()) {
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
    }
  `,
})
export class AusenciasNav {
  private readonly auth = inject(AuthService);
  readonly conVacaciones = computed(() => this.auth.tiene('vacaciones.ver') || this.auth.tiene('vacaciones.gestionar'));
}
