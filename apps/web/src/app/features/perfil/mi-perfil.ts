import { Component, inject } from '@angular/core';
import { FichaTrabajador } from './ficha-trabajador';
import { CelularPersona } from '../marcas-fuera/celular-persona';
import { AuthService } from '../../core/auth.service';

/** Mi perfil (ADR-079): la ficha propia con la estética del Inicio, a todo el ancho. */
@Component({
  selector: 'app-mi-perfil',
  imports: [FichaTrabajador, CelularPersona],
  template: `
    <div class="perfil-v2">
      <div class="pf-titulo">
        <h1>Mi perfil</h1>
        <p>Tus datos personales, de contacto y laborales. Lo que puedes cambiar lleva "Editar".</p>
      </div>
      <app-ficha-trabajador>
        <!-- Si marca desde el celular: desde cuál y si hay un cambio pedido (ADR-066) -->
        @if (empleadoId) {
          <app-celular-persona despuesDeCabecera [empleadoId]="empleadoId" modo="propio" />
        }
      </app-ficha-trabajador>
    </div>
  `,
})
export class MiPerfil {
  readonly empleadoId = inject(AuthService).usuario()?.empleadoId ?? null;
}
