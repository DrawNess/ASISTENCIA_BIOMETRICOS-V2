import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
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
  TIPO_AJUSTE,
  dias,
  iniciales,
  mesAnio,
  type AjusteDto,
  type DetalleVacacionDto,
  type TipoAjuste,
} from './vacaciones-modelo';

/**
 * Una persona: su saldo contado gestion por gestion, y el registro de
 * ajustes de RRHH (dias tomados antes del sistema, saldo inicial,
 * correcciones, compensacion al retiro). Cada ajuste pide motivo y queda
 * auditado.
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
  private readonly location = inject(Location);

  readonly empleadoId = Number(this.route.snapshot.paramMap.get('empleadoId'));
  readonly datos = signal<DetalleVacacionDto | null>(null);
  readonly cargando = signal(true);

  readonly esGestor = computed(() => {
    const r = this.auth.rol();
    return r === 'rrhh' || r === 'admin';
  });

  // ---- ajuste ----
  readonly ajustando = signal(false);
  readonly guardando = signal(false);
  readonly tipo = signal<TipoAjuste>('tomada_previa');
  readonly gestion = signal<number | null>(null);
  readonly cantidad = signal<number | null>(null);
  readonly motivo = signal('');

  readonly tiposAjuste = TIPO_AJUSTE;
  readonly dias = dias;
  readonly iniciales = iniciales;
  readonly mesAnio = mesAnio;

  /** Si el tipo elegido descuenta o suma, para decirlo antes de guardar. */
  readonly resta = computed(() => TIPO_AJUSTE.find((t) => t.value === this.tipo())?.resta ?? true);

  /** Gestiones a las que se puede asignar el ajuste (cerradas y la actual). */
  readonly gestionesElegibles = computed(() => {
    const r = this.datos()?.resumen;
    if (!r) return [];
    return r.enCurso ? [...r.gestiones, r.enCurso] : r.gestiones;
  });

  readonly saldoDespues = computed(() => {
    const r = this.datos()?.resumen;
    const n = this.cantidad() ?? 0;
    if (!r) return 0;
    return Math.round((r.saldo + (this.resta() ? -n : n)) * 10) / 10;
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

  volver(): void {
    if (window.history.length > 1) this.location.back();
  }

  /** Abre el registro; con `numero` viene desde una tarjeta de gestion. */
  abrirAjuste(numero: number | null = null): void {
    this.tipo.set('tomada_previa');
    // Sin gestion elegida, la mas antigua que todavia tiene dias: es donde
    // suelen ir los dias historicos.
    const primera = this.gestionesElegibles().find((g) => g.cerrada && g.quedan > 0);
    this.gestion.set(numero ?? primera?.numero ?? null);
    this.cantidad.set(null);
    this.motivo.set('');
    this.ajustando.set(true);
  }

  /** Deshace un registro equivocado; queda en auditoria igual. */
  deshacerAjuste(a: AjusteDto): void {
    this.confirmar.confirm({
      header: 'Deshacer este registro',
      message: `Se quita "${a.motivo}" (${a.dias > 0 ? '+' : ''}${dias(a.dias)} dias). El saldo se recalcula solo.`,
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
      });
      this.toast.add({ severity: 'success', summary: 'Ajuste registrado' });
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
