import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { FichaTrabajador } from './ficha-trabajador';

/** Ficha de un empleado vista por RRHH (desde el listado de Empleados). */
@Component({
  selector: 'app-ficha-empleado-rrhh',
  imports: [ButtonModule, FichaTrabajador],
  template: `
    <div class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1>Ficha del trabajador</h1>
        <p class="text-gx-muted text-sm">Datos de RRHH: personales, laborales y bancarios.</p>
      </div>
      <p-button label="Volver" icon="pi pi-arrow-left" [text]="true" (onClick)="volver()" />
    </div>

    @if (empleadoId()) {
      <app-ficha-trabajador [empleadoId]="empleadoId()" />
    }
  `,
})
export class FichaEmpleadoRrhh {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly empleadoId = signal<number | null>(
    Number(this.route.snapshot.paramMap.get('id')) || null,
  );

  volver(): void {
    void this.router.navigate(['/empleados']);
  }
}
