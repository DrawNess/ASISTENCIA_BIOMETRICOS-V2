import { Component, computed, input } from '@angular/core';

/** Un aporte de la ficha del ERP, como lo calcula la app propia del ERP (ADR-053). */
export interface AporteErp {
  clave: string;
  nombre: string;
  de: 'trabajador' | 'empleador';
  porcentaje: number;
  aplica: boolean;
  monto: number;
}

/** Sueldo, aportes y otros datos de la ficha del ERP, ordenados (ADR-053). */
export interface DatosErp {
  planilla: {
    salarioBasico: number;
    bonoAntiguedad: number;
    totalGanado: number;
    aportes: AporteErp[];
    descuentosTrabajador: number;
    aportesEmpleador: number;
    liquidoReferencial: number;
  };
  otros: {
    estado: string;
    area: string | null;
    sucursalPrincipal: string | null;
    puedeVender: boolean;
    realizaCobranza: boolean;
    telefonos: string[];
    sip: string | null;
    fichaPendiente: boolean;
    observacionesDeCarga: string | null;
    notasKardex: string | null;
    baja: { motivo: string | null; fecha: string | null; notas: string | null } | null;
  };
}

/**
 * Sueldo, aportes y otros datos que tiene la ficha del ERP (ADR-053). Solo se
 * muestran: se cambian en el ERP. Lo usan la ficha y el kardex.
 */
@Component({
  selector: 'app-datos-erp',
  template: `
    @let d = datos();
    @let p = d.planilla;
    <div class="grid gap-4 lg:grid-cols-2">
      <div class="gx-card">
        <h2 class="flex items-center gap-2">
          Sueldo y aportes
          <span class="text-gx-muted text-xs font-normal">del ERP {{ empleado() ? '(' + empleado() + ')' : '' }}</span>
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
          cambian en el ERP.
        </p>
      </div>

      <div class="gx-card">
        <h2>Otros datos del ERP</h2>
        @let o = d.otros;
        <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt class="text-gx-muted text-xs font-semibold">Estado</dt>
            <dd class="font-semibold" [class.text-gx-danger]="o.baja">{{ o.estado }}</dd>
          </div>
          <div>
            <dt class="text-gx-muted text-xs font-semibold">Área en el ERP</dt>
            <dd>{{ o.area ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-gx-muted text-xs font-semibold">Sucursal principal</dt>
            <dd>{{ o.sucursalPrincipal ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-gx-muted text-xs font-semibold">Ventas y cobranza</dt>
            <dd>{{ o.puedeVender ? 'Vende' : 'No vende' }} · {{ o.realizaCobranza ? 'cobra' : 'no cobra' }}</dd>
          </div>
          <div>
            <dt class="text-gx-muted text-xs font-semibold">Otros teléfonos</dt>
            <dd>{{ o.telefonos.length ? o.telefonos.join(', ') : '—' }}</dd>
          </div>
          <div>
            <dt class="text-gx-muted text-xs font-semibold">SIP</dt>
            <dd>{{ o.sip ?? '—' }}</dd>
          </div>
          <div class="col-span-2">
            <dt class="text-gx-muted text-xs font-semibold">Ficha en el ERP</dt>
            <dd>
              {{ o.fichaPendiente ? 'Pendiente de completar' : 'Completa' }}
              @if (o.observacionesDeCarga) {
                <span class="text-gx-muted"> · {{ o.observacionesDeCarga }}</span>
              }
            </dd>
          </div>
          @if (o.notasKardex) {
            <div class="col-span-2">
              <dt class="text-gx-muted text-xs font-semibold">Kardex en el ERP</dt>
              <dd class="whitespace-pre-line">{{ o.notasKardex }}</dd>
            </div>
          }
          @if (o.baja; as b) {
            <div class="col-span-2">
              <dt class="text-gx-muted text-xs font-semibold">Baja</dt>
              <dd>
                {{ b.motivo ?? 'Sin motivo' }}{{ b.fecha ? ' · desde ' + b.fecha : '' }}
                @if (b.notas) {
                  <span class="text-gx-muted"> · {{ b.notas }}</span>
                }
              </dd>
            </div>
          }
        </dl>
      </div>
    </div>
  `,
})
export class DatosErpComponent {
  readonly datos = input.required<DatosErp>();
  /** 'HR-EMP-00006', para decir de donde vienen. */
  readonly empleado = input<string | null>(null);

  readonly grupos = computed(() => {
    const p = this.datos().planilla;
    return [
      { de: 'trabajador', titulo: 'Del trabajador (se descuentan)', aportes: p.aportes.filter((a) => a.de === 'trabajador'), total: p.descuentosTrabajador },
      { de: 'empleador', titulo: 'Del empleador', aportes: p.aportes.filter((a) => a.de === 'empleador'), total: p.aportesEmpleador },
    ];
  });

  bs(n: number): string {
    return n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  pct(n: number): string {
    return `${n.toLocaleString('es-BO', { maximumFractionDigits: 2 })} %`;
  }
}
