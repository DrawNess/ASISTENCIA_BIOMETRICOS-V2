import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { ConfiguracionTabs } from './configuracion-tabs.service';
import { pleno, suave } from '../../core/colores';

interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
  _count: { empleados: number };
}

interface CargoDto {
  nombre: string;
  areaId: number | null;
}

/** Colores de la leyenda del organigrama oficial y algunos mas. */
const PALETA = ['#111111', '#8e44ad', '#2e86de', '#27ae60', '#f39c12', '#e74c3c', '#21b0a0', '#6abf69', '#8b7fd4', '#f5c33b'];

/**
 * Paso 1 del organigrama: las areas. Son solo la agrupacion y el color de
 * las cajas; la estructura (quien reporta a quien) se arma en Cargos y la
 * gente se ubica en el Organigrama (ADR-024).
 */
@Component({
  selector: 'app-areas-config',
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule],
  templateUrl: './areas-config.html',
})
export class AreasConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);
  protected readonly tabs = inject(ConfiguracionTabs);

  readonly areas = signal<AreaDto[]>([]);
  readonly cargos = signal<CargoDto[]>([]);
  readonly cargando = signal(true);
  readonly paleta = PALETA;
  readonly suave = suave;
  readonly pleno = pleno;

  readonly modalArea = signal(false);
  readonly editandoArea = signal<AreaDto | null>(null);

  readonly formArea = this.fb.nonNullable.group({
    nombre: ['', Validators.required],
    color: PALETA[0]!,
  });

  /** Cuantos cargos del catalogo tiene cada area. */
  readonly cargosPorArea = computed(() => {
    const m = new Map<number, string[]>();
    for (const c of this.cargos()) {
      if (c.areaId === null) continue;
      m.set(c.areaId, [...(m.get(c.areaId) ?? []), c.nombre]);
    }
    return m;
  });

  cargosDe(a: AreaDto): string[] {
    return this.cargosPorArea().get(a.id) ?? [];
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [areas, cargos] = await Promise.all([
        this.api.get<AreaDto[]>('/areas'),
        this.api.get<CargoDto[]>('/cargos'),
      ]);
      this.areas.set(areas);
      this.cargos.set(cargos);
    } finally {
      this.cargando.set(false);
    }
  }

  nuevaArea(): void {
    this.editandoArea.set(null);
    this.formArea.reset({ nombre: '', color: PALETA[Math.min(this.areas().length, PALETA.length - 1)]! });
    this.modalArea.set(true);
  }

  editarArea(a: AreaDto): void {
    this.editandoArea.set(a);
    this.formArea.reset({ nombre: a.nombre, color: a.color ?? PALETA[0]! });
    this.modalArea.set(true);
  }

  async guardarArea(): Promise<void> {
    if (this.formArea.invalid) {
      this.formArea.markAllAsTouched();
      return;
    }
    const v = this.formArea.getRawValue();
    const editando = this.editandoArea();
    try {
      if (editando) await this.api.patch(`/areas/${editando.id}`, v);
      else await this.api.post('/areas', v);
      this.modalArea.set(false);
      this.toast.add({ severity: 'success', summary: 'Area guardada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async borrarArea(a: AreaDto): Promise<void> {
    try {
      await this.api.del(`/areas/${a.id}`);
      this.toast.add({ severity: 'success', summary: 'Area borrada', detail: a.nombre });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se puede borrar', detail: msg(e), life: 7000 });
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
