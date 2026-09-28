import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { CheckboxModule } from 'primeng/checkbox';
import { TextareaModule } from 'primeng/textarea';
import { TagModule } from 'primeng/tag';
import { AuthService } from '../../core/auth.service';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { TIPOS_PERMISO, type CadenaDto, type PermisoDto } from './permiso-modelo';
import { dias as fmtDias, type PreviaDto } from '../vacaciones/vacaciones-modelo';

/** Tipos que descuentan del saldo de vacacion (ADR-022). */
const TIPOS_VACACION = ['vacacion', 'a_cuenta_vacacion'];

/**
 * Nueva solicitud, en pagina completa y con forma de correo: primero se ve a
 * quien le llega, despues el asunto y el mensaje. Pagina y no modal porque el
 * texto importa — RRHH lo imprime como respaldo — y un modal invita a escribir
 * dos lineas apuradas.
 */
@Component({
  selector: 'app-permiso-nuevo',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    FormsModule,
    ButtonModule,
    SelectModule,
    DatePickerModule,
    CheckboxModule,
    TextareaModule,
    TagModule,
  ],
  templateUrl: './permiso-nuevo.html',
})
export class PermisoNuevo implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly tipos = TIPOS_PERMISO;
  /** Que haria esta solicitud con el saldo de vacacion (solo tipos que descuentan). */
  readonly previa = signal<PreviaDto | null>(null);
  readonly calculandoPrevia = signal(false);
  readonly fmtDias = fmtDias;
  readonly cadena = signal<CadenaDto | null>(null);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly enviando = signal(false);
  readonly cargando = signal(true);

  /** rrhh/admin pueden registrar el permiso por otra persona. */
  readonly esGestor = computed(() => this.auth.tiene('permisos.gestionar'));

  // Controles explicitos: el rango es un array y la forma de tupla del
  // FormBuilder lo confunde con [valor, validadores].
  readonly form = this.fb.group({
    empleadoId: this.fb.control<number | null>(null),
    tipo: this.fb.nonNullable.control('permiso_goce', Validators.required),
    rango: this.fb.control<Date[] | null>(null, Validators.required),
    medioDia: this.fb.nonNullable.control(false),
    motivo: this.fb.nonNullable.control('', [Validators.required, Validators.minLength(3)]),
  });

  /** Quien recibe la etapa 1. Sin jefe de area, arranca directo en RRHH. */
  readonly primerDestino = computed(() => {
    const c = this.cadena();
    if (!c) return null;
    const titular = c.jefes.find((j) => !j.esSuplente) ?? c.jefes[0] ?? null;
    if (!titular) return null;
    // Si el que aprueba es el jefe de un area de arriba, se dice cual.
    return {
      quien: titular,
      etapa: c.etapa ?? (c.apruebaVia ? `Jefe de ${c.apruebaVia.nombre}` : 'Jefe de area'),
    };
  });

  /** La solicitud no se puede enviar si el saldo la frena. */
  readonly bloqueada = computed(() => (this.previa()?.bloqueos?.length ?? 0) > 0);

  readonly esVacacion = computed(() => TIPOS_VACACION.includes(this.form.controls.tipo.value));

  async ngOnInit(): Promise<void> {
    // Desde "Vacaciones" se llega con el tipo (y, para RRHH, la persona) ya elegidos.
    const qp = this.route.snapshot.queryParamMap;
    const tipo = qp.get('tipo');
    if (tipo && TIPOS_PERMISO.some((t) => t.value === tipo)) this.form.controls.tipo.setValue(tipo);
    const empleadoId = Number(qp.get('empleadoId'));
    if (empleadoId && this.esGestor()) this.form.controls.empleadoId.setValue(empleadoId);
    // Desde "Mi asistencia" (Justificar) se llega con el dia y un motivo sugerido.
    const desde = qp.get('desde');
    if (desde && /^\d{4}-\d{2}-\d{2}$/.test(desde)) {
      const hasta = qp.get('hasta');
      const fin = hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && hasta >= desde ? hasta : desde;
      this.form.controls.rango.setValue([new Date(`${desde}T12:00:00`), new Date(`${fin}T12:00:00`)]);
    }
    const motivo = qp.get('motivo');
    if (motivo) this.form.controls.motivo.setValue(motivo.slice(0, 300));

    // Cada cambio de tipo, fechas, medio dia o persona recalcula la previa.
    this.form.valueChanges
      .pipe(debounceTime(250), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.actualizarPrevia());

    try {
      const tareas: Promise<unknown>[] = [this.cargarCadena()];
      if (this.esGestor()) {
        tareas.push(this.api.get<EmpleadoDto[]>('/empleados').then((e) => this.empleados.set(e)));
      }
      await Promise.all(tareas);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Al cambiar de empleado (caso gestor), la cadena cambia con el. */
  async cargarCadena(): Promise<void> {
    const empleadoId = this.form.controls.empleadoId.value;
    this.cadena.set(
      await this.api.get<CadenaDto>('/permisos/cadena', empleadoId ? { empleadoId } : undefined),
    );
  }

  /** Pide al backend los dias habiles, el saldo resultante y los avisos. */
  async actualizarPrevia(): Promise<void> {
    const v = this.form.getRawValue();
    const desde = v.rango?.[0];
    if (!TIPOS_VACACION.includes(v.tipo) || !desde) {
      this.previa.set(null);
      return;
    }
    const hasta = v.rango?.[1] ?? desde;
    this.calculandoPrevia.set(true);
    try {
      this.previa.set(
        await this.api.get<PreviaDto>('/vacaciones/previa', {
          tipo: v.tipo,
          desde: this.iso(desde),
          hasta: this.iso(hasta),
          medioDia: v.medioDia ? '1' : '0',
          ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
        }),
      );
    } catch {
      this.previa.set(null);
    } finally {
      this.calculandoPrevia.set(false);
    }
  }

  nombre(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto?.trim() || u.email;
  }

  iniciales(u: { nombreCompleto: string | null; email: string }): string {
    const partes = this.nombre(u)
      .split(/[\s.@]+/)
      .filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  private iso(d: Date): string {
    // Fecha local sin desplazar por zona horaria (el rango es de calendario).
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async enviar(): Promise<void> {
    if (this.bloqueada()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const rango = v.rango ?? [];
    const desde = rango[0];
    if (!desde) return;
    const hasta = rango[1] ?? desde;

    this.enviando.set(true);
    try {
      const creado = await this.api.post<PermisoDto>('/permisos', {
        tipo: v.tipo,
        fechaDesde: this.iso(desde),
        fechaHasta: this.iso(hasta),
        medioDia: v.medioDia,
        motivo: v.motivo.trim(),
        ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
      });
      this.toast.add({
        severity: 'success',
        summary: 'Solicitud enviada',
        detail: 'Podes seguir su avance desde acá',
      });
      await this.router.navigate(['/permisos', creado.id]);
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({
        severity: 'error',
        summary: 'No se pudo enviar',
        detail: msg ?? 'Revisá los datos e intentá de nuevo',
      });
    } finally {
      this.enviando.set(false);
    }
  }
}
