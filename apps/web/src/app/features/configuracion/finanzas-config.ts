import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';

interface Bloqueado {
  empleadoId: number;
  motivo: string;
  nombre?: string;
}

interface Reglas {
  activas: boolean;
  anticipo: {
    abierto: boolean;
    diaDesde: number;
    diaHasta: number;
    porMes: number;
    antiguedadDias: number;
    pctSueldo: number | null;
    topeBs: number | null;
  };
  prestamo: {
    abierto: boolean;
    cuotasMaximas: number;
    antiguedadDias: number;
    cuotaPctSueldo: number | null;
    maxBs: number | null;
    unoActivo: boolean;
    /** El tope del préstamo es la indemnización, no el finiquito entero (2026-12-07). */
    topeIndemnizacion: boolean;
    /** Sin sanción escrita en estos meses; la fecha la publica el ERP. null = no se revisa. */
    sinSancionMeses: number | null;
  };
  mensajeBloqueo: string;
  bloqueados: Bloqueado[];
  personas: Array<{ id: number; nombre: string }>;
  /** Las reglas vienen del ERP (ADR-117): acá son de solo lectura. */
  delErp?: boolean;
}

/**
 * Configuracion -> Prestamos y anticipos (ADR-074): las reglas de RR.HH. que
 * se suman al tope del finiquito (ADR-059). La pestana la ve quien tiene
 * `finanzas.reglas`; las reglas mandan solo con "Aplicar estas reglas".
 */
@Component({
  selector: 'app-finanzas-config',
  imports: [FormsModule, ButtonModule, CheckboxModule, InputNumberModule, SelectModule],
  template: `
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <p class="text-gx-muted m-0 max-w-3xl text-sm">
        Lo que puede pedir cada persona siempre respeta el tope del finiquito (ADR-059). Estas reglas se suman: abrir o cerrar
        cada tipo, los días del mes, la antigüedad, las cuotas, los topes y los bloqueos por persona. La app y la web las
        muestran al pedir ("Bloqueado" y el motivo) y la API las vuelve a revisar al recibir la solicitud.
      </p>
      @if (!r()?.delErp) {
        <p-button label="Guardar reglas" icon="pi pi-check" [loading]="guardando()" [disabled]="!cambiado()" (onClick)="guardar()" />
      }
    </div>

    @if (r(); as r) {
      @if (r.delErp) {
        <div class="gx-card mb-4">
          <div class="text-sm font-semibold"><i aria-hidden="true" class="pi pi-lock mr-1.5 text-xs"></i>Las reglas de anticipos y préstamos se configuran en el ERP</div>
          <p class="text-gx-muted mt-1 text-sm">
            Se cambian en el ERP, en Configuración de Recursos Humanos → Anticipos y préstamos (reglas para pedirlos), y la app las toma sola en unos minutos. Acá se ven de
            solo lectura. El ERP acepta préstamos de hasta 12 cuotas y anticipos de una sola.
          </p>
        </div>
      }
      <div [attr.inert]="r.delErp ? '' : null" [class.opacity-70]="r.delErp">
      <section class="gx-card mb-4">
        <label class="flex items-start gap-3 text-sm">
          <p-checkbox [(ngModel)]="r.activas" [binary]="true" />
          <span>
            <strong>Aplicar estas reglas</strong>
            <span class="text-gx-muted block text-xs">Apagadas, rige solo el tope del finiquito, como hasta ahora. Prende esto cuando estén listas.</span>
          </span>
        </label>
      </section>

      <div class="grid gap-4 lg:grid-cols-2">
        <section class="gx-card">
          <label class="mb-3 flex items-start gap-3 text-sm">
            <p-checkbox [(ngModel)]="r.anticipo.abierto" [binary]="true" />
            <span>
              <strong>Recibir solicitudes de anticipo</strong>
              <span class="text-gx-muted block text-xs">{{ r.anticipo.abierto ? 'Abierto para todo el personal' : 'Cerrado: nadie puede pedir anticipos' }}</span>
            </span>
          </label>
          @if (r.anticipo.abierto) {
            <div class="grid grid-cols-2 gap-3">
              <label class="vc-campo"><span>Máximo (% del sueldo)</span>
                <p-inputnumber [(ngModel)]="r.anticipo.pctSueldo" [min]="1" [max]="100" suffix=" %" placeholder="Sin límite" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Tope en Bs</span>
                <p-inputnumber [(ngModel)]="r.anticipo.topeBs" [min]="0" [step]="100" prefix="Bs " placeholder="Sin tope" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Solicitudes por mes</span>
                <p-inputnumber [(ngModel)]="r.anticipo.porMes" [min]="1" [max]="10" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Antigüedad mínima (días)</span>
                <p-inputnumber [(ngModel)]="r.anticipo.antiguedadDias" [min]="0" [max]="3650" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Pedir desde el día</span>
                <p-inputnumber [(ngModel)]="r.anticipo.diaDesde" [min]="1" [max]="31" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Hasta el día</span>
                <p-inputnumber [(ngModel)]="r.anticipo.diaHasta" [min]="1" [max]="31" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            </div>
            <p class="text-gx-muted m-0 mt-3 text-xs">Vacío = sin ese límite. El tope del finiquito sigue valiendo igual.</p>
          }
        </section>

        <section class="gx-card">
          <label class="mb-3 flex items-start gap-3 text-sm">
            <p-checkbox [(ngModel)]="r.prestamo.abierto" [binary]="true" />
            <span>
              <strong>Recibir solicitudes de préstamo</strong>
              <span class="text-gx-muted block text-xs">{{ r.prestamo.abierto ? 'Abierto para todo el personal' : 'Cerrado: nadie puede pedir préstamos' }}</span>
            </span>
          </label>
          @if (r.prestamo.abierto) {
            <div class="grid grid-cols-2 gap-3">
              <label class="vc-campo"><span>Monto máximo (Bs)</span>
                <p-inputnumber [(ngModel)]="r.prestamo.maxBs" [min]="0" [step]="500" prefix="Bs " placeholder="Sin tope" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Cuotas máximas</span>
                <p-inputnumber [(ngModel)]="r.prestamo.cuotasMaximas" [min]="1" [max]="36" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Cuota máxima (% del sueldo)</span>
                <p-inputnumber [(ngModel)]="r.prestamo.cuotaPctSueldo" [min]="1" [max]="100" suffix=" %" placeholder="Sin límite" styleClass="w-full" inputStyleClass="w-full" /></label>
              <label class="vc-campo"><span>Antigüedad mínima (días)</span>
                <p-inputnumber [(ngModel)]="r.prestamo.antiguedadDias" [min]="0" [max]="3650" [showButtons]="true" styleClass="w-full" inputStyleClass="w-full" /></label>
            </div>
            <label class="mt-3 flex items-center gap-2 text-sm">
              <p-checkbox [(ngModel)]="r.prestamo.unoActivo" [binary]="true" />
              Solo un préstamo activo a la vez (no se puede pedir otro hasta terminar de pagar)
            </label>
            <label class="mt-3 flex items-center gap-2 text-sm">
              <p-checkbox [(ngModel)]="r.prestamo.topeIndemnizacion" [binary]="true" />
              El tope es la indemnización por tiempo de servicio (el menor entre 3 sueldos y la indemnización), no el finiquito entero
            </label>
            @if (r.delErp) {
              <p class="text-gx-muted m-0 mt-3 text-xs">
                Sin sanción escrita:
                {{ r.prestamo.sinSancionMeses ? 'no se presta a quien tenga una en los últimos ' + r.prestamo.sinSancionMeses + ' meses (las sanciones las publica el ERP).' : 'no se revisa.' }}
              </p>
            }
          }
        </section>

        <section class="gx-card">
          <h2 class="text-gx-navy m-0 mb-1 text-sm font-semibold">Mensaje cuando está cerrado</h2>
          <p class="text-gx-muted m-0 mb-2 text-xs">Lo que ve la persona al elegir un tipo cerrado. Vacío: "RR.HH. no está recibiendo solicitudes por ahora".</p>
          <textarea
            class="border-gx-line w-full rounded-lg border p-2 text-sm"
            rows="2"
            maxlength="300"
            [(ngModel)]="r.mensajeBloqueo"
            placeholder="Por ejemplo: los anticipos se reciben del 1 al 20 de cada mes."
          ></textarea>
        </section>

        <section class="gx-card">
          <h2 class="text-gx-navy m-0 mb-1 text-sm font-semibold">Empleados bloqueados</h2>
          <p class="text-gx-muted m-0 mb-3 text-xs">Personas que por ahora no pueden pedir, con el motivo que van a ver (por ejemplo "en período de prueba").</p>
          @for (b of r.bloqueados; track b.empleadoId) {
            <div class="border-gx-line mb-2 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <span class="min-w-0 flex-1 truncate">{{ b.nombre }} <span class="text-gx-muted text-xs">· {{ b.motivo || 'sin motivo' }}</span></span>
              <p-button icon="pi pi-times" [text]="true" size="small" severity="secondary" (onClick)="quitar(b)" ariaLabel="Quitar" />
            </div>
          }
          <div class="mt-2 flex flex-wrap items-end gap-2">
            <label class="vc-campo min-w-52 flex-1"><span>Persona</span>
              <p-select appendTo="body" [(ngModel)]="nuevoId" [options]="disponibles()" optionLabel="nombre" optionValue="id" [filter]="true" placeholder="Elige" styleClass="w-full" /></label>
            <label class="vc-campo min-w-52 flex-1"><span>Motivo</span>
              <input class="border-gx-line w-full rounded-lg border p-2 text-sm" maxlength="200" [(ngModel)]="nuevoMotivo" placeholder="En período de prueba" /></label>
            <p-button label="Bloquear" [outlined]="true" [disabled]="!nuevoId" (onClick)="bloquear()" />
          </div>
        </section>
      </div>
      </div>
    } @else {
      <p class="text-gx-muted text-sm">Cargando…</p>
    }
  `,
})
export class FinanzasConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly r = signal<Reglas | null>(null);
  readonly guardando = signal(false);
  private original = '';
  nuevoId: number | null = null;
  nuevoMotivo = '';

  readonly cambiado = computed(() => JSON.stringify(this.sinPersonas(this.r())) !== this.original);

  readonly disponibles = computed(() => {
    const r = this.r();
    if (!r) return [];
    const ya = new Set(r.bloqueados.map((b) => b.empleadoId));
    return r.personas.filter((p) => !ya.has(p.id));
  });

  async ngOnInit(): Promise<void> {
    const r = await this.api.get<Reglas>('/config/finanzas');
    this.original = JSON.stringify(this.sinPersonas(r));
    this.r.set(r);
  }

  bloquear(): void {
    const r = this.r();
    if (!r || !this.nuevoId) return;
    const p = r.personas.find((x) => x.id === this.nuevoId);
    r.bloqueados = [...r.bloqueados, { empleadoId: this.nuevoId, motivo: this.nuevoMotivo.trim(), nombre: p?.nombre }];
    this.r.set({ ...r });
    this.nuevoId = null;
    this.nuevoMotivo = '';
  }

  quitar(b: Bloqueado): void {
    const r = this.r();
    if (!r) return;
    this.r.set({ ...r, bloqueados: r.bloqueados.filter((x) => x.empleadoId !== b.empleadoId) });
  }

  async guardar(): Promise<void> {
    const r = this.r();
    if (!r) return;
    this.guardando.set(true);
    try {
      const guardado = await this.api.put<Reglas>('/config/finanzas', this.sinPersonas(r));
      this.original = JSON.stringify(this.sinPersonas(guardado));
      this.r.set({ ...guardado });
      this.toast.add({ severity: 'success', summary: 'Reglas guardadas', detail: r.activas ? 'Valen para los pedidos desde ahora' : 'Guardadas, pero apagadas: nada cambia hasta "Aplicar estas reglas"' });
    } catch (e) {
      const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Algo salió mal';
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: detalle });
    } finally {
      this.guardando.set(false);
    }
  }

  /** Lo que se guarda: sin la lista de personas ni los nombres de los bloqueados. */
  private sinPersonas(r: Reglas | null): unknown {
    if (!r) return null;
    const { personas: _p, ...resto } = r;
    return { ...resto, bloqueados: r.bloqueados.map((b) => ({ empleadoId: b.empleadoId, motivo: b.motivo })) };
  }
}
