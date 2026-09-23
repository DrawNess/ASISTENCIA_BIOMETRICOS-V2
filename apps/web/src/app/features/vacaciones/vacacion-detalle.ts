import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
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
    VacacionResumen,
  ],
  templateUrl: './vacacion-detalle.html',
})
export class VacacionDetalle implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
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

  abrirAjuste(): void {
    this.tipo.set('tomada_previa');
    // Por defecto la gestion mas antigua sin usar: es donde suelen ir los dias historicos.
    const primera = this.gestionesElegibles().find((g) => g.cerrada && g.tomados + Math.abs(g.ajustes) === 0);
    this.gestion.set(primera?.numero ?? null);
    this.cantidad.set(null);
    this.motivo.set('');
    this.ajustando.set(true);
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
