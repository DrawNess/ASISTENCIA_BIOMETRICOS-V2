import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiService } from '../../core/api.service';

interface Finiquito {
  visible: true;
  fecha: string;
  fechaIngreso: string;
  antiguedad: { anios: number; meses: number; dias: number; texto: string };
  sueldo: number;
  origen: 'erp' | 'app';
  base: 'boletas' | 'actual';
  conceptos: Array<{ clave: string; nombre: string; detalle: string; monto: number }>;
  total: number;
  tope: number;
  deuda: number;
  disponible: number;
  avisosTexto: string[];
}

type Respuesta = Finiquito | { visible: false; motivo: string };

/**
 * Finiquito estimado (fase 7, ADR-058): lo que la empresa le pagaria si
 * renuncia hoy, y el tope de lo que puede deber en adelantos y prestamos.
 * Lo ve solo el admin: en el kardex de cada persona y en su propio perfil
 * (ADR-082). Los calculos los tiene que validar contabilidad.
 */
@Component({
  selector: 'app-finiquito',
  imports: [DatePipe],
  // Sin nada que mostrar no ocupa lugar.
  host: { '[style.display]': "hayAlgo() ? 'block' : 'none'" },
  template: `
    @if (f(); as f) {
      @if (f.visible) {
        <div class="gx-card">
          <h2 class="flex flex-wrap items-baseline gap-x-2">
            Finiquito estimado
            <span class="text-gx-muted text-xs font-normal">si renunciara hoy, {{ f.fecha | date: 'dd/MM/yyyy' }}</span>
          </h2>
          <div class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div>
              <div class="text-gx-muted text-xs font-semibold">Tiempo de servicio</div>
              <div class="font-semibold">{{ f.antiguedad.texto }}</div>
              <div class="text-gx-muted text-xs">desde el {{ f.fechaIngreso | date: 'dd/MM/yyyy' }}</div>
            </div>
            <div>
              <div class="text-gx-muted text-xs font-semibold">Sueldo de base</div>
              <div class="font-semibold">{{ f.sueldo ? bs(f.sueldo) : '—' }}</div>
              <div class="text-gx-muted text-xs">{{ f.origen === 'app' ? 'de la ficha' : f.base === 'boletas' ? 'promedio de las 3 últimas boletas, del ERP' : 'total ganado, del ERP' }}</div>
            </div>
          </div>
          <table class="mt-4 w-full text-sm">
            <tbody>
              @for (c of f.conceptos; track c.clave) {
                <tr class="border-gx-border-soft border-b align-top">
                  <td class="py-1.5 pr-3">
                    <div class="font-semibold">{{ c.nombre }}</div>
                    <div class="text-gx-muted text-xs">{{ c.detalle }}</div>
                  </td>
                  <td class="py-1.5 text-right whitespace-nowrap" [class.text-gx-danger]="c.monto < 0">{{ bs(c.monto) }}</td>
                </tr>
              }
            </tbody>
          </table>
          <div class="border-gx-border-soft mt-3 flex items-center justify-between border-t pt-3">
            <span class="text-sm font-semibold">Total estimado</span>
            <span class="text-lg font-bold">{{ bs(f.total) }}</span>
          </div>
          <div class="bg-gx-surface-soft border-gx-border-soft mt-3 grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-3">
            <div>
              <div class="text-gx-muted text-xs font-semibold">Tope de deuda</div>
              <div class="font-semibold">{{ bs(f.tope) }}</div>
              <div class="text-gx-muted text-xs">el menor entre 3 sueldos y el finiquito</div>
            </div>
            <div>
              <div class="text-gx-muted text-xs font-semibold">Debe hoy</div>
              <div class="font-semibold">{{ bs(f.deuda) }}</div>
              <div class="text-gx-muted text-xs">adelantos sin descontar</div>
            </div>
            <div>
              <div class="text-gx-muted text-xs font-semibold">Puede pedir</div>
              <div class="font-semibold">{{ bs(f.disponible) }}</div>
            </div>
          </div>
          @if (f.avisosTexto.length) {
            <ul class="text-gx-muted mt-3 list-disc pl-5 text-xs">
              @for (a of f.avisosTexto; track a) {
                <li>{{ a }}</li>
              }
            </ul>
          }
          <p class="text-gx-muted mt-2 text-xs">
            Es un estimado para el tope de adelantos y préstamos, no un documento oficial. El desahucio no entra: solo va en
            un despido. Los cálculos los tiene que validar contabilidad.
          </p>
        </div>
      } @else if (admin()) {
        <div class="gx-card text-gx-muted text-sm">Finiquito estimado: {{ f.motivo }}.</div>
      }
    } @else if (error()) {
      <div class="gx-card text-gx-muted text-sm">Finiquito estimado: {{ error() }}</div>
    }
  `,
})
export class FiniquitoComponent implements OnInit {
  private readonly api = inject(ApiService);

  /** null = el de quien mira (Mi perfil). */
  readonly empleadoId = input<number | null>(null);
  /** El admin, en el kardex: si no se puede calcular, igual ve el motivo. */
  readonly admin = input(false);

  readonly f = signal<Respuesta | null>(null);
  readonly error = signal('');
  readonly hayAlgo = computed(() => !!this.error() || this.admin() || this.f()?.visible === true);

  async ngOnInit(): Promise<void> {
    const id = this.empleadoId();
    try {
      this.f.set(await this.api.get<Respuesta>(id ? `/empleados/${id}/finiquito` : '/mi-ficha/finiquito'));
    } catch (e) {
      this.error.set(mensaje(e) ?? 'no se pudo calcular (¿el ERP responde?)');
    }
  }


  bs(n: number): string {
    return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

function mensaje(e: unknown): string | undefined {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
}
