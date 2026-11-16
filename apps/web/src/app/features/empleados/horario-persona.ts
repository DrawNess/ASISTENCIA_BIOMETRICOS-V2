import { Component, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import type { AsignacionDto } from '../../core/horarios.types';
import { AsignarHorario } from './asignar-horario';

/** GET /horarios/empleado/:id/erp (ADR-116). `activo: false` = el horario se decide en la app. */
interface HorarioErpPersona {
  activo: boolean;
  erpEmpleado?: string | null;
  enElErp?: boolean;
  unidad?: string | null;
  tramos?: Array<{ desde: string; hasta: string | null; horario: string; horarioNombre: string; origen: string | null }>;
  confianza?: Array<{ desde: string; hasta: string | null }>;
  banco?: Array<{ id: string; desde: string; hasta: string | null; diasSemana: number[]; bloques: Array<{ inicio: string; fin: string }> }>;
}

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
        @if (!erp()?.activo) {
          <button type="button" class="pf-btn pf-btn-primario" (click)="asignando.set(true)"><i class="pi pi-clock"></i> Asignar horario</button>
        }
      </header>
      @if (erp(); as e) {
        @if (e.activo) {
          <p class="pf-nota" style="margin: 0 0 14px">
            <i class="pi pi-lock"></i> El horario se configura en el ERP (Recursos Humanos → Horarios de asistencia), por persona,
            cargo, unidad o empresa. Acá se ve de solo lectura. Los días hábiles de las vacaciones y los atrasos se cuentan con
            este horario desde la fecha de cada tramo.
          </p>
          @if (!e.enElErp) {
            <p class="pf-nota" style="margin: 0 0 14px">
              {{ e.erpEmpleado ? 'El ERP no mandó a esta persona' : 'Esta persona no está vinculada con el ERP' }}: sigue con el
              horario que tenía en la app.
            </p>
          } @else if (!e.tramos?.length) {
            <p class="pf-nota" style="margin: 0 0 14px">El ERP todavía no le dio un horario: sigue con el que tenía en la app.</p>
          } @else {
            <div class="pf-scroll" style="margin-bottom: 14px">
              <table class="pf-tabla">
                <thead>
                  <tr>
                    <th>Horario del ERP</th>
                    <th>Le llega por</th>
                    <th>Vigente desde</th>
                    <th>Hasta</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of e.tramos; track t.desde) {
                    <tr [class.pf-en-curso]="!t.hasta">
                      <td class="pf-fuerte">{{ t.horarioNombre }}</td>
                      <td>{{ t.origen || '—' }}</td>
                      <td class="pf-fecha">{{ t.desde | date: 'dd/MM/yyyy' : 'UTC' }}</td>
                      <td class="pf-fecha">{{ t.hasta ? (t.hasta | date: 'dd/MM/yyyy' : 'UTC') : 'vigente' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @for (c of e.confianza ?? []; track c.desde) {
            <p class="pf-nota" style="margin: 0 0 8px">
              Personal de confianza desde el {{ c.desde | date: 'dd/MM/yyyy' : 'UTC' }}{{ c.hasta ? ' hasta el ' + (c.hasta | date: 'dd/MM/yyyy' : 'UTC') : '' }}:
              en esos días no se le cuentan atrasos, faltas ni descuentos.
            </p>
          }
          @for (b of e.banco ?? []; track b.id) {
            <p class="pf-nota" style="margin: 0 0 8px">
              Banco de horas {{ b.id }}: del {{ b.desde | date: 'dd/MM/yyyy' : 'UTC' }}{{ b.hasta ? ' al ' + (b.hasta | date: 'dd/MM/yyyy' : 'UTC') : '' }}
              trabaja {{ horas(b.bloques) }}.
            </p>
          }
          @if (asignaciones().length) {
            <p class="pf-nota" style="margin: 14px 0 8px">Lo que tenía en la app (vale para las fechas anteriores):</p>
          }
        }
      }
      @if (!erp()?.activo) {
        <p class="pf-nota" style="margin: 0 0 14px">
          Si no tiene horario propio, usa el de su equipo habitual, el de su sucursal o el de la empresa, en ese orden. Los días
          hábiles de las vacaciones y los atrasos se cuentan con este horario.
        </p>
      }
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
      } @else if (!cargando() && !erp()?.activo) {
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
  /** El horario segun el ERP, si los ajustes se configuran ahi (ADR-116). */
  readonly erp = signal<HorarioErpPersona | null>(null);
  readonly nombre = signal('');
  readonly cargando = signal(true);
  readonly asignando = signal(false);

  constructor() {
    // Al cerrar el diálogo (y al entrar) se vuelve a leer: pudo asignar o quitar
    effect(() => {
      if (!this.asignando()) void this.cargar();
    });
    void this.api.get<EmpleadoDto>(`/empleados/${this.empleadoId}`).then((e) => this.nombre.set(e.nombre)).catch(() => undefined);
    void this.api.get<HorarioErpPersona>(`/horarios/empleado/${this.empleadoId}/erp`).then((e) => this.erp.set(e)).catch(() => undefined);
  }

  protected horas(bloques: Array<{ inicio: string; fin: string }>): string {
    return bloques.map((b) => `${b.inicio}–${b.fin}`).join(' y ');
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
