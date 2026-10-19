import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { FichaTrabajador } from './ficha-trabajador';
import { CelularPersona } from '../marcas-fuera/celular-persona';
import { AuthService } from '../../core/auth.service';

/** Ficha de un empleado vista por RRHH (desde el listado de Empleados). */
@Component({
  selector: 'app-ficha-empleado-rrhh',
  imports: [ButtonModule, FichaTrabajador, CelularPersona],
  template: `
    <div class="perfil-v2">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="pf-titulo">
          <h1>Ficha del trabajador</h1>
          <p>Datos de RR.HH.: personales, laborales y bancarios.</p>
        </div>
        <div class="flex gap-2">
          <p-button label="Volver" icon="pi pi-arrow-left" [text]="true" (onClick)="volver()" />
          @if (verKardex) {
            <p-button label="Ver kardex" icon="pi pi-chart-bar" severity="secondary" [outlined]="true" (onClick)="kardex()" />
          }
        </div>
      </div>

      @if (empleadoId()) {
        <app-ficha-trabajador [empleadoId]="empleadoId()">
          <!-- Las marcas de hoy, las del celular del mes y desde qué celular marca (ADR-066) -->
          <app-celular-persona despuesDeCabecera [empleadoId]="empleadoId()" />
        </app-ficha-trabajador>
      }
    </div>
  `,
})
export class FichaEmpleadoRrhh {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly empleadoId = signal<number | null>(
    Number(this.route.snapshot.paramMap.get('id')) || null,
  );

  /** El kardex (ADR-054) lo ve quien tiene su permiso. */
  readonly verKardex = inject(AuthService).tiene('kardex.ver');

  volver(): void {
    void this.router.navigate(['/empleados']);
  }

  kardex(): void {
    void this.router.navigate(['/empleados', this.empleadoId(), 'kardex']);
  }
}
