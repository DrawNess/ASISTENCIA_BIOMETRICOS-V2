import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';

/** Un aporte de la ficha del ERP, como lo calcula la app propia del ERP (ADR-053). */
interface AporteErp {
  clave: string;
  nombre: string;
  de: 'trabajador' | 'empleador';
  porcentaje: number;
  aplica: boolean;
  monto: number;
}

interface PlanillaErp {
  salarioBasico: number;
  bonoAntiguedad: number;
  totalGanado: number;
  aportes: AporteErp[];
  descuentosTrabajador: number;
  aportesEmpleador: number;
  liquidoReferencial: number;
}

type Sueldo = { disponible: true; empleado: string; planilla: PlanillaErp } | { disponible: false; motivo: string };

/**
 * Sueldo y aportes de la ficha del ERP (ADR-053, ADR-055). Se leen del ERP al
 * abrir la pantalla y no se guardan en la app. Los ve la persona (el suyo) y
 * el admin; nadie mas. Lo usan la ficha y el kardex.
 */
@Component({
  selector: 'app-sueldo-erp',
  template: `
    @if (s(); as s) {
      @if (s.disponible) {
        @let p = s.planilla;
        <div class="gx-card">
          <h2 class="flex flex-wrap items-baseline gap-x-2">
            Sueldo y aportes
            <span class="text-gx-muted text-xs font-normal">del ERP ({{ s.empleado }}), solo lo ven la persona y el admin</span>
          </h2>
          @if (!p.totalGanado) {
            <p class="border-gx-border-soft bg-gx-surface-soft mt-3 rounded-lg border p-3 text-sm">
              La ficha del ERP no tiene el salario cargado: los montos salen cuando RRHH lo cargue allá. Abajo están los
              aportes que tiene configurados.
            </p>
          }
          <div class="mt-3 grid grid-cols-3 gap-3 text-sm">
            <div>
              <div class="text-gx-muted text-xs font-semibold">Salario básico</div>
              <div class="font-semibold">{{ p.salarioBasico ? 'Bs ' + bs(p.salarioBasico) : '—' }}</div>
            </div>
            <div>
              <div class="text-gx-muted text-xs font-semibold">Bono de antigüedad</div>
              <div class="font-semibold">{{ p.bonoAntiguedad ? 'Bs ' + bs(p.bonoAntiguedad) : '—' }}</div>
            </div>
            <div>
              <div class="text-gx-muted text-xs font-semibold">Total ganado</div>
              <div class="font-semibold">{{ p.totalGanado ? 'Bs ' + bs(p.totalGanado) : '—' }}</div>
            </div>
          </div>
          <table class="mt-4 w-full text-sm">
            <thead>
              <tr class="text-gx-muted border-gx-border-soft border-b text-left text-xs">
                <th class="py-1.5 pr-2 font-semibold">Aporte</th>
                <th class="py-1.5 pr-2 text-right font-semibold">%</th>
                <th class="py-1.5 text-right font-semibold">Monto</th>
              </tr>
            </thead>
            <tbody>
              @for (grupo of grupos(); track grupo.de) {
                <tr>
                  <td colspan="3" class="text-gx-muted pt-2 text-xs font-semibold">{{ grupo.titulo }}</td>
                </tr>
                @for (a of grupo.aportes; track a.clave) {
                  <tr class="border-gx-border-soft border-b" [class.text-gx-muted]="!a.aplica">
                    <td class="py-1.5 pr-2">{{ a.nombre }}</td>
                    <td class="py-1.5 pr-2 text-right">{{ pct(a.porcentaje) }}</td>
                    <td class="py-1.5 text-right">{{ !a.aplica ? 'no aplica' : p.totalGanado ? 'Bs ' + bs(a.monto) : '—' }}</td>
                  </tr>
                }
                <tr>
                  <td colspan="2" class="py-1.5 pr-2 text-right text-xs font-semibold">Total</td>
                  <td class="py-1.5 text-right font-semibold">{{ p.totalGanado ? 'Bs ' + bs(grupo.total) : '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
          <div class="border-gx-border-soft mt-3 flex items-center justify-between border-t pt-3">
            <span class="text-sm font-semibold">Líquido referencial</span>
            <span class="text-lg font-bold">{{ p.totalGanado ? 'Bs ' + bs(p.liquidoReferencial) : '—' }}</span>
          </div>
          <p class="text-gx-muted mt-2 text-xs">
            Datos de referencia de la ficha del ERP (total ganado menos los aportes del trabajador), no la planilla. Se
            leen del ERP al abrir esta pantalla y se cambian allá.
          </p>
        </div>
      }
    } @else if (error()) {
      <div class="gx-card text-gx-muted text-sm">Sueldo y aportes: {{ error() }}</div>
    }
  `,
})
export class SueldoErpComponent implements OnInit {
  private readonly api = inject(ApiService);

  /** null = el sueldo de quien mira (/mi-ficha/sueldo). */
  readonly empleadoId = input<number | null>(null);

  readonly s = signal<Sueldo | null>(null);
  readonly error = signal('');

  readonly grupos = computed(() => {
    const s = this.s();
    if (!s?.disponible) return [];
    const p = s.planilla;
    return [
      { de: 'trabajador', titulo: 'Del trabajador (se descuentan)', aportes: p.aportes.filter((a) => a.de === 'trabajador'), total: p.descuentosTrabajador },
      { de: 'empleador', titulo: 'Del empleador', aportes: p.aportes.filter((a) => a.de === 'empleador'), total: p.aportesEmpleador },
    ];
  });

  async ngOnInit(): Promise<void> {
    const id = this.empleadoId();
    try {
      this.s.set(await this.api.get<Sueldo>(id ? `/empleados/${id}/sueldo` : '/mi-ficha/sueldo'));
    } catch {
      this.error.set('el ERP no respondió; probá de nuevo en un rato.');
    }
  }

  bs(n: number): string {
    return n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  pct(n: number): string {
    return `${n.toLocaleString('es-BO', { maximumFractionDigits: 2 })} %`;
  }
}
