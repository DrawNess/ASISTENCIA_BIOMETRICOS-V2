import { Component, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import type { AsignacionDto } from '../../core/horarios.types';
import { AsignarHorario } from './asignar-horario';

/**
 * La pestaña "Horario" de la página de una persona (2026-10-20, ADR-079): sus asignaciones de
 * horario semanal o patrón rotativo con vigencia, y "Asignar horario" (el mismo diálogo de
 * siempre, F3). Sin horario propio usa el heredado: equipo habitual, sucursal o empresa.
 */
@Component({
  selector: 'app-horario-persona',
  imports: [DatePipe, AsignarHorario],
  template: `
    <section class="pf-card pf-seccion">
      <header class="pf-seccion-cab">
        <h2 class="pf-h2">Horario</h2>
        <button type="button" class="pf-btn pf-btn-primario" (click)="asignando.set(true)"><i class="pi pi-clock"></i> Asignar horario</button>
      </header>
      <p class="pf-nota" style="margin: 0 0 14px">
        Si no tiene horario propio, usa el de su equipo habitual, el de su sucursal o el de la empresa, en ese orden. Los días
        hábiles de las vacaciones y los atrasos se cuentan con este horario.
      </p>
      @if (asignaciones().length) {
        <div class="pf-scroll">
          <table class="pf-tabla">
            <thead>
              <tr>
                <th>Horario</th>
                <th>Tipo</th>
                <th>Vigente desde</th>
                <th>Hasta</th>
                <th>Ancla del ciclo</th>
              </tr>
            </thead>
            <tbody>
              @for (a of asignaciones(); track a.id) {
                <tr [class.pf-en-curso]="!a.hasta">
                  <td class="pf-fuerte">{{ a.horario?.nombre || a.patron?.nombre }}</td>
                  <td>{{ a.patron ? 'Patrón rotativo' : 'Horario semanal' }}</td>
                  <td class="pf-fecha">{{ a.desde | date: 'dd/MM/yyyy' : 'UTC' }}</td>
                  <td class="pf-fecha">{{ a.hasta ? (a.hasta | date: 'dd/MM/yyyy' : 'UTC') : 'vigente' }}</td>
                  <td class="pf-fecha">{{ a.patronAncla ? (a.patronAncla | date: 'dd/MM/yyyy' : 'UTC') : '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (!cargando()) {
        <p class="pf-nota" style="margin: 0">Sin horario propio: usa el heredado. Con "Asignar horario" le das uno.</p>
      }
      <app-asignar-horario [(visible)]="asignando" [empleadoId]="empleadoId" [nombre]="nombre()" />
    </section>
  `,
})
export class HorarioPersona {
  private readonly api = inject(ApiService);
  /** El :id de la ruta padre (/empleados/:id/horario). */
  readonly empleadoId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  readonly asignaciones = signal<AsignacionDto[]>([]);
  readonly nombre = signal('');
  readonly cargando = signal(true);
  readonly asignando = signal(false);

  constructor() {
    // Al cerrar el diálogo (y al entrar) se vuelve a leer: pudo asignar o quitar
    effect(() => {
      if (!this.asignando()) void this.cargar();
    });
    void this.api.get<EmpleadoDto>(`/empleados/${this.empleadoId}`).then((e) => this.nombre.set(e.nombre)).catch(() => undefined);
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.asignaciones.set(await this.api.get<AsignacionDto[]>(`/horarios/empleado/${this.empleadoId}`));
    } catch {
      this.asignaciones.set([]);
    } finally {
      this.cargando.set(false);
    }
  }
}
