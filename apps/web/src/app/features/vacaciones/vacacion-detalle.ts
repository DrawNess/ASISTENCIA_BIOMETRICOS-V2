import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { AuthService } from '../../core/auth.service';
import { ApiService } from '../../core/api.service';
import { VacacionResumen } from './vacacion-resumen';
import {
  DOCUMENTOS,
  TIPO_AJUSTE,
  dias,
  fechaCorta,
  iniciales,
  type AjusteDto,
  type DetalleVacacionDto,
  type DocumentoVacacion,
  type TipoAjuste,
} from './vacaciones-modelo';

/**
 * Una persona: su kardex de vacaciones gestion por gestion (ADR-060). RRHH
 * registra aca lo que no tiene fechas (cronica laboral, saldo inicial,
 * correcciones, pagados al retiro), con su documento; lo que tiene fechas va
 * como permiso aprobado, con la Nueva solicitud. Todo queda auditado.
 */
@Component({
  selector: 'app-vacacion-detalle',
  imports: [
    RouterLink,
    FormsModule,
    ButtonModule,
    DialogModule,
    SelectModule,
    InputTextModule,
    TextareaModule,
    ConfirmDialogModule,
    VacacionResumen,
  ],
  providers: [ConfirmationService],
  templateUrl: './vacacion-detalle.html',
})
export class VacacionDetalle implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  private readonly route = inject(ActivatedRoute);

  readonly empleadoId = Number(this.route.snapshot.paramMap.get('empleadoId'));
  readonly datos = signal<DetalleVacacionDto | null>(null);
  readonly cargando = signal(true);

  readonly esGestor = computed(() => this.auth.tiene('vacaciones.gestionar'));

  // ---- ajuste ----
  readonly ajustando = signal(false);
  readonly guardando = signal(false);
  readonly tipo = signal<TipoAjuste>('tomada_previa');
  readonly gestion = signal<number | null>(null);
  readonly cantidad = signal<number | null>(null);
  readonly motivo = signal('');
  readonly documento = signal<DocumentoVacacion | null>('cronica');

  readonly tiposAjuste = TIPO_AJUSTE;
  readonly documentos = DOCUMENTOS.filter((x) => x.value !== 'colectiva');
  readonly dias = dias;
  readonly iniciales = iniciales;

  /** Si el tipo elegido descuenta o suma, para decirlo antes de guardar. */
  readonly resta = computed(() => TIPO_AJUSTE.find((t) => t.value === this.tipo())?.resta ?? true);

  /** Las gestiones del kardex, con sus fechas exactas, para elegir donde va. */
  readonly opcionesGestion = computed(() =>
    (this.datos()?.libro.filas ?? []).map((f) => ({
      value: f.numero,
      label: `${f.numero}. ${fechaCorta(f.desde)} al ${fechaCorta(f.hasta)}${f.enCurso ? ' (en curso)' : ''}`,
    })),
  );

  readonly saldoDespues = computed(() => {
    const r = this.datos()?.resumen;
    const n = this.cantidad() ?? 0;
    if (!r) return 0;
    return Math.round((r.saldoConDuodecimas + (this.resta() ? -n : n)) * 100) / 100;
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.datos.set(await this.api.get<DetalleVacacionDto>(`/vacaciones/${this.empleadoId}`));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Abre el registro sin fechas; sin gestion elegida, propone la primera (donde suele ir lo historico). */
  abrirAjuste(numero: number | null = null): void {
    this.tipo.set('tomada_previa');
    this.gestion.set(numero ?? this.datos()?.libro.filas[0]?.numero ?? null);
    this.cantidad.set(null);
    this.motivo.set('');
    this.documento.set('cronica');
    this.ajustando.set(true);
  }

  /** Deshace un registro equivocado; queda en auditoria igual. */
  deshacerAjuste(a: AjusteDto): void {
    this.confirmar.confirm({
      header: 'Deshacer este registro',
      message: `Se quita "${a.motivo}" (${a.dias > 0 ? '+' : ''}${dias(a.dias)} días). El saldo se recalcula solo.`,
      icon: 'pi pi-undo',
      acceptLabel: 'Deshacer',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () => void this.eliminarAjuste(a.id),
    });
  }

  private async eliminarAjuste(id: number): Promise<void> {
    try {
      await this.api.del(`/vacaciones/ajustes/${id}`);
      this.toast.add({ severity: 'success', summary: 'Registro deshecho' });
      await this.cargar();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo deshacer' });
    }
  }

  async guardarAjuste(): Promise<void> {
    const n = this.cantidad();
    if (!n || n <= 0 || this.motivo().trim().length < 3) return;
    this.guardando.set(true);
    try {
      await this.api.post(`/vacaciones/${this.empleadoId}/ajustes`, {
        gestion: this.gestion(),
        dias: n,
        tipo: this.tipo(),
        motivo: this.motivo().trim(),
        documento: this.documento(),
      });
      this.toast.add({ severity: 'success', summary: 'Registrado' });
      this.ajustando.set(false);
      await this.cargar();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo guardar' });
    } finally {
      this.guardando.set(false);
    }
  }
}
