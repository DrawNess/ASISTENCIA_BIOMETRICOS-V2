import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '../../core/auth.service';
import { ApiService } from '../../core/api.service';
import { VacacionResumen } from './vacacion-resumen';
import { AjusteVacacion } from './ajuste-vacacion';
import { dias, iniciales, type AjusteDto, type DetalleVacacionDto } from './vacaciones-modelo';

/**
 * Una persona: su kardex de vacaciones gestion por gestion (ADR-060). RRHH
 * registra aca lo que no tiene fechas (cronica laboral, saldo inicial,
 * correcciones, pagados al retiro), con su documento; lo que tiene fechas va
 * como permiso aprobado, con la Nueva solicitud. Todo queda auditado.
 */
@Component({
  selector: 'app-vacacion-detalle',
  imports: [RouterLink, ButtonModule, ConfirmDialogModule, VacacionResumen, AjusteVacacion],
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

  /** El registro sin fechas vive en su propio componente (lo comparte con Empleados). */
  private readonly ajuste = viewChild(AjusteVacacion);

  readonly dias = dias;
  readonly iniciales = iniciales;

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

  /** Abre el registro sin fechas en la gestion elegida (o la primera). */
  abrirAjuste(numero: number | null = null): void {
    this.ajuste()?.abrir(numero);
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
}
