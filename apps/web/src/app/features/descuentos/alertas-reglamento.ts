import { Component, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import type { AlertaReglamento, Persona } from './descuentos-modelo';
import { diasTexto } from './descuentos-modelo';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function lista(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

/**
 * Omision de marca y reincidencia en atrasos (2026-11-18): una alerta con lo que diria el
 * reglamento. Con el ERP, RR.HH. la resuelve alla; sin el, elige aca si la descuenta (por
 * defecto, no). Nunca se descuenta sola.
 */
@Component({
  selector: 'app-alertas-reglamento',
  template: `
    @for (a of alertas(); track a.tipo) {
      <div class="ar-alerta">
        <p>
          <b>{{ a.titulo }}:</b> {{ a.detalle }}
          @if (a.alerta.escalon; as e) {
            Según el reglamento,
            {{ e.destitucion ? 'es causal de destitución con proceso interno' : diasTexto(e.dias) + (e.dias === 1 ? ' día' : ' días') + ' de sanción' }}{{ e.articulo ? ' (' + e.articulo + ')' : '' }}.
          } @else {
            Todavía no llega a un tramo del reglamento.
          }
        </p>
        @if (a.alerta.escalon; as e) {
          @if (a.alerta.resuelveElErp) {
            <p class="ar-gris">RR.HH. la resuelve en el ERP (Nómina › Descuentos del mes). Aquí no se descuenta.</p>
          } @else if (e.destitucion) {
            <p class="ar-gris">No se descuenta: va por proceso interno.</p>
          } @else {
            <div class="ar-botones" role="group" [attr.aria-label]="'¿Descontar la ' + a.titulo.toLowerCase() + '?'">
              <button type="button" class="ar-btn" [class.ar-elegido]="!a.alerta.descontada" [disabled]="guardando()" (click)="decidir(a.tipo, false)">No descontar</button>
              <button type="button" class="ar-btn" [class.ar-elegido]="a.alerta.descontada" [disabled]="guardando()" (click)="decidir(a.tipo, true)">
                Descontar {{ diasTexto(e.dias) }} {{ e.dias === 1 ? 'día' : 'días' }}
              </button>
            </div>
          }
        }
      </div>
    }
  `,
  styles: `
    .ar-alerta {
      margin: 10px 0 0;
      padding: 12px 14px;
      border-radius: 12px;
      background: #fff6e8;
      border: 1px solid #f3d6a6;
      font-size: 0.875rem;
      color: #4a3a1c;
    }
    .ar-alerta p {
      margin: 0;
    }
    .ar-gris {
      margin-top: 6px !important;
      color: #6b6b72;
    }
    .ar-botones {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }
    .ar-btn {
      padding: 6px 14px;
      border-radius: 10px;
      border: 1px solid #d9c5a0;
      background: #ffffff;
      font-weight: 700;
      color: #4a3a1c;
      cursor: pointer;
    }
    .ar-btn.ar-elegido {
      background: #0049b2;
      border-color: #0049b2;
      color: #ffffff;
    }
    .ar-btn:disabled {
      opacity: 0.6;
      cursor: default;
    }
  `,
})
export class AlertasReglamento {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly persona = input.required<Persona>();
  readonly mes = input.required<string>();
  readonly cambio = output<void>();
  readonly guardando = signal(false);
  readonly diasTexto = diasTexto;

  alertas(): Array<{ tipo: 'omisiones' | 'reincidencia'; titulo: string; detalle: string; alerta: AlertaReglamento }> {
    const p = this.persona();
    const r: Array<{ tipo: 'omisiones' | 'reincidencia'; titulo: string; detalle: string; alerta: AlertaReglamento }> = [];
    const om = p.omisiones;
    if (om?.cuentan.length) {
      const fechas = om.cuentan.map((f) => `${Number(f.slice(8, 10))}/${f.slice(5, 7)}`);
      r.push({
        tipo: 'omisiones',
        titulo: 'Omisión de marca',
        detalle: `${om.cuentan.length} ${om.cuentan.length === 1 ? 'día' : 'días'} con alguna marca faltante (${lista(fechas)}).`,
        alerta: om,
      });
    }
    const re = p.reincidencia;
    if (re?.cuentan.length && re.escalon) {
      const meses = re.cuentan.map((m) => MESES[Number(m.slice(5, 7)) - 1] ?? m);
      r.push({
        tipo: 'reincidencia',
        titulo: 'Atrasos repetidos',
        detalle: `pasó de 120 minutos de atraso en ${re.cuentan.length} meses del año (${lista(meses)}).`,
        alerta: re,
      });
    }
    return r;
  }

  async decidir(tipo: 'omisiones' | 'reincidencia', descontar: boolean): Promise<void> {
    this.guardando.set(true);
    try {
      await this.api.put(`/descuentos/${this.mes()}/${this.persona().empleadoId}/alerta`, { tipo, descontar });
      this.toast.add({ severity: 'success', summary: descontar ? 'Se descuenta' : 'No se descuenta' });
      this.cambio.emit();
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : (e as Error).message;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: String(m), life: 8000 });
    } finally {
      this.guardando.set(false);
    }
  }
}
