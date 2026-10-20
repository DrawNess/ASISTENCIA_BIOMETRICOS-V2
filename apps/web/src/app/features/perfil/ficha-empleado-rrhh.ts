import { Component, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FichaTrabajador } from './ficha-trabajador';
import { CelularPersona } from '../marcas-fuera/celular-persona';
import { VacacionesPersona } from '../vacaciones/vacaciones-persona';
import { EquipoPersona } from '../empleados/equipo-persona';
import { AuthService } from '../../core/auth.service';

/**
 * La página de una persona para RR.HH. (desde el directorio de Empleados, 2026-10-20): la ficha
 * con su cabecera y, antes de los datos personales, lo operativo: las vacaciones, lo del equipo
 * biométrico (editable, con el horario) y las marcas del celular. Todo en un lugar, sin modales.
 */
@Component({
  selector: 'app-ficha-empleado-rrhh',
  imports: [RouterLink, FichaTrabajador, CelularPersona, VacacionesPersona, EquipoPersona],
  template: `
    <div class="perfil-v2">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="pf-titulo">
          <h1>Ficha del trabajador</h1>
          <p>Todo lo de la persona en un lugar: sus vacaciones, lo del equipo biométrico, sus marcas y los datos de RR.HH.</p>
        </div>
        <div class="pf-cab-btns">
          <a class="pf-btn" routerLink="/empleados"><i class="pi pi-arrow-left"></i> Empleados</a>
          @if (verKardex) {
            <a class="pf-btn" [routerLink]="['/empleados', empleadoId(), 'kardex']"><i class="pi pi-book"></i> Kardex</a>
          }
        </div>
      </div>

      @if (empleadoId(); as id) {
        <app-ficha-trabajador [empleadoId]="id" (guardada)="vacaciones()?.recargar()">
          <ng-container despuesDeCabecera>
            @if (verVacaciones) {
              <app-vacaciones-persona [empleadoId]="id" />
            }
            @if (gestionaEmpleados) {
              <app-equipo-persona [empleadoId]="id" (cambiado)="ficha()?.cargar()" />
            }
            <!-- Las marcas de hoy, las del celular del mes y desde qué celular marca (ADR-066) -->
            <app-celular-persona [empleadoId]="id" />
          </ng-container>
        </app-ficha-trabajador>
      }
    </div>
  `,
})
export class FichaEmpleadoRrhh {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);

  readonly empleadoId = signal<number | null>(Number(this.route.snapshot.paramMap.get('id')) || null);

  /** El kardex (ADR-054) lo ve quien tiene su permiso. */
  readonly verKardex = this.auth.tiene('kardex.ver');
  /** El saldo y los registros de vacaciones de la gente, quien las gestiona (ADR-060). */
  readonly verVacaciones = this.auth.tiene('vacaciones.gestionar');
  /** Lo del equipo biométrico (nombre, área, estado, horario), quien gestiona empleados. */
  readonly gestionaEmpleados = this.auth.tiene('empleados.gestionar');

  protected readonly ficha = viewChild(FichaTrabajador);
  protected readonly vacaciones = viewChild(VacacionesPersona);
}
