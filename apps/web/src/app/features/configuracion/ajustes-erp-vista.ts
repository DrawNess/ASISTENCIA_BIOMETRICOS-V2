import { Component, computed, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AjustesErpService, type BloqueErp } from '../../core/ajustes-erp.service';

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/**
 * Lo que rige según el ERP (ADR-116), de solo lectura: reemplaza las pantallas
 * de turnos y horarios, feriados y tolerancias cuando esos ajustes se
 * configuran en el ERP.
 */
@Component({
  selector: 'app-ajustes-erp-vista',
  imports: [DatePipe],
  template: `
    @if (erp.vista(); as v) {
      <div class="gx-card mb-4">
        <p class="text-sm font-semibold"><i class="pi pi-lock mr-1" aria-hidden="true"></i>{{ titulo() }} se configuran en el ERP</p>
        <p class="text-gx-muted mt-1 text-sm">
          Se cambian en el ERP, en Recursos Humanos → Horarios de asistencia, y la app los toma sola en unos minutos. Acá se ven
          de solo lectura. Cada cambio rige desde su fecha: los días anteriores se siguen calculando como estaban.
        </p>
        @if (v.version) {
          <p class="text-gx-muted mt-1 text-xs">Versión {{ v.version }}, aplicada el {{ v.recibido | date: 'dd/MM/yyyy HH:mm' }}.</p>
        } @else {
          <p class="text-gx-danger mt-1 text-xs font-semibold">
            Todavía no llegó ninguna versión del ERP: la app sigue calculando con lo que tenía.
          </p>
        }
        @if (v.ultimaConsulta && !v.ultimaConsulta.ok) {
          <p class="text-gx-danger mt-1 text-xs font-semibold">
            La última consulta al ERP falló ({{ v.ultimaConsulta.error }}). Se sigue calculando con la copia.
          </p>
        }
      </div>

      @switch (seccion()) {
        @case ('horarios') {
          @for (h of v.horarios ?? []; track h.id) {
            <div class="gx-card mb-3">
              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 class="text-gx-heading text-base font-bold">{{ h.nombre }}</h3>
                <span class="text-gx-muted text-xs">
                  {{ h.personas }} {{ h.personas === 1 ? 'persona' : 'personas' }} hoy
                  @if (h.unidades.length) {
                    · {{ h.unidades.join(', ') }}
                  }
                </span>
              </div>
              <div class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4 lg:grid-cols-7">
                @for (d of h.dias; track $index) {
                  <div>
                    <div class="text-gx-muted text-xs font-semibold">{{ dias[$index] }}</div>
                    <div class="tabular-nums" [class.text-gx-muted]="!d.length">{{ horas(d) }}</div>
                  </div>
                }
              </div>
            </div>
          } @empty {
            <p class="text-gx-muted text-sm">El ERP todavía no mandó horarios.</p>
          }
          @if (v.deConfianza) {
            <p class="text-gx-muted mt-2 text-sm">
              {{ v.deConfianza }} {{ v.deConfianza === 1 ? 'persona es' : 'personas son' }} personal de confianza hoy: no se le
              cuentan atrasos, faltas ni descuentos; sus marcas se siguen viendo.
            </p>
          }
        }
        @case ('feriados') {
          <div class="gx-card p-0!">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-gx-muted border-gx-border-soft border-b text-left text-xs">
                  <th class="px-4 py-2 font-semibold">Fecha</th>
                  <th class="px-4 py-2 font-semibold">Nombre</th>
                  <th class="px-4 py-2 font-semibold">Para quién</th>
                  <th class="px-4 py-2 text-right font-semibold">Recargo</th>
                </tr>
              </thead>
              <tbody>
                @for (f of v.feriados ?? []; track f.fecha + f.nombre) {
                  <tr class="border-gx-border-soft border-b" [class.text-gx-muted]="f.fecha < (v.hoy ?? '')">
                    <td class="px-4 py-2 tabular-nums">{{ f.fecha | date: 'dd/MM/yyyy' : 'UTC' }}</td>
                    <td class="px-4 py-2 font-semibold">{{ f.nombre }}</td>
                    <td class="px-4 py-2">{{ f.unidades.length ? f.unidades.join(', ') : 'Toda la empresa' }}</td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ f.recargo }}x</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="4" class="text-gx-muted px-4 py-3">El ERP todavía no mandó feriados.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @case ('tolerancias') {
          <div class="gx-card p-0!">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-gx-muted border-gx-border-soft border-b text-left text-xs">
                  <th class="px-4 py-2 font-semibold">Rige desde</th>
                  <th class="px-4 py-2 text-right font-semibold">Tolerancia de entrada</th>
                  <th class="px-4 py-2 text-right font-semibold">Tolerancia de almuerzo</th>
                  <th class="px-4 py-2 text-right font-semibold">Ventana de entrada</th>
                  <th class="px-4 py-2 text-right font-semibold">Ventana de almuerzo</th>
                  <th class="px-4 py-2 text-right font-semibold">Ventana de salida</th>
                </tr>
              </thead>
              <tbody>
                @for (t of v.tolerancias ?? []; track $index) {
                  <tr class="border-gx-border-soft border-b" [class.font-semibold]="t.vigente">
                    <td class="px-4 py-2 tabular-nums">
                      {{ t.desde ? (t.desde | date: 'dd/MM/yyyy' : 'UTC') : 'Siempre' }}{{ t.vigente ? ' · vigente' : '' }}
                    </td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ t.entradaMin }} min</td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ t.almuerzoMin }} min</td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ t.ventanaEntradaMin }} min</td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ t.ventanaAlmuerzoMin }} min</td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ t.ventanaSalidaMin }} min</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6" class="text-gx-muted px-4 py-3">El ERP todavía no mandó la tolerancia: rige la de la app.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (reglaVigente(); as r) {
            <div class="gx-card mt-4">
              <h3 class="text-gx-heading text-base font-bold">Reglas de descuento</h3>
              <p class="text-gx-muted mt-1 text-sm">
                Marcar pasados {{ r.minutosInasistencia }} minutos de la hora de ingreso es media jornada de inasistencia ({{
                  diasTexto(r.sancionMedioDia)
                }}
                de descuento); no venir, {{ diasTexto(r.sancionDia) }}. Los minutos de atraso del mes se descuentan así:
              </p>
              <div class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                @for (e of r.escalaAtrasos; track $index) {
                  <span>
                    {{ e.hasta === null ? 'más' : 'hasta ' + e.hasta + ' min' }}:
                    <b>{{ diasTexto(e.dias) }}</b>
                  </span>
                }
              </div>
            </div>
          }
        }
      }
    }
  `,
})
export class AjustesErpVista {
  protected readonly erp = inject(AjustesErpService);
  readonly seccion = input.required<'horarios' | 'feriados' | 'tolerancias'>();
  protected readonly dias = DIAS;
  protected readonly titulo = computed(
    () => ({ horarios: 'Los turnos y los horarios', feriados: 'Los feriados', tolerancias: 'La tolerancia y las reglas de descuento' })[this.seccion()],
  );
  protected readonly reglaVigente = computed(() => this.erp.vista()?.reglas?.find((r) => r.vigente) ?? null);

  /** "0,5 días", "1 día": con coma, como se escribe acá. */
  protected diasTexto(n: number): string {
    return `${String(n).replace('.', ',')} ${n === 1 ? 'día' : 'días'}`;
  }

  protected horas(bloques: BloqueErp[]): string {
    return bloques.length ? bloques.map((b) => `${b.inicio}–${b.fin}`).join(' · ') : 'Descanso';
  }
}
