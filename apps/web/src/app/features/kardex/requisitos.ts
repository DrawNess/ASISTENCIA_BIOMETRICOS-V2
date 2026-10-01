import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';

type Estado = 'Pendiente' | 'Recibido' | 'No aplica';

export interface Requisitos {
  requisitos: Array<{ requisito: string; estado: Estado }>;
  recibidos: number;
  pendientes: number;
  noAplica: number;
  total: number;
  /** 'erp': se leen del kardex del ERP y se cargan alla; 'app': RRHH los marca aca. */
  origen: 'erp' | 'app';
  editable: boolean;
}

const ETIQUETA: Record<Estado, string> = { Recibido: 'Tiene', Pendiente: 'No tiene', 'No aplica': 'No aplica' };

/**
 * Requisitos documentales (ADR-055): de cada documento, solo si la persona lo
 * tiene o no. Los archivos no estan en la app: con el ERP conectado, el
 * estado se lee del kardex del ERP; sin el, RRHH lo marca aca. Lo usan la
 * ficha y el kardex.
 */
@Component({
  selector: 'app-requisitos',
  imports: [FormsModule, SelectModule],
  template: `
    <div class="gx-card">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2>Documentos del expediente</h2>
        @if (r(); as x) {
          <span class="text-gx-muted text-sm">Tiene {{ x.recibidos }} de {{ x.total }}</span>
        }
      </div>
      <p class="text-gx-muted mt-1 text-sm">
        Solo se muestra si tiene o no tiene cada documento.
        {{ r()?.origen === 'erp' ? 'Se cargan en el kardex del ERP.' : r()?.editable ? 'Los archivos se guardan aparte.' : '' }}
      </p>

      @if (r(); as x) {
        <ul class="mt-3 grid gap-x-6 sm:grid-cols-2">
          @for (q of x.requisitos; track q.requisito) {
            <li class="border-gx-border-soft flex items-center gap-2 border-b py-1.5 text-sm">
              <i
                class="pi text-xs"
                [class.pi-check]="q.estado === 'Recibido'"
                [class.pi-times]="q.estado === 'Pendiente'"
                [class.pi-minus]="q.estado === 'No aplica'"
                [class.text-gx-muted]="q.estado !== 'Recibido'"
                aria-hidden="true"
              ></i>
              <span class="min-w-0 flex-1" [class.text-gx-muted]="q.estado === 'No aplica'">{{ q.requisito }}</span>
              @if (x.editable) {
                <p-select
                  class="no-print w-32"
                  size="small"
                  appendTo="body"
                  [options]="opciones"
                  optionLabel="label"
                  optionValue="value"
                  [ngModel]="q.estado"
                  (ngModelChange)="marcar(q.requisito, $event)"
                  [ariaLabel]="q.requisito"
                />
              } @else {
                <span class="text-xs whitespace-nowrap" [class.font-semibold]="q.estado === 'Pendiente'">{{ etiqueta[q.estado] }}</span>
              }
            </li>
          }
        </ul>
      } @else if (error()) {
        <p class="text-gx-muted mt-3 text-sm">{{ error() }}</p>
      }
    </div>
  `,
})
export class RequisitosComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly empleadoId = input.required<number>();
  /** Si ya vinieron (el kardex los trae), no se vuelven a pedir. */
  readonly inicial = input<Requisitos | null>(null);

  readonly r = signal<Requisitos | null>(null);
  readonly error = signal('');
  readonly etiqueta = ETIQUETA;
  readonly opciones = (Object.keys(ETIQUETA) as Estado[]).map((value) => ({ label: ETIQUETA[value], value }));

  async ngOnInit(): Promise<void> {
    const ya = this.inicial();
    if (ya) {
      this.r.set(ya);
      return;
    }
    try {
      this.r.set(await this.api.get<Requisitos>(`/empleados/${this.empleadoId()}/requisitos`));
    } catch (e) {
      this.error.set(mensaje(e) ?? 'No se pudieron leer los documentos');
    }
  }

  async marcar(requisito: string, estado: Estado): Promise<void> {
    try {
      this.r.set(await this.api.put<Requisitos>(`/empleados/${this.empleadoId()}/requisitos`, { requisito, estado }));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: mensaje(e) });
    }
  }
}

function mensaje(e: unknown): string | undefined {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
}
