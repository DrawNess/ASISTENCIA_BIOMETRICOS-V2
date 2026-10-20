import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { mesLargo } from '../permisos/permiso-vista';
import { TIPO_DIA, bs, diasTexto, fechaCorta, type Persona } from './descuentos-modelo';

/**
 * "Ajustar la sanción" (ADR-061), el mismo diálogo en Descuentos y en la pestaña Descuentos de la
 * persona (2026-10-20, "arregla el modal"): lo calculado y lo que queda, concepto por concepto, con
 * la diferencia y el monto (para quien ve sueldos), los días que lo explican, el ajuste vigente y
 * el motivo que queda en la auditoría. `PUT /descuentos/:mes/:empleadoId`; "Volver a lo calculado"
 * manda null en los dos conceptos.
 */
@Component({
  selector: 'app-ajuste-sancion',
  imports: [FormsModule, ButtonModule, DialogModule, InputNumberModule, InputTextModule],
  template: `
    <p-dialog
      styleClass="vc-dialogo as-dialogo"
      [visible]="persona() !== null"
      (visibleChange)="!$event && cerrar()"
      [modal]="true"
      [showHeader]="false"
      [style]="{ width: '44rem', maxWidth: '96vw' }"
      [draggable]="false"
    >
      @if (persona(); as p) {
        <div class="as-cab">
          <div>
            <h2>Ajustar la sanción</h2>
            <p>{{ nombre(p) }} · {{ titulo() }}</p>
          </div>
          <button type="button" class="as-cerrar" aria-label="Cerrar" (click)="cerrar()"><i class="pi pi-times"></i></button>
        </div>

        <p class="as-explica">
          La app calcula los días por el reloj (artículo 45). Si hubo una ausencia en el puesto, un permiso en papel o un error
          del equipo, aquí RR.HH. deja los días que corresponden y por qué. Lo que se guarde es lo que viaja a la planilla.
        </p>

        <div class="as-conceptos">
          <div class="as-concepto">
            <div class="as-concepto-cab">
              <h3>Atrasos</h3>
              <span>{{ p.sancion.minutosAtraso ? p.sancion.minutosAtraso + ' min en ' + p.sancion.diasConAtraso + (p.sancion.diasConAtraso === 1 ? ' día' : ' días') : 'sin atrasos' }}</span>
            </div>
            <div class="as-fila">
              <span>Calculado</span>
              <b>{{ dias(p.atrasos.calculados) }} {{ p.atrasos.calculados === 1 ? 'día' : 'días' }}</b>
            </div>
            <label class="as-fila as-fila-input">
              <span>Queda en</span>
              <p-inputnumber [ngModel]="diasAtrasos()" (ngModelChange)="diasAtrasos.set($event ?? 0)" [min]="0" [max]="31" [step]="0.5" [minFractionDigits]="0" [maxFractionDigits]="1" locale="es-BO" [showButtons]="true" suffix=" días" inputStyleClass="as-input" />
            </label>
            <div class="as-dif" [class.as-dif-menos]="diasAtrasos() < p.atrasos.calculados" [class.as-dif-mas]="diasAtrasos() > p.atrasos.calculados">
              {{ diferencia(diasAtrasos(), p.atrasos.calculados) }}
            </div>
          </div>
          <div class="as-concepto">
            <div class="as-concepto-cab">
              <h3>Inasistencias</h3>
              <span>{{ faltasTexto(p) }}</span>
            </div>
            <div class="as-fila">
              <span>Calculado</span>
              <b>{{ dias(p.inasistencias.calculados) }} {{ p.inasistencias.calculados === 1 ? 'día' : 'días' }}</b>
            </div>
            <label class="as-fila as-fila-input">
              <span>Queda en</span>
              <p-inputnumber [ngModel]="diasInasistencias()" (ngModelChange)="diasInasistencias.set($event ?? 0)" [min]="0" [max]="31" [step]="0.5" [minFractionDigits]="0" [maxFractionDigits]="1" locale="es-BO" [showButtons]="true" suffix=" días" inputStyleClass="as-input" />
            </label>
            <div class="as-dif" [class.as-dif-menos]="diasInasistencias() < p.inasistencias.calculados" [class.as-dif-mas]="diasInasistencias() > p.inasistencias.calculados">
              {{ diferencia(diasInasistencias(), p.inasistencias.calculados) }}
            </div>
          </div>
        </div>

        <div class="as-total">
          <span>Se descuenta</span>
          <b>
            {{ dias(p.atrasos.calculados + p.inasistencias.calculados) }}
            <i class="pi pi-arrow-right"></i>
            {{ dias(total()) }} {{ total() === 1 ? 'día' : 'días' }}
          </b>
          @if (conMontos() && p.montos; as m) {
            <small>{{ bs(total() * valorDia(p)) }} de un sueldo de {{ bs(m.sueldo) }} · el día vale {{ bs(valorDia(p)) }}</small>
          }
        </div>

        @if (p.sancion.dias.length) {
          <div class="as-dias">
            <h3>Los días que lo explican</h3>
            <ul>
              @for (x of p.sancion.dias; track x.fecha) {
                <li [class.as-dia-revisar]="x.tipo === 'revisar' || x.tipo === 'sin_datos'">
                  <b>{{ fechaCorta(x.fecha) }}</b>
                  <span>{{ tipoDia[x.tipo] }}</span>
                  @if (x.minutos) {
                    <small>{{ x.minutos }} min</small>
                  }
                </li>
              }
            </ul>
            @if (p.sancion.paraRevisar) {
              <p class="as-nota">Los días "para revisar" no se descuentan solos: si corresponde, súmalos aquí.</p>
            }
          </div>
        }

        @if (conAjuste(p)) {
          <p class="as-vigente"><i class="pi pi-pencil"></i> Ajuste vigente: <b>{{ p.motivoAjuste }}</b> ({{ dias(p.atrasos.final) }} por atrasos y {{ dias(p.inasistencias.final) }} por inasistencias).</p>
        }

        <label class="vc-campo as-motivo">
          <span>Motivo (obligatorio, queda en la auditoría)</span>
          <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" placeholder="Ej: ausencia en el puesto el 14/10, memorándum 032" (keydown.enter)="guardar()" />
          @if (motivo().trim().length > 0 && motivo().trim().length < 3) {
            <small class="as-error">Escribe por qué cambia (al menos 3 letras).</small>
          }
        </label>
      }
      <ng-template #footer>
        @if (persona(); as p) {
          <p-button label="Cancelar" severity="secondary" [text]="true" [disabled]="trabajando()" (onClick)="cerrar()" />
          @if (conAjuste(p)) {
            <p-button label="Volver a lo calculado" icon="pi pi-undo" [outlined]="true" [disabled]="trabajando()" (onClick)="guardar(true)" />
          }
          <p-button label="Guardar el ajuste" icon="pi pi-check" [disabled]="!puedeGuardar()" [loading]="trabajando()" (onClick)="guardar()" />
        }
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .as-cab { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-top: 4px; }
    .as-cab h2 { margin: 0; font-size: 19px; font-weight: 800; color: #00123c; }
    .as-cab p { margin: 2px 0 0; font-size: 13px; color: #6e6d73; }
    .as-cerrar { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 50%; background: transparent; color: #6e6d73; cursor: pointer; }
    .as-cerrar:hover { background: #eef1f6; }
    .as-explica { margin: 12px 0 14px; font-size: 13px; line-height: 1.45; color: #6e6d73; }
    .as-conceptos { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    @media (max-width: 640px) { .as-conceptos { grid-template-columns: minmax(0, 1fr); } }
    .as-concepto { padding: 12px 14px; border: 1px solid #eae8e3; border-radius: 12px; background: #fbfbfa; }
    .as-concepto-cab { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 10px; margin-bottom: 8px; }
    .as-concepto-cab h3 { margin: 0; font-size: 13px; font-weight: 800; letter-spacing: 0.02em; text-transform: uppercase; color: #0b4db5; }
    .as-concepto-cab span { font-size: 12px; color: #6e6d73; }
    .as-fila { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 0; font-size: 13.5px; }
    .as-fila > span { color: #6e6d73; font-weight: 600; }
    .as-fila b { font-weight: 800; font-variant-numeric: tabular-nums; }
    .as-fila-input { border-top: 1px solid #f0eee9; }
    :host ::ng-deep .as-input { width: 9.5rem; text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; }
    .as-dif { min-height: 18px; margin-top: 2px; font-size: 12px; font-weight: 700; text-align: right; color: #8c8b91; }
    .as-dif-menos { color: #2e7d32; }
    .as-dif-mas { color: #b3261e; }
    .as-total { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; margin: 14px 0 0; padding: 12px 14px; border-radius: 12px; background: #edf3ff; }
    .as-total > span { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #3f63a8; }
    .as-total b { display: inline-flex; align-items: center; gap: 8px; font-size: 18px; font-weight: 900; font-variant-numeric: tabular-nums; color: #00123c; }
    .as-total b .pi { font-size: 12px; color: #3f63a8; }
    .as-total small { flex-basis: 100%; font-size: 12px; color: #3f63a8; }
    .as-dias { margin-top: 14px; }
    .as-dias h3 { margin: 0 0 6px; font-size: 12px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #6e6d73; }
    .as-dias ul { max-height: 150px; margin: 0; padding: 0; overflow: auto; list-style: none; border: 1px solid #f0eee9; border-radius: 10px; }
    .as-dias li { display: flex; align-items: baseline; gap: 10px; padding: 6px 12px; border-bottom: 1px solid #f0eee9; font-size: 13px; }
    .as-dias li:last-child { border-bottom: 0; }
    .as-dias li b { font-variant-numeric: tabular-nums; }
    .as-dias li span { flex: 1; min-width: 0; color: #25262b; }
    .as-dias li small { color: #6e6d73; font-variant-numeric: tabular-nums; }
    .as-dia-revisar span { color: #a34a00; }
    .as-nota { margin: 6px 0 0; font-size: 12px; color: #6e6d73; }
    .as-vigente { margin: 12px 0 0; padding: 8px 12px; border-radius: 10px; background: #fff1bf; font-size: 12.5px; color: #7a5600; }
    .as-vigente .pi { margin-right: 4px; font-size: 11px; }
    .as-motivo { margin-top: 14px; }
    .as-error { font-size: 12px; color: #b3261e; }
  `,
})
export class AjusteSancion {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  /** El mes que se ajusta ("2026-10"). */
  readonly mes = input.required<string>();
  /** El admin ve los montos (salen del sueldo). */
  readonly conMontos = input(false);
  readonly guardado = output<void>();

  readonly persona = signal<Persona | null>(null);
  readonly diasAtrasos = signal(0);
  readonly diasInasistencias = signal(0);
  readonly motivo = signal('');
  readonly trabajando = signal(false);

  readonly tipoDia = TIPO_DIA;
  readonly dias = diasTexto;
  readonly bs = bs;
  readonly fechaCorta = fechaCorta;

  readonly titulo = computed(() => {
    const [a, m] = this.mes().split('-').map(Number);
    return mesLargo(a!, m! - 1);
  });
  readonly total = computed(() => Math.round((this.diasAtrasos() + this.diasInasistencias()) * 10) / 10);
  /** Se guarda con motivo y si algo cambia respecto de lo que hoy queda. */
  readonly puedeGuardar = computed(() => {
    const p = this.persona();
    if (!p || this.trabajando() || this.motivo().trim().length < 3) return false;
    return this.diasAtrasos() !== p.atrasos.final || this.diasInasistencias() !== p.inasistencias.final || this.motivo().trim() !== (p.motivoAjuste ?? '');
  });

  abrir(p: Persona): void {
    this.diasAtrasos.set(p.atrasos.final);
    this.diasInasistencias.set(p.inasistencias.final);
    this.motivo.set(p.motivoAjuste ?? '');
    this.persona.set(p);
  }

  cerrar(): void {
    if (!this.trabajando()) this.persona.set(null);
  }

  conAjuste(p: Persona): boolean {
    return p.atrasos.ajuste !== null || p.inasistencias.ajuste !== null;
  }

  /** "Alejandro.Larrea" → "Alejandro Larrea". */
  nombre(p: Persona): string {
    return p.nombre
      .replace(/[._]+/g, ' ')
      .split(/\s+/)
      .map((x) => (x === x.toUpperCase() ? x.charAt(0) + x.slice(1).toLocaleLowerCase('es') : x))
      .join(' ');
  }

  /** "2 faltas + 1 medio día" o "sin faltas". */
  faltasTexto(p: Persona): string {
    const s = p.sancion;
    if (!s.inasistenciasDia && !s.inasistenciasMedioDia) return 'sin faltas';
    const partes = [];
    if (s.inasistenciasDia) partes.push(`${s.inasistenciasDia} ${s.inasistenciasDia === 1 ? 'falta' : 'faltas'}`);
    if (s.inasistenciasMedioDia) partes.push(`${s.inasistenciasMedioDia} ${s.inasistenciasMedioDia === 1 ? 'medio día' : 'medios días'}`);
    return partes.join(' + ');
  }

  /** "−0,5 día respecto de lo calculado", "igual a lo calculado". */
  diferencia(queda: number, calculado: number): string {
    const d = Math.round((queda - calculado) * 10) / 10;
    if (d === 0) return 'igual a lo calculado';
    return `${d > 0 ? '+' : '−'}${diasTexto(Math.abs(d))} ${Math.abs(d) === 1 ? 'día' : 'días'} respecto de lo calculado`;
  }

  /** El valor del día con el que se calcularon los montos (el del ERP o el sueldo / 30, ADR-068). */
  valorDia(p: Persona): number {
    const m = p.montos;
    if (!m) return 0;
    const final = p.atrasos.final + p.inasistencias.final;
    return final > 0 ? (m.atrasos + m.inasistencias) / final : m.sueldo / 30;
  }

  async guardar(volverAlCalculo = false): Promise<void> {
    const p = this.persona();
    if (!p || this.trabajando()) return;
    if (!volverAlCalculo && this.motivo().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Escribe por qué cambia' });
      return;
    }
    this.trabajando.set(true);
    try {
      await this.api.put(`/descuentos/${this.mes()}/${p.empleadoId}`, {
        diasAtrasos: volverAlCalculo ? null : this.diasAtrasos(),
        diasInasistencias: volverAlCalculo ? null : this.diasInasistencias(),
        motivo: volverAlCalculo ? (this.motivo().trim() || 'Vuelve a lo calculado') : this.motivo().trim(),
      });
      this.persona.set(null);
      this.toast.add({ severity: 'success', summary: volverAlCalculo ? 'Vuelve a lo calculado' : 'Ajuste guardado', detail: this.nombre(p) });
      this.guardado.emit();
    } catch (e) {
      const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: detalle });
    } finally {
      this.trabajando.set(false);
    }
  }
}
