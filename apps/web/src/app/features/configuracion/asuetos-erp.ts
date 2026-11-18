import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { ApartadoIntegracion } from './apartado-integracion';

/** GET /integraciones/erpnext/asuetos (ADR-123): los asuetos que rigen y la ultima consulta. */
export interface AsuetosResumen {
  estado: { consultado: string; ok: boolean; error: string | null; version: string | null } | null;
  version: string | null;
  recibido: string | null;
  reglas: { feriadoSobreAsueto: boolean; asuetoConservaVacacion: boolean } | null;
  asuetos: Array<{
    id: string;
    nombre: string;
    detalle: string | null;
    oficial: boolean;
    desde: string;
    hasta: string;
    diaCompleto: boolean;
    horaDesde: string | null;
    horaHasta: string | null;
    audiencia: string | null;
    unidades: string[];
    personas: number;
    conFicha: number;
  }>;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "martes 10/11" (el día entero, nunca abreviado). */
function diaConNombre(f: string): string {
  return `${DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}`;
}

/**
 * Los asuetos del Calendario del ERP (ADR-123): la app los lee con la integración
 * prendida, aunque no tome los demás ajustes del ERP.
 */
@Component({
  selector: 'app-asuetos-erp',
  imports: [DatePipe, ButtonModule, ApartadoIntegracion],
  template: `
    <app-apartado-integracion
      titulo="Asuetos"
      resumen="Los asuetos que RR.HH. aprueba en el Calendario del ERP. El día de asueto no es falta ni atraso, no gasta vacación y la persona lo ve en su Inicio."
      [como]="como"
    >
      @if (activa()) {
        <p-button igAcciones label="Traer ahora" icon="pi pi-download" severity="secondary" [outlined]="true" [loading]="trayendo()" (onClick)="traer()" />
      }

      <div igBarra class="ig-barra">
        <span class="ig-dato">{{ activa() ? 'Cada 5 minutos' : 'Con la integración prendida' }}</span>
        <span class="flex-1"></span>
        @if (datos()?.estado; as u) {
          <span class="ig-dato">
            Última consulta: <b>{{ u.consultado | date: 'dd/MM HH:mm' }}</b>
            @if (!u.ok) {
              · <span class="font-bold text-[#a34a00]">sin respuesta</span>
            }
          </span>
        }
      </div>

      @if (datos(); as d) {
        @if (d.estado && !d.estado.ok) {
          <p class="ig-pausa mt-0!">{{ d.estado.error }}{{ d.version ? '. Se sigue con la copia anterior.' : '' }}</p>
        }
        @if (d.version) {
          <div class="ig-cifras">
            <div class="ig-cifra"><b>{{ cifras().proximos }}</b><span>por venir</span></div>
            <div class="ig-cifra"><b>{{ cifras().pasados }}</b><span>{{ cifras().pasados === 1 ? 'pasado' : 'pasados' }}</span></div>
            <div class="ig-cifra"><b>{{ cifras().porHoras }}</b><span>por horas</span></div>
          </div>

          @if (d.asuetos.length) {
            <table class="ig-tabla mt-6">
              <thead>
                <tr>
                  <th>Cuándo</th>
                  <th>Asueto</th>
                  <th>Horario</th>
                  <th>Para quién</th>
                  <th class="text-right">Personas</th>
                </tr>
              </thead>
              <tbody>
                @for (a of d.asuetos; track a.id) {
                  <tr [class.text-gx-muted]="a.hasta < hoy">
                    <td class="whitespace-nowrap">{{ cuando(a.desde, a.hasta) }}</td>
                    <td>
                      <b>{{ a.nombre }}</b>
                      @if (a.detalle && a.detalle !== a.nombre) {
                        <span class="block text-gx-muted">{{ a.detalle }}</span>
                      }
                      <span class="block text-gx-muted text-xs">{{ a.id }}{{ a.oficial ? ' · decretado' : '' }}</span>
                    </td>
                    <td class="whitespace-nowrap">{{ a.diaCompleto ? 'Todo el día' : a.horaDesde + ' a ' + a.horaHasta }}</td>
                    <td>{{ paraQuien(a) }}</td>
                    <td class="text-right whitespace-nowrap">
                      {{ a.conFicha }}
                      @if (a.conFicha !== a.personas) {
                        <span class="text-gx-muted">de {{ a.personas }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
            <p class="ig-nota">
              «Personas» cuenta a quienes tienen ficha en la app; el resto está solo en el ERP. Versión {{ d.version }}, recibida el
              {{ d.recibido | date: 'dd/MM/yyyy HH:mm' }}.
              @if (d.reglas; as r) {
                {{ r.feriadoSobreAsueto ? 'Si ese día es feriado, manda el feriado.' : '' }}
                {{ r.asuetoConservaVacacion ? 'Un asueto de todo el día dentro de unas vacaciones no gasta ese día.' : '' }}
              }
            </p>
          } @else {
            <p class="text-gx-muted text-sm">El ERP no tiene asuetos aprobados.</p>
          }
        } @else if (activa()) {
          <p class="ig-pausa mt-0!">Todavía no se trajo la lista del ERP.</p>
        }
      }
      @if (!activa()) {
        <p class="text-gx-muted text-sm">Con la integración apagada la app no lee asuetos.</p>
      }
    </app-apartado-integracion>
  `,
})
export class AsuetosErp {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly activa = input(false);
  readonly datos = input<AsuetosResumen | null>(null);
  readonly cambio = output<AsuetosResumen>();
  readonly trayendo = signal(false);
  readonly hoy = new Date().toLocaleDateString('en-CA');

  readonly como = [
    'RR.HH. los aprueba en el ERP, en el Calendario, para toda la empresa, una sucursal o un grupo.',
    'La app pide la lista cada 5 minutos. Un asueto que el ERP anula o borra deja de valer.',
    'De todo el día: no es falta, no gasta vacación y no va como ausencia al ERP. Por horas: se espera el resto del horario.',
    'Si ese día también es feriado, manda el feriado.',
    'A cada persona le llega un aviso, y el día del asueto ve «Hoy tienes asueto» con el motivo.',
  ];

  readonly cifras = computed(() => {
    const l = this.datos()?.asuetos ?? [];
    return {
      proximos: l.filter((a) => a.hasta >= this.hoy).length,
      pasados: l.filter((a) => a.hasta < this.hoy).length,
      porHoras: l.filter((a) => !a.diaCompleto).length,
    };
  });

  cuando(desde: string, hasta: string): string {
    return desde === hasta ? diaConNombre(desde) : `${diaConNombre(desde)} al ${diaConNombre(hasta)}`;
  }

  paraQuien(a: AsuetosResumen['asuetos'][number]): string {
    const partes = [a.audiencia, a.unidades.length ? a.unidades.join(', ') : null].filter((x): x is string => !!x);
    return partes.length ? partes.join(' · ') : 'Toda la empresa';
  }

  async traer(): Promise<void> {
    this.trayendo.set(true);
    try {
      const antes = this.datos()?.version ?? null;
      const r = await this.api.post<AsuetosResumen>('/integraciones/erpnext/asuetos/traer', {});
      this.cambio.emit(r);
      if (r.estado && !r.estado.ok) this.toast.add({ severity: 'error', summary: 'No se pudieron traer los asuetos', detail: r.estado.error ?? undefined, life: 8000 });
      else this.toast.add({ severity: 'success', summary: r.version !== antes ? 'Lista de asuetos nueva' : 'Sin cambios en el ERP' });
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : (e as Error).message;
      this.toast.add({ severity: 'error', summary: 'No se pudieron traer los asuetos', detail: String(m), life: 8000 });
    } finally {
      this.trayendo.set(false);
    }
  }
}
