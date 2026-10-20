import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../core/api.service';
import { DOCUMENTOS, dias, fechaCorta, type DocumentoVacacion, type PreviaDto } from './vacaciones-modelo';

type TipoVacacion = 'vacacion' | 'a_cuenta_vacacion';

/**
 * "Registrar vacación" desde la ficha de la persona (2026-10-20, ADR-079): RR.HH. anota una
 * vacación con fechas que ya se tomó o ya autorizó en papel, sin pasar por Solicitudes (eso es para
 * la gente). La API la crea ya aprobada, con su documento (ADR-060); la previa cuenta los días
 * hábiles y avisa lo que diría el saldo, pero no frena: es un hecho.
 */
@Component({
  selector: 'app-registrar-vacacion',
  imports: [FormsModule, ButtonModule, CheckboxModule, DialogModule, InputTextModule, SelectModule, TextareaModule],
  template: `
    <p-dialog
      header="Registrar vacación"
      styleClass="vc-dialogo"
      [visible]="visible()"
      (visibleChange)="visible.set($event)"
      [modal]="true"
      [style]="{ width: '38rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      <div class="flex flex-col gap-4">
        <p class="text-gx-muted m-0 text-sm">
          Una vacación que ya se tomó o que ya se autorizó en papel. Queda aprobada con su documento, cuenta los días
          hábiles con el horario de la persona y descuenta del saldo.
        </p>

        <div class="grid gap-3 sm:grid-cols-2">
          <label class="vc-campo">
            <span>Desde</span>
            <input type="date" pInputText [ngModel]="desde()" (ngModelChange)="desde.set($event); cambioFechas()" />
          </label>
          <label class="vc-campo">
            <span>Hasta</span>
            <input type="date" pInputText [min]="desde()" [ngModel]="hasta()" (ngModelChange)="hasta.set($event); cambioFechas()" />
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
          <label class="flex items-center gap-2 text-sm">
            <p-checkbox [binary]="true" inputId="rvMedio" [ngModel]="medioDia()" (ngModelChange)="medioDia.set($event); cambioFechas()" />
            <span>Medio día (vuelve por la tarde)</span>
          </label>
          <label class="flex items-center gap-2 text-sm">
            <p-checkbox [binary]="true" inputId="rvCuenta" [ngModel]="tipo() === 'a_cuenta_vacacion'" (ngModelChange)="tipo.set($event ? 'a_cuenta_vacacion' : 'vacacion'); cambioFechas()" />
            <span>A cuenta de vacación (adelanto)</span>
          </label>
        </div>

        <div class="text-gx-muted text-sm">
          @if (calculando()) {
            Contando los días hábiles…
          } @else if (previa(); as p) {
            @if (p.aplica) {
              <b class="text-gx-ink">{{ dias(p.dias ?? 0) }}</b> {{ (p.dias ?? 0) === 1 ? 'día hábil' : 'días hábiles' }}
              @if (p.saldoActual !== undefined && p.saldoDespues !== undefined) {
                · el saldo pasa de <b class="text-gx-ink">{{ dias(p.saldoActual) }}</b> a
                <b class="text-gx-ink" [class.text-gx-danger]="p.saldoDespues < 0">{{ dias(p.saldoDespues) }}</b>
              }
              @for (a of avisos(); track a) {
                <span class="block mt-1">{{ a }}</span>
              }
              @if ((p.dias ?? 0) === 0) {
                <span class="text-gx-danger block mt-1">Entre esas fechas no hay días hábiles para esta persona.</span>
              }
            }
          } @else if (desde()) {
            Elige hasta cuándo.
          } @else {
            Elige las fechas: los días hábiles se cuentan solos.
          }
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <label class="vc-campo">
            <span>Documento de autorización</span>
            <p-select appendTo="body" [options]="documentos" optionLabel="label" optionValue="value" [showClear]="true" placeholder="Sin documento" [ngModel]="documento()" (ngModelChange)="documento.set($event)" styleClass="w-full" />
          </label>
          <label class="vc-campo">
            <span>Número o fecha del documento</span>
            <input pInputText maxlength="200" placeholder="Ej: formulario 032 del 12/03" [ngModel]="documentoDetalle()" (ngModelChange)="documentoDetalle.set($event)" />
          </label>
        </div>

        <label class="vc-campo">
          <span>Detalle (obligatorio, sale en el kardex)</span>
          <textarea pTextarea rows="2" class="w-full" placeholder="Ej: vacación anual autorizada por su jefe" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
        </label>
      </div>
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="visible.set(false)" />
        <p-button label="Registrar" icon="pi pi-check" [disabled]="bloqueada() || guardando()" [loading]="guardando()" (onClick)="guardar()" />
      </ng-template>
    </p-dialog>
  `,
})
export class RegistrarVacacion {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly empleadoId = input.required<number>();
  readonly guardado = output<void>();

  readonly visible = signal(false);
  readonly guardando = signal(false);
  readonly calculando = signal(false);
  readonly tipo = signal<TipoVacacion>('vacacion');
  readonly desde = signal('');
  readonly hasta = signal('');
  readonly medioDia = signal(false);
  readonly documento = signal<DocumentoVacacion | null>('formulario');
  readonly documentoDetalle = signal('');
  readonly motivo = signal('');
  readonly previa = signal<PreviaDto | null>(null);

  readonly documentos = DOCUMENTOS.filter((x) => x.value !== 'colectiva');
  readonly dias = dias;
  readonly fechaCorta = fechaCorta;

  /** Lo que diría la previa a quien pide (saldo, fraccionamiento) queda como aviso: un registro no se frena. */
  readonly avisos = computed(() => {
    const p = this.previa();
    return [...(p?.bloqueos ?? []), ...(p?.avisos ?? []), ...(p?.solapamientos ?? [])];
  });

  readonly bloqueada = computed(() => {
    const d = this.desde();
    const h = this.hasta();
    if (!d || !h || h < d || this.motivo().trim().length < 3) return true;
    const p = this.previa();
    return !!p?.aplica && (p.dias ?? 0) === 0;
  });

  abrir(): void {
    this.tipo.set('vacacion');
    this.desde.set('');
    this.hasta.set('');
    this.medioDia.set(false);
    this.documento.set('formulario');
    this.documentoDetalle.set('');
    this.motivo.set('');
    this.previa.set(null);
    this.visible.set(true);
  }

  cambioFechas(): void {
    const d = this.desde();
    if (d && (!this.hasta() || this.hasta() < d)) this.hasta.set(d);
    void this.cargarPrevia();
  }

  private async cargarPrevia(): Promise<void> {
    const d = this.desde();
    const h = this.hasta();
    if (!d || !h || h < d) {
      this.previa.set(null);
      return;
    }
    this.calculando.set(true);
    try {
      this.previa.set(
        await this.api.get<PreviaDto>('/vacaciones/previa', {
          tipo: this.tipo(),
          desde: d,
          hasta: h,
          medioDia: this.medioDia() ? '1' : '0',
          empleadoId: this.empleadoId(),
        }),
      );
    } catch {
      this.previa.set(null);
    } finally {
      this.calculando.set(false);
    }
  }

  async guardar(): Promise<void> {
    if (this.bloqueada() || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.post('/permisos', {
        tipo: this.tipo(),
        fechaDesde: this.desde(),
        fechaHasta: this.hasta(),
        medioDia: this.medioDia(),
        motivo: this.motivo().trim(),
        empleadoId: this.empleadoId(),
        ...(this.documento() ? { documento: this.documento() } : {}),
        ...(this.documentoDetalle().trim() ? { documentoDetalle: this.documentoDetalle().trim() } : {}),
      });
      this.toast.add({ severity: 'success', summary: 'Vacación registrada', detail: 'Quedó aprobada y descontada del saldo.' });
      this.visible.set(false);
      this.guardado.emit();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No se pudo registrar';
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg });
    } finally {
      this.guardando.set(false);
    }
  }
}
