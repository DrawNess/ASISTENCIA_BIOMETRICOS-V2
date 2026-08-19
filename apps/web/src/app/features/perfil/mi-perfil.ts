import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { FichaTrabajador } from './ficha-trabajador';

/** Mi perfil: el trabajador ve y actualiza su propia ficha. */
@Component({
  selector: 'app-mi-perfil',
  imports: [RouterLink, ButtonModule, FichaTrabajador],
  template: `
    <div class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1>Mi perfil</h1>
        <p class="text-gx-muted text-sm">Tus datos personales y de contacto.</p>
      </div>
      <p-button
        label="Mi asistencia"
        icon="pi pi-clock"
        [outlined]="true"
        routerLink="/mi-asistencia"
      />
    </div>

    <app-ficha-trabajador />
  `,
})
export class MiPerfil {}
