import { Component, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { ApartadoIntegracion } from './apartado-integracion';

/** GET /integraciones/erpnext/colectivas (2026-11-18): las colectivas del ERP y lo registrado en la app. */
export interface ColectivasResumen {
  estado: {
    consultado: string;
    ok: boolean;
    error: string | null;
    version: string | null;
    ultimo?: { cuando: string; nuevas: number; anuladas: number; permisos: number; permisosAnulados: number; sinFicha: string[] } | null;
  } | null;
  version: string | null;
  recibido: string | null;
  registrada: string | null;
  colectivas: Array<{
    id: string;
    nombre: string;
    detalle: string | null;
    desde: string;
    hasta: string;
    regularizacion: boolean;
    personas: number;
    conPermiso: number;
    aprobadoPor: string | null;
    aprobadoEn: string | null;
  }>;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function diaConNombre(f: string): string {
  return `${DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
}

/** Las vacaciones colectivas que aprueba Gerencia General en el ERP y que la app registra. */
@Component({
  selector: 'app-colectivas-erp',
  imports: [DatePipe, RouterLink, ButtonModule, ApartadoIntegracion],
  template: `
    <app-apartado-integracion
      titulo="Vacaciones colectivas"
      resumen="Las aprueba Gerencia General en el ERP con las personas que entran. La app las registra como vacación de cada una y las manda como licencia."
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
          @if (d.estado?.ultimo; as u) {
            <div class="ig-cifras">
              <div class="ig-cifra"><b>{{ d.colectivas.length }}</b><span>aprobadas en el ERP</span></div>
              <div class="ig-cifra"><b>{{ u.permisos }}</b><span>vacaciones registradas en la última pasada</span></div>
              <div class="ig-cifra"><b>{{ u.sinFicha.length }}</b><span>personas sin ficha en la app</span></div>
            </div>
          }
          @if (d.colectivas.length) {
            <table class="ig-tabla mt-6">
              <thead>
                <tr>
                  <th>Fechas</th>
                  <th>Colectiva</th>
                  <th class="text-right">En el ERP</th>
                  <th class="text-right">Registradas</th>
                </tr>
              </thead>
              <tbody>
                @for (c of d.colectivas; track c.id) {
                  <tr>
                    <td class="whitespace-nowrap">{{ cuando(c.desde, c.hasta) }}</td>
                    <td>
                      <b>{{ c.nombre }}</b>
                      @if (c.detalle && c.detalle !== c.nombre) {
                        <span class="block text-gx-muted">{{ c.detalle }}</span>
                      }
                      <span class="block text-gx-muted text-xs">{{ c.id }}{{ c.regularizacion ? ' · regularización' : '' }}{{ c.aprobadoPor ? ' · aprobó ' + c.aprobadoPor : '' }}</span>
                    </td>
                    <td class="text-right">{{ c.personas }}</td>
                    <td class="text-right">{{ c.conPermiso }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <p class="ig-nota">
              «Registradas» cuenta las vacaciones que la app anotó por esa colectiva. Es menos que «En el ERP» cuando alguien
              ya tenía esos días con otro permiso, los trabajó o no tiene ficha. Se ven en
              <a routerLink="/permisos/vacaciones/colectivas" class="font-bold text-gx-navy">Vacaciones colectivas</a>.
              @if (d.estado?.ultimo?.sinFicha?.length) {
                Sin ficha: {{ d.estado!.ultimo!.sinFicha.join(', ') }}.
              }
            </p>
          } @else {
            <p class="text-gx-muted text-sm">El ERP no tiene vacaciones colectivas aprobadas.</p>
          }
        } @else if (activa()) {
          <p class="ig-pausa mt-0!">Todavía no se trajo la lista del ERP.</p>
        }
      }
      @if (!activa()) {
        <p class="text-gx-muted text-sm">Con la integración apagada, las colectivas se registran en la app.</p>
      }
    </app-apartado-integracion>
  `,
})
export class ColectivasErp {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly activa = input(false);
  readonly datos = input<ColectivasResumen | null>(null);
  readonly cambio = output<ColectivasResumen>();
  readonly trayendo = signal(false);

  readonly como = [
    'RR.HH. elige en el ERP las fechas y quiénes entran (sucursal, área, cargo o persona) y Gerencia General la aprueba.',
    'La app la registra como vacación aprobada de cada persona: gasta su saldo y, si no le alcanza, queda prestado.',
    'No cuentan los feriados, los asuetos ni los días libres. Se saltan los días que la persona trabajó o que ya tenía con otro permiso.',
    'Va al ERP como licencia «Vacación». Si el ERP la anula, la app cancela esas vacaciones y anula sus licencias.',
    'Con el ERP conectado, la app ya no crea colectivas propias: hay una sola fuente.',
  ];

  cuando(desde: string, hasta: string): string {
    return desde === hasta ? diaConNombre(desde) : `${diaConNombre(desde)} al ${diaConNombre(hasta)}`;
  }

  async traer(): Promise<void> {
    this.trayendo.set(true);
    try {
      const r = await this.api.post<ColectivasResumen>('/integraciones/erpnext/colectivas/traer', {});
      this.cambio.emit(r);
      const u = r.estado?.ultimo;
      if (r.estado && !r.estado.ok) this.toast.add({ severity: 'error', summary: 'No se pudieron traer las colectivas', detail: r.estado.error ?? undefined, life: 8000 });
      else this.toast.add({ severity: 'success', summary: u && (u.permisos || u.permisosAnulados) ? `${u.permisos} vacaciones registradas, ${u.permisosAnulados} canceladas` : 'Todo al día' });
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : (e as Error).message;
      this.toast.add({ severity: 'error', summary: 'No se pudieron traer las colectivas', detail: String(m), life: 8000 });
    } finally {
      this.trayendo.set(false);
    }
  }
}
