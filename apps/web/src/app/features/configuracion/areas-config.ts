import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { ROL_LABEL, type Rol } from '@asistencia/shared';
import { ApiService, type EmpleadoDto } from '../../core/api.service';

interface JefeDto {
  usuarioId: number;
  esSuplente: boolean;
  usuario: { id: number; nombreCompleto: string | null; email: string; rol: Rol };
}
interface JefeInfo {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol: string;
  esSuplente: boolean;
}
interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
  padreId: number | null;
  jefes: JefeDto[];
  /** Quien aprueba de verdad la etapa 1: jefe propio o heredado del area madre. */
  aprueba: { jefes: JefeInfo[]; viaArea: { id: number; nombre: string } | null } | null;
  _count: { empleados: number };
}
interface Candidato {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol: Rol;
}

/** Una fila de la tabla: el area con su profundidad en el arbol. */
interface Fila {
  area: AreaDto;
  nivel: number;
}

const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];

/**
 * Areas y jefes (ADR-023). Un area puede depender de otra; sin jefe propio,
 * sus permisos los aprueba el jefe del area madre. Desde aca se crea el
 * area, se le pone el jefe y se elige quienes estan adentro.
 */
@Component({
  selector: 'app-areas-config',
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    MultiSelectModule,
    CheckboxModule,
    TagModule,
  ],
  templateUrl: './areas-config.html',
})
export class AreasConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly areas = signal<AreaDto[]>([]);
  readonly candidatos = signal<Candidato[]>([]);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly cargando = signal(true);
  readonly paleta = PALETA;

  labelRol(rol: string): string {
    return ROL_LABEL[rol as Rol] ?? rol;
  }

  readonly modalArea = signal(false);
  readonly editandoArea = signal<AreaDto | null>(null);
  readonly modalJefes = signal<AreaDto | null>(null);
  readonly nuevoJefe = signal<number | null>(null);
  readonly nuevoSuplente = signal(false);

  // Miembros
  readonly modalMiembros = signal<AreaDto | null>(null);
  readonly miembrosElegidos = signal<number[]>([]);
  readonly guardandoMiembros = signal(false);

  readonly formArea = this.fb.nonNullable.group({
    nombre: ['', Validators.required],
    color: PALETA[0]!,
    padreId: null as number | null,
  });

  /** Las areas en orden de arbol: cada madre seguida de sus hijas, con indentacion. */
  readonly filas = computed<Fila[]>(() => {
    const todas = this.areas();
    const hijasDe = new Map<number | null, AreaDto[]>();
    for (const a of todas) {
      const clave = todas.some((x) => x.id === a.padreId) ? a.padreId : null;
      hijasDe.set(clave, [...(hijasDe.get(clave) ?? []), a]);
    }
    const salida: Fila[] = [];
    const bajar = (padreId: number | null, nivel: number, vistos: Set<number>) => {
      for (const a of (hijasDe.get(padreId) ?? []).sort((x, y) => x.nombre.localeCompare(y.nombre))) {
        if (vistos.has(a.id)) continue;
        vistos.add(a.id);
        salida.push({ area: a, nivel });
        bajar(a.id, nivel + 1, vistos);
      }
    };
    bajar(null, 0, new Set());
    return salida;
  });

  /** Opciones para "depende de": todas menos la propia y las que cuelgan de ella. */
  readonly opcionesPadre = computed(() => {
    const actual = this.editandoArea();
    const excluidas = new Set<number>();
    if (actual) {
      const pendientes = [actual.id];
      while (pendientes.length > 0) {
        const id = pendientes.pop()!;
        excluidas.add(id);
        for (const a of this.areas()) if (a.padreId === id && !excluidas.has(a.id)) pendientes.push(a.id);
      }
    }
    return this.filas()
      .filter((f) => !excluidas.has(f.area.id))
      .map((f) => ({ id: f.area.id, etiqueta: `${'   '.repeat(f.nivel)}${f.area.nombre}` }));
  });

  /** Empleados activos para elegir miembros, con su area actual a la vista. */
  readonly opcionesMiembros = computed(() =>
    this.empleados()
      .filter((e) => e.activo)
      .map((e) => ({
        id: e.id,
        etiqueta: `${e.nombre} · ${e.sucursal.codigo}-${e.pin}${e.area ? ` · ${e.area.nombre}` : ''}`,
      })),
  );

  readonly sinJefeEfectivo = computed(() => this.areas().filter((a) => a.aprueba === null).length);

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [areas, candidatos, empleados] = await Promise.all([
        this.api.get<AreaDto[]>('/config/areas-jefes'),
        this.api.get<Candidato[]>('/config/candidatos-jefe'),
        this.api.get<EmpleadoDto[]>('/empleados'),
      ]);
      this.areas.set(areas);
      this.candidatos.set(candidatos);
      this.empleados.set(empleados);
      const abierta = this.modalJefes();
      if (abierta) this.modalJefes.set(areas.find((a) => a.id === abierta.id) ?? null);
    } finally {
      this.cargando.set(false);
    }
  }

  nombrePadre(a: AreaDto): string | null {
    return this.areas().find((x) => x.id === a.padreId)?.nombre ?? null;
  }

  nombreJefe(j: { nombreCompleto: string | null; email: string }): string {
    return j.nombreCompleto?.trim() || j.email;
  }

  nuevaArea(padreId: number | null = null): void {
    this.editandoArea.set(null);
    this.formArea.reset({ nombre: '', color: PALETA[0]!, padreId });
    this.modalArea.set(true);
  }

  editarArea(a: AreaDto): void {
    this.editandoArea.set(a);
    this.formArea.reset({ nombre: a.nombre, color: a.color ?? PALETA[0]!, padreId: a.padreId });
    this.modalArea.set(true);
  }

  /** Borra un area. El backend rechaza si todavia tiene empleados. */
  async borrarArea(a: { id: number; nombre: string }): Promise<void> {
    if (!confirm(`Borrar el area "${a.nombre}"? Esta accion no se puede deshacer.`)) return;
    try {
      await this.api.del(`/areas/${a.id}`);
      this.toast.add({ severity: 'success', summary: 'Area borrada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'warn', summary: 'No se pudo borrar', detail: msg(e), life: 6000 });
    }
  }

  async guardarArea(): Promise<void> {
    if (this.formArea.invalid) return;
    const v = this.formArea.getRawValue();
    const a = this.editandoArea();
    try {
      if (a) await this.api.patch(`/areas/${a.id}`, v);
      else await this.api.post('/areas', v);
      this.modalArea.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  // ---- jefes ----

  candidatosLibres(): Candidato[] {
    const area = this.modalJefes();
    const asignados = new Set(area?.jefes.map((j) => j.usuarioId));
    return this.candidatos().filter((c) => !asignados.has(c.id));
  }

  async agregarJefe(): Promise<void> {
    const area = this.modalJefes();
    const usuarioId = this.nuevoJefe();
    if (!area || !usuarioId) return;
    try {
      await this.api.post(`/config/areas/${area.id}/jefes`, {
        usuarioId,
        esSuplente: this.nuevoSuplente(),
      });
      this.nuevoJefe.set(null);
      this.nuevoSuplente.set(false);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async quitarJefe(usuarioId: number): Promise<void> {
    const area = this.modalJefes();
    if (!area) return;
    try {
      await this.api.del(`/config/areas/${area.id}/jefes/${usuarioId}`);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  // ---- miembros ----

  abrirMiembros(a: AreaDto): void {
    this.modalMiembros.set(a);
    this.miembrosElegidos.set(
      this.empleados()
        .filter((e) => e.area?.id === a.id)
        .map((e) => e.id),
    );
  }

  async guardarMiembros(): Promise<void> {
    const a = this.modalMiembros();
    if (!a) return;
    this.guardandoMiembros.set(true);
    try {
      const r = await this.api.put<{ entran: number; salen: number }>(`/areas/${a.id}/miembros`, {
        empleadoIds: this.miembrosElegidos(),
      });
      this.toast.add({
        severity: 'success',
        summary: `${a.nombre}: ${r.entran} ${r.entran === 1 ? 'persona' : 'personas'}`,
        detail: r.salen > 0 ? `${r.salen} salieron del area` : undefined,
      });
      this.modalMiembros.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardandoMiembros.set(false);
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
