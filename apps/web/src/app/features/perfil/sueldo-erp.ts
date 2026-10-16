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

/** Una boleta de pago del ERP: el historial de pagos. */
interface Boleta {
  boleta: string;
  desde: string;
  hasta: string;
  pagada: string;
  totalGanado: number;
  descuentos: number;
  liquido: number;
}

type Historial = { ok: true; boletas: Boleta[] } | { ok: false; motivo: string };

type Sueldo =
  | { disponible: true; empleado: string; planilla: PlanillaErp; historial?: Historial }
  | { disponible: false; motivo: string };

/**
 * Sueldo y aportes de la ficha del ERP (ADR-053, ADR-055), y el historial de
 * pagos: las boletas de la planilla del ERP. Se leen del ERP al abrir la
 * pantalla y no se guardan en la app. Los ve la persona (el suyo) y el admin;
 * nadie mas. Lo usan la ficha y el kardex.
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
              La ficha del ERP no tiene el salario cargado: los montos salen cuando RR.HH. lo cargue allá. Abajo están los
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

          <!-- Historial de pagos: las boletas de la planilla del ERP -->
          <h3 class="border-gx-border-soft mt-4 border-t pt-4 text-sm font-bold">Historial de pagos</h3>
          @if (s.historial; as h) {
            @if (!h.ok) {
              <p class="text-gx-muted mt-1 text-sm">No se pudo leer del ERP: {{ h.motivo }}</p>
            } @else if (h.boletas.length) {
              <table class="mt-2 w-full text-sm">
                <thead>
                  <tr class="text-gx-muted border-gx-border-soft border-b text-left text-xs">
                    <th class="py-1.5 pr-2 font-semibold">Período</th>
                    <th class="py-1.5 pr-2 text-right font-semibold">Total ganado</th>
                    <th class="py-1.5 pr-2 text-right font-semibold">Descuentos</th>
                    <th class="py-1.5 text-right font-semibold">Líquido pagado</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of h.boletas; track b.boleta) {
                    <tr class="border-gx-border-soft border-b">
                      <td class="py-1.5 pr-2">
                        {{ fecha(b.desde) }} al {{ fecha(b.hasta) }}
                        <span class="text-gx-muted block text-xs">{{ b.boleta }}</span>
                      </td>
                      <td class="py-1.5 pr-2 text-right">Bs {{ bs(b.totalGanado) }}</td>
                      <td class="py-1.5 pr-2 text-right">Bs {{ bs(b.descuentos) }}</td>
                      <td class="py-1.5 text-right font-semibold">Bs {{ bs(b.liquido) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              @if (h.boletas.length >= 3) {
                <p class="text-gx-muted mt-2 text-xs">
                  Promedio del total ganado de las 3 últimas: <b>Bs {{ bs(promedio3()) }}</b> (la base del finiquito y del
                  tope de adelantos).
                </p>
              }
            } @else {
              <p class="text-gx-muted mt-1 text-sm">
                El ERP todavía no tiene boletas de pago: aparecen acá cuando contabilidad haga la planilla allá.
              </p>
            }
          }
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
      this.error.set('el ERP no respondió; prueba de nuevo en un rato.');
    }
  }

  /** El promedio del total ganado de las 3 ultimas boletas (como el finiquito). */
  readonly promedio3 = computed(() => {
    const s = this.s();
    if (!s?.disponible || !s.historial?.ok) return 0;
    const ultimas = s.historial.boletas.slice(0, 3);
    return Math.round((ultimas.reduce((t, b) => t + b.totalGanado, 0) / Math.max(1, ultimas.length)) * 100) / 100;
  });

  fecha(iso: string): string {
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  bs(n: number): string {
    return n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  pct(n: number): string {
    return `${n.toLocaleString('es-BO', { maximumFractionDigits: 2 })} %`;
  }
}
