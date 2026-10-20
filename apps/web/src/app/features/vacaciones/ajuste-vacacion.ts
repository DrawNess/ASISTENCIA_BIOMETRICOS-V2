import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../core/api.service';
import {
  DOCUMENTOS,
  TIPO_AJUSTE,
  dias,
  fechaCorta,
  type DetalleVacacionDto,
  type DocumentoVacacion,
  type TipoAjuste,
} from './vacaciones-modelo';

/**
 * "Registrar sin fechas" (ADR-060): lo que RR.HH. anota del kardex sin fechas exactas (crónica
 * laboral, saldo inicial, correcciones, pagados al retiro), con su documento. Lo abren el detalle
 * de vacaciones de una persona y el directorio de Empleados (2026-10-20); el padre llama a
 * `abrir(gestion)` y recarga cuando sale `guardado`.
 */
@Component({
  selector: 'app-ajuste-vacacion',
  imports: [FormsModule, ButtonModule, DialogModule, SelectModule, InputTextModule, TextareaModule],
  template: `
    <p-dialog
      header="Registrar sin fechas"
      styleClass="vc-dialogo"
      [visible]="visible()"
      (visibleChange)="visible.set($event)"
      [modal]="true"
      [style]="{ width: '36rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      <div class="flex flex-col gap-4">
        <p class="text-gx-muted m-0 text-sm">
          Para lo que no tiene fechas, como "según crónica laboral". Si sabe las fechas, mejor "Registrar vacación": cuenta
          los días hábiles y la reincorporación solo.
        </p>
        <label class="vc-campo">
          <span>Qué se registra</span>
          <p-select
            appendTo="body"
            [options]="tiposAjuste"
            optionLabel="label"
            optionValue="value"
            [ngModel]="tipo()"
            (ngModelChange)="tipo.set($event)"
            styleClass="w-full"
          />
        </label>

        <label class="vc-campo">
          <span>Gestión</span>
          <p-select
            appendTo="body"
            [options]="opcionesGestion()"
            optionLabel="label"
            optionValue="value"
            [ngModel]="gestion()"
            (ngModelChange)="gestion.set($event)"
            styleClass="w-full"
          />
        </label>

        <div class="grid gap-3 sm:grid-cols-[9rem_1fr]">
          <label class="vc-campo">
            <span>Días hábiles</span>
            <input
              type="number"
              min="0.5"
              step="0.5"
              pInputText
              [ngModel]="cantidad()"
              (ngModelChange)="cantidad.set($event === '' ? null : +$event)"
            />
          </label>
          <div class="text-gx-muted self-end pb-2 text-sm">
            @if (cantidad(); as n) {
              {{ resta() ? 'Descuenta' : 'Suma' }} <b class="text-gx-ink">{{ dias(n) }}</b> días · el saldo pasa de
              <b class="text-gx-ink">{{ dias(saldoActual()) }}</b> a
              <b [class.text-gx-danger]="saldoDespues() < 0" class="text-gx-ink">{{ dias(saldoDespues()) }}</b>
            } @else {
              Los días van en positivo; el tipo decide si suman o descuentan.
            }
          </div>
        </div>

        <label class="vc-campo">
          <span>Documento de autorización</span>
          <p-select
            appendTo="body"
            [options]="documentos"
            optionLabel="label"
            optionValue="value"
            [showClear]="true"
            placeholder="Sin documento"
            [ngModel]="documento()"
            (ngModelChange)="documento.set($event)"
            styleClass="w-full"
          />
        </label>

        <label class="vc-campo">
          <span>Detalle (obligatorio, sale en el kardex)</span>
          <textarea
            pTextarea
            rows="3"
            class="w-full"
            placeholder="Ej: según crónica laboral de 30/05/2025"
            [ngModel]="motivo()"
            (ngModelChange)="motivo.set($event)"
          ></textarea>
        </label>
      </div>
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="visible.set(false)" />
        <p-button
          label="Guardar"
          icon="pi pi-check"
          [disabled]="!cantidad() || cantidad()! <= 0 || motivo().trim().length < 3 || guardando()"
          [loading]="guardando()"
          (onClick)="guardar()"
        />
      </ng-template>
    </p-dialog>
  `,
})
export class AjusteVacacion {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly empleadoId = input.required<number>();
  /** El detalle de la persona (para las gestiones y el saldo); null mientras carga. */
  readonly datos = input.required<DetalleVacacionDto | null>();
  readonly guardado = output<void>();

  readonly visible = signal(false);
  readonly guardando = signal(false);
  readonly tipo = signal<TipoAjuste>('tomada_previa');
  readonly gestion = signal<number | null>(null);
  readonly cantidad = signal<number | null>(null);
  readonly motivo = signal('');
  readonly documento = signal<DocumentoVacacion | null>('cronica');

  readonly tiposAjuste = TIPO_AJUSTE;
  readonly documentos = DOCUMENTOS.filter((x) => x.value !== 'colectiva');
  readonly dias = dias;

  /** Si el tipo elegido descuenta o suma, para decirlo antes de guardar. */
  readonly resta = computed(() => TIPO_AJUSTE.find((t) => t.value === this.tipo())?.resta ?? true);

  /** Las gestiones del kardex, con sus fechas exactas, para elegir dónde va. */
  readonly opcionesGestion = computed(() =>
    (this.datos()?.libro.filas ?? []).map((f) => ({
      value: f.numero,
      label: `${f.numero}. ${fechaCorta(f.desde)} al ${fechaCorta(f.hasta)}${f.enCurso ? ' (en curso)' : ''}`,
    })),
  );

  readonly saldoActual = computed(() => this.datos()?.resumen.saldoConDuodecimas ?? 0);
  readonly saldoDespues = computed(() => {
    const n = this.cantidad() ?? 0;
    return Math.round((this.saldoActual() + (this.resta() ? -n : n)) * 100) / 100;
  });

  /** Abre el registro; sin gestión elegida, propone la primera (donde suele ir lo histórico). */
  abrir(numero: number | null = null): void {
    this.tipo.set('tomada_previa');
    this.gestion.set(numero ?? this.datos()?.libro.filas[0]?.numero ?? null);
    this.cantidad.set(null);
    this.motivo.set('');
    this.documento.set('cronica');
    this.visible.set(true);
  }

  async guardar(): Promise<void> {
    const n = this.cantidad();
    if (!n || n <= 0 || this.motivo().trim().length < 3) return;
    this.guardando.set(true);
    try {
      await this.api.post(`/vacaciones/${this.empleadoId()}/ajustes`, {
        gestion: this.gestion(),
        dias: n,
        tipo: this.tipo(),
        motivo: this.motivo().trim(),
        documento: this.documento(),
      });
      this.toast.add({ severity: 'success', summary: 'Registrado' });
      this.visible.set(false);
      this.guardado.emit();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo guardar' });
    } finally {
      this.guardando.set(false);
    }
  }
}
