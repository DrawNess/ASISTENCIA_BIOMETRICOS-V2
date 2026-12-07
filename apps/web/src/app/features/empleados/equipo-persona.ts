import { Component, OnInit, inject, output, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService, type AreaDto, type EmpleadoDto, type SucursalDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AsignarHorario } from './asignar-horario';
import { ErpPersona } from './erp-persona';
import { UnionPersona } from './union-persona';

/**
 * La pestaña "Equipo biométrico" de la página de una persona (2026-10-20, ADR-079): el nombre como lo manda el equipo, el equipo donde marca, el área asignada, si sigue
 * activa y las observaciones. Se edita aquí mismo y desde aquí se le asigna el horario.
 */
@Component({
  selector: 'app-equipo-persona',
  imports: [ReactiveFormsModule, CheckboxModule, InputTextModule, SelectModule, AsignarHorario, ErpPersona, UnionPersona],
  template: `
    <div class="eq-tarjetas">
    <section class="pf-card pf-seccion">
      <header class="pf-seccion-cab">
        <h2 class="pf-h2">En el equipo biométrico</h2>
        <div class="pf-cab-btns">
          @if (editando()) {
            <button type="button" class="pf-btn" [disabled]="guardando()" (click)="editando.set(false)">Cancelar</button>
            <button type="button" class="pf-btn pf-btn-primario" [disabled]="guardando()" (click)="guardar()">
              <i class="pi" [class.pi-check]="!guardando()" [class.pi-spinner]="guardando()" [class.pi-spin]="guardando()"></i> Guardar
            </button>
          } @else {
            <button type="button" class="pf-btn" [disabled]="!empleado()" (click)="horarioVisible.set(true)"><i class="pi pi-clock"></i> Asignar horario</button>
            <button type="button" class="pf-editar" [disabled]="!empleado()" (click)="empezarEdicion()"><i class="pi pi-pencil"></i> Editar</button>
          }
        </div>
      </header>

      @if (empleado(); as e) {
        @if (editando()) {
          <form class="pf-grid" [formGroup]="form" (ngSubmit)="guardar()">
            <label class="pf-campo">
              <span class="pf-k">Nombre en el equipo</span>
              <input pInputText formControlName="nombre" />
            </label>
            <label class="pf-campo">
              <span class="pf-k">Área asignada</span>
              <p-select appendTo="body" formControlName="areaId" [options]="areas()" optionLabel="nombre" optionValue="id" [showClear]="true" placeholder="Sin área" styleClass="w-full" />
            </label>
            <label class="pf-campo">
              <span class="pf-k">Sucursal</span>
              <p-select appendTo="body" formControlName="sucursalId" [options]="sucursales()" optionLabel="nombre" optionValue="id" placeholder="Elegir" styleClass="w-full" />
            </label>
            <label class="pf-campo">
              <span class="pf-k">Observaciones</span>
              <input pInputText formControlName="observaciones" placeholder="Ej: marca en ambas sucursales" />
            </label>
            <label class="pf-check">
              <p-checkbox formControlName="activo" [binary]="true" inputId="empActivo" />
              <span>Sigue en la empresa (activo)</span>
            </label>
            <button type="submit" hidden></button>
          </form>
        } @else {
          <div class="pf-grid">
            <div class="pf-dato"><span class="pf-k">Nombre en el equipo</span><span class="pf-v">{{ e.nombre }}</span></div>
            <div class="pf-dato">
              <span class="pf-k">Equipo habitual</span>
              <span class="pf-v" [class.pf-v-vacio]="!e.dispositivoHabitual">{{ e.dispositivoHabitual?.alias || e.dispositivoHabitual?.sn || 'Sin equipo fijo' }}</span>
              @if (e.dispositivoHabitual?.alias && e.dispositivoHabitual?.sn) {
                <span class="pf-k">{{ e.dispositivoHabitual?.sn }}</span>
              }
            </div>
            <div class="pf-dato">
              <span class="pf-k">Área asignada</span>
              <span class="pf-v" [class.pf-v-vacio]="!e.area"><i class="pf-punto" [style.background]="e.area?.color ?? null"></i>{{ e.area?.nombre ?? 'Sin área' }}</span>
            </div>
            <div class="pf-dato">
              <span class="pf-k">Estado</span>
              <span class="pf-v">{{ e.activo ? 'Activo' : 'Inactivo' }}</span>
            </div>
            <div class="pf-dato pf-ancho-2">
              <span class="pf-k">Observaciones</span>
              <span class="pf-v" [class.pf-v-vacio]="!e.observaciones">{{ e.observaciones || 'Sin observaciones' }}</span>
            </div>
            <div class="pf-dato pf-ancho-2">
              <span class="pf-k">ID biométrico · sucursal</span>
              <span class="pf-v">{{ e.pin }} · {{ e.sucursal.nombre }}</span>
            </div>
          </div>
        }
        <app-asignar-horario [(visible)]="horarioVisible" [empleadoId]="e.id" [nombre]="e.nombre" />
      } @else if (cargando()) {
        <p class="pf-nota" style="margin: 0">Cargando…</p>
      } @else {
        <p class="pf-nota" style="margin: 0">No se pudo cargar lo del equipo.</p>
      }
    </section>
    <!-- ADR-139: el vínculo con el ERP y los otros registros de la misma persona (traslados) -->
    @if (verErp) {
      <app-erp-persona [empleadoId]="empleadoId" (cambiado)="cambiado.emit()" />
    }
    @if (verUnion) {
      <app-union-persona [empleadoId]="empleadoId" (cambiado)="recargar()" />
    }
    </div>
  `,
  styles: `
    .eq-tarjetas {
      display: grid;
      gap: var(--gx-gap, 16px);
    }
  `,
})
export class EquipoPersona implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  /** El :id de la ruta padre (/empleados/:id/equipo). */
  readonly empleadoId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  /** Avisa cuando guardó (área, estado): la cabecera de la página se vuelve a leer. */
  readonly cambiado = output<void>();

  readonly empleado = signal<EmpleadoDto | null>(null);
  readonly areas = signal<AreaDto[]>([]);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly cargando = signal(true);
  readonly editando = signal(false);
  readonly guardando = signal(false);
  readonly horarioVisible = signal(false);
  readonly verErp = inject(AuthService).tiene('integraciones.gestionar');
  readonly verUnion = inject(AuthService).tiene('empleados.unir');
  readonly form = this.fb.nonNullable.group({
    nombre: '',
    areaId: null as number | null,
    sucursalId: null as number | null,
    activo: true,
    observaciones: '',
  });

  async ngOnInit(): Promise<void> {
    try {
      const [e, areas, sucursales] = await Promise.all([
        this.api.get<EmpleadoDto>(`/empleados/${this.empleadoId}`),
        this.api.get<AreaDto[]>('/areas'),
        this.api.get<SucursalDto[]>('/sucursales'),
      ]);
      this.empleado.set(e);
      this.areas.set(areas);
      this.sucursales.set(sucursales);
    } catch {
      this.empleado.set(null);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Después de unir o separar: lo del equipo y la cabecera se vuelven a leer. */
  async recargar(): Promise<void> {
    try {
      this.empleado.set(await this.api.get<EmpleadoDto>(`/empleados/${this.empleadoId}`));
    } catch {
      /* se queda lo que había */
    }
    this.cambiado.emit();
  }

  empezarEdicion(): void {
    const e = this.empleado();
    if (!e) return;
    this.form.setValue({
      nombre: e.nombre,
      areaId: e.area?.id ?? null,
      sucursalId: e.sucursalId ?? this.sucursales().find((s) => s.codigo === e.sucursal.codigo)?.id ?? null,
      activo: e.activo,
      observaciones: e.observaciones ?? '',
    });
    this.editando.set(true);
  }

  async guardar(): Promise<void> {
    const e = this.empleado();
    if (!e || this.guardando()) return;
    const v = this.form.getRawValue();
    this.guardando.set(true);
    try {
      const { cuentaCerrada, suspendido } = await this.api.patch<{ cuentaCerrada: string | null; suspendido?: boolean }>(`/empleados/${e.id}`, {
        nombre: v.nombre.trim(),
        areaId: v.areaId,
        ...(v.sucursalId ? { sucursalId: v.sucursalId } : {}),
        activo: v.activo,
        observaciones: v.observaciones.trim() || null,
      });
      this.empleado.set(await this.api.get<EmpleadoDto>(`/empleados/${e.id}`));
      this.editando.set(false);
      this.toast.add({
        severity: 'success',
        summary: 'Guardado',
        ...(suspendido
          ? { detail: `Acceso suspendido${cuentaCerrada ? `: su cuenta ${cuentaCerrada} quedó bloqueada` : ''}. La baja se registra en el ERP.` }
          : cuentaCerrada
            ? { detail: `Su cuenta ${cuentaCerrada} quedó bloqueada` }
            : {}),
      });
      this.cambiado.emit();
    } catch (err) {
      const msg = err instanceof HttpErrorResponse && typeof err.error?.message === 'string' ? err.error.message : 'No se pudo guardar';
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg });
    } finally {
      this.guardando.set(false);
    }
  }
}
