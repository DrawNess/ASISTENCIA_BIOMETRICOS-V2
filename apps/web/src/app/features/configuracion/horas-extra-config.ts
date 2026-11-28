import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputNumberModule } from 'primeng/inputnumber';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import type { ReglasHorasExtra } from '../permisos/hora-extra-vista';

/**
 * Configuracion -> Horas extra (ADR-070): como se cuentan y cuanto valen.
 * Sigue la Ley General del Trabajo (8 horas por dia, hasta 2 extra, 100 % de
 * recargo); lo que es orden de la casa (minimo, redondeo, plazo) tambien va aca.
 */
@Component({
  selector: 'app-horas-extra-config',
  imports: [FormsModule, ButtonModule, CheckboxModule, InputNumberModule],
  template: `
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <p class="text-gx-muted m-0 max-w-3xl text-sm">
        Las horas extra se piden por día desde las marcas, las aprueba RR.HH. y lo aprobado del mes va a la planilla del ERP
        desde Descuentos. Estas reglas dicen cuántas horas se pueden pedir y cuánto valen. Ley General del Trabajo: 8 horas por
        día (art. 46), hasta 2 horas extra por día (art. 50), 100 % de recargo para las extras y para domingos y feriados (art. 55).
      </p>
      @if (!delErp()) {
        <p-button label="Guardar" icon="pi pi-check" [loading]="guardando()" [disabled]="!puedeGuardar() || !cambiado()" (onClick)="guardar()" />
      }
    </div>

    @if (delErp()) {
      <div class="gx-card mb-4">
        <div class="text-sm font-semibold"><i aria-hidden="true" class="pi pi-lock mr-1.5 text-xs"></i>Las reglas de horas extra se configuran en el ERP</div>
        <p class="text-gx-muted mt-1 text-sm">
          Se cambian en el ERP, en Configuración de Recursos Humanos → Horas extra (reglas para pedirlas), y la app las toma sola en unos minutos. Acá se ven de solo
          lectura. El valor de la hora y el recargo de la hora extra son los de la planilla. Cada cambio rige desde su fecha: una hora
          extra se calcula con las reglas del día en que se trabajó.
        </p>
        @if (maxHorasMes(); as tope) {
          <p class="text-gx-muted mt-1 text-sm">La planilla acepta hasta {{ tope }} horas extra por persona en el mes; lo que pase de ahí no se manda.</p>
        }
      </div>
    }

    @if (r(); as r) {
      <div class="grid gap-4 lg:grid-cols-2">
        <section class="gx-card">
          <h2 class="text-gx-navy m-0 mb-1 text-sm font-semibold">Cuánto vale una hora</h2>
          <p class="text-gx-muted m-0 mb-3 text-xs">Valor hora = haber básico ÷ días del mes ÷ horas por día. La hora extra se paga con el recargo encima.</p>
          <div class="grid grid-cols-2 gap-3">
            <label class="vc-campo"><span>Días del mes</span>
              <p-inputnumber [(ngModel)]="r.diasMes" [min]="1" [max]="31" [disabled]="!puedeGuardar()" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            <label class="vc-campo"><span>Horas por día</span>
              <p-inputnumber [(ngModel)]="r.horasDia" [min]="1" [max]="24" [disabled]="!puedeGuardar()" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            <label class="vc-campo"><span>Recargo de la hora extra (%)</span>
              <p-inputnumber [(ngModel)]="r.recargoExtra" [min]="0" [max]="300" [disabled]="!puedeGuardar()" suffix=" %" styleClass="w-full" inputStyleClass="w-full" /></label>
            <label class="vc-campo"><span>Recargo en domingo o día libre (%)</span>
              <p-inputnumber [(ngModel)]="r.recargoDescanso" [min]="0" [max]="300" [disabled]="!puedeGuardar()" suffix=" %" styleClass="w-full" inputStyleClass="w-full" /></label>
          </div>
          <p class="text-gx-muted m-0 mt-3 text-xs">
            Ejemplo con un básico de Bs 3.000: la hora vale {{ bs(ejemplo().hora) }}; una hora extra, {{ bs(ejemplo().extra) }}; un domingo,
            {{ bs(ejemplo().descanso) }}. Los feriados usan el recargo de cada feriado (Configuración → Feriados).
          </p>
        </section>

        <section class="gx-card">
          <h2 class="text-gx-navy m-0 mb-1 text-sm font-semibold">Cuántas se pueden pedir</h2>
          <p class="text-gx-muted m-0 mb-3 text-xs">Lo que marcó el reloj (o el celular) se pide por día, con estas reglas.</p>
          <div class="grid grid-cols-2 gap-3">
            <label class="vc-campo"><span>Tope por día (horas)</span>
              <p-inputnumber [(ngModel)]="r.topeDiaHoras" [min]="0" [max]="16" [step]="0.5" [minFractionDigits]="0" [maxFractionDigits]="1" [disabled]="!puedeGuardar()" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            <label class="vc-campo"><span>Mínimo para contar (minutos)</span>
              <p-inputnumber [(ngModel)]="r.minimoMin" [min]="0" [max]="240" [disabled]="!puedeGuardar()" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            <label class="vc-campo"><span>Redondeo hacia abajo (minutos)</span>
              <p-inputnumber [(ngModel)]="r.redondeoMin" [min]="0" [max]="60" [disabled]="!puedeGuardar()" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            <label class="vc-campo"><span>Plazo para pedir (días después)</span>
              <p-inputnumber [(ngModel)]="r.plazoDias" [min]="0" [max]="365" [disabled]="!puedeGuardar()" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
          </div>
          <label class="mt-3 flex items-center gap-2 text-sm">
            <p-checkbox [(ngModel)]="r.topeAplicaFestivos" [binary]="true" [disabled]="!puedeGuardar()" />
            El tope también corta las horas de domingos y feriados
          </label>
          <label class="mt-2 flex items-center gap-2 text-sm">
            <p-checkbox [(ngModel)]="r.topeAplicaSabado" [binary]="true" [disabled]="!puedeGuardar()" />
            El tope también corta el sábado (desde el 28/11; de fábrica no: las ferias trabajan la tarde entera)
          </label>
          <label class="mt-2 flex items-center gap-2 text-sm">
            <p-checkbox [(ngModel)]="r.soloDespuesSalida" [binary]="true" [disabled]="!puedeGuardar()" />
            Solo cuenta lo trabajado después de la salida del horario (llegar temprano o acortar el almuerzo no es hora extra)
          </label>
          <label class="mt-2 flex items-center gap-2 text-sm">
            <p-checkbox [(ngModel)]="r.aprobacionJefe" [binary]="true" [disabled]="!puedeGuardar()" />
            El jefe de área autoriza antes de que RR.HH. apruebe (sin jefe en la cadena, va directo a RR.HH.)
          </label>
          <p class="text-gx-muted m-0 mt-3 text-xs">
            Un tope de 0 es sin tope; un redondeo de 0 cuenta minuto a minuto; un plazo de 0 no vence.
          </p>
        </section>
      </div>
      @if (!puedeGuardar() && !delErp()) {
        <p class="text-gx-muted mt-3 text-xs">Estas reglas las cambian RR.HH. y el admin (permiso "Reglas de horas extra").</p>
      }
    } @else {
      <p class="text-gx-muted text-sm">Cargando…</p>
    }
  `,
})
export class HorasExtraConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly r = signal<ReglasHorasExtra | null>(null);
  readonly guardando = signal(false);
  /** Las reglas vienen del ERP (ADR-117): acá son de solo lectura. */
  readonly delErp = signal(false);
  readonly maxHorasMes = signal<number | null>(null);
  readonly puedeGuardar = computed(() => this.auth.tiene('horas_extra.reglas') && !this.delErp());
  private original = '';

  readonly cambiado = computed(() => JSON.stringify(this.r()) !== this.original);

  readonly ejemplo = computed(() => {
    const r = this.r();
    if (!r) return { hora: 0, extra: 0, descanso: 0 };
    const hora = 3000 / (r.diasMes || 30) / (r.horasDia || 8);
    return { hora, extra: hora * (1 + r.recargoExtra / 100), descanso: hora * (1 + r.recargoDescanso / 100) };
  });

  async ngOnInit(): Promise<void> {
    const { delErp, maxHorasMes, sinAplicar: _sinAplicar, ...r } = await this.api.get<ReglasHorasExtra & { delErp?: boolean; maxHorasMes?: number | null; sinAplicar?: unknown }>('/horas-extra/reglas');
    this.delErp.set(delErp === true);
    this.maxHorasMes.set(maxHorasMes ?? null);
    this.original = JSON.stringify(r);
    this.r.set(r);
  }

  async guardar(): Promise<void> {
    const r = this.r();
    if (!r) return;
    this.guardando.set(true);
    try {
      const guardado = await this.api.put<ReglasHorasExtra>('/horas-extra/reglas', r);
      this.original = JSON.stringify(guardado);
      this.r.set({ ...guardado });
      this.toast.add({ severity: 'success', summary: 'Reglas guardadas', detail: 'Valen para los pedidos desde ahora' });
    } catch (e) {
      const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Algo salió mal';
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: detalle });
    } finally {
      this.guardando.set(false);
    }
  }

  bs(n: number): string {
    return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}
