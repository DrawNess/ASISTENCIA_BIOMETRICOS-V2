import { Component, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService, type TreeNode } from 'primeng/api';
import { OrganizationChartModule } from 'primeng/organizationchart';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { ROL_LABEL, type Rol } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

export interface UsuarioFlujo {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol?: Rol;
  esSuplente?: boolean;
  /** Cargo del empleado vinculado, si lo tiene en su ficha. */
  cargo?: string | null;
}

export interface PersonaFlujo {
  id: number;
  nombre: string;
  pin: string;
}

export interface CargoFlujo {
  nombre: string;
  personas: PersonaFlujo[];
}

export interface AreaFlujo {
  id: number;
  nombre: string;
  color: string | null;
  /** Area de la que depende (ADR-023). */
  padreId: number | null;
  empleados: number;
  jefes: UsuarioFlujo[];
  /** Los cargos que hay en el area y quien los ocupa: es lo que dibuja el organigrama. */
  cargos: CargoFlujo[];
  /** Quien aprueba de verdad: jefe propio, o heredado del area madre. */
  aprueba: { jefes: UsuarioFlujo[]; viaArea: { id: number; nombre: string } | null } | null;
  /** Sin jefe en toda la cadena: la solicitud arranca en RRHH (ADR-010). */
  directoARrhh: boolean;
}

interface FlujoDto {
  empresa: string;
  rrhh: UsuarioFlujo[];
  sinArea: number;
  areas: AreaFlujo[];
}

/** Lo que cada nodo del organigrama lleva adentro. */
interface Nodo {
  tipo: 'empresa' | 'area' | 'cargo' | 'sin-area';
  area?: AreaFlujo;
  cargo?: CargoFlujo;
  color?: string | null;
  empresa?: string;
  rrhh?: UsuarioFlujo[];
  personas?: number;
}

/** Cuantos nombres se listan en un cargo antes de resumir con "+N". */
const MAX_NOMBRES = 6;

/**
 * El organigrama de la empresa, como el oficial: la empresa arriba, las
 * areas colgando de la que dependen, y dentro de cada area sus cargos con
 * quien los ocupa. En cada area se ve quien aprueba la primera etapa de los
 * permisos (jefe propio o heredado, ADR-023); tocar el area abre la
 * asignacion de jefes.
 *
 * Usa OrganizationChart de PrimeNG: el mapa ES un arbol, y asi no sumamos
 * una dependencia de grafos (ADR-012). Los nodos se pueden plegar.
 */
@Component({
  selector: 'app-flujo-permisos',
  imports: [
    FormsModule,
    OrganizationChartModule,
    DialogModule,
    ButtonModule,
    SelectModule,
    CheckboxModule,
    TagModule,
  ],
  templateUrl: './flujo-permisos.html',
})
export class FlujoPermisos implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly flujo = signal<FlujoDto | null>(null);
  readonly candidatos = signal<UsuarioFlujo[]>([]);
  readonly cargando = signal(true);
  readonly rolLabel = ROL_LABEL;
  readonly maxNombres = MAX_NOMBRES;

  // Modal de asignacion (ADR-011: la configuracion va en modales)
  readonly editando = signal<AreaFlujo | null>(null);
  readonly nuevoJefeId = signal<number | null>(null);
  readonly nuevoEsSuplente = signal(false);
  readonly guardando = signal(false);

  /** El contenedor con scroll horizontal: el arbol es mas ancho que la pantalla. */
  readonly lienzo = viewChild<ElementRef<HTMLDivElement>>('lienzo');

  readonly sinJefe = computed(() => this.flujo()?.areas.filter((a) => a.directoARrhh).length ?? 0);
  readonly sinCargo = computed(
    () =>
      this.flujo()?.areas.reduce(
        (n, a) => n + (a.cargos.find((c) => c.nombre === 'Sin cargo')?.personas.length ?? 0),
        0,
      ) ?? 0,
  );

  readonly arbol = computed<TreeNode<Nodo>[]>(() => {
    const f = this.flujo();
    if (!f) return [];
    const ids = new Set(f.areas.map((a) => a.id));
    // Cada area cuelga de la que depende; abajo del todo, sus cargos con la gente.
    const nodo = (area: AreaFlujo, vistos: Set<number>): TreeNode<Nodo> => {
      vistos.add(area.id);
      const hijas = f.areas
        .filter((h) => h.padreId === area.id && !vistos.has(h.id))
        .sort((x, y) => x.nombre.localeCompare(y.nombre))
        .map((h) => nodo(h, vistos));
      const cargos: TreeNode<Nodo>[] = area.cargos.map((cargo) => ({
        key: `cargo-${area.id}-${cargo.nombre}`,
        type: 'cargo',
        data: { tipo: 'cargo', cargo, color: area.color },
        expanded: true,
      }));
      const children = [...hijas, ...cargos];
      return {
        key: `area-${area.id}`,
        type: 'area',
        data: { tipo: 'area', area },
        expanded: true,
        ...(children.length > 0 ? { children } : {}),
      };
    };
    const vistos = new Set<number>();
    const hijos: TreeNode<Nodo>[] = f.areas
      .filter((a) => a.padreId === null || !ids.has(a.padreId))
      .sort((x, y) => x.nombre.localeCompare(y.nombre))
      .map((a) => nodo(a, vistos));
    if (f.sinArea > 0) {
      hijos.push({
        key: 'sin-area',
        type: 'sin-area',
        data: { tipo: 'sin-area', personas: f.sinArea },
        expanded: true,
      });
    }
    return [
      {
        key: 'empresa',
        type: 'empresa',
        data: { tipo: 'empresa', empresa: f.empresa, rrhh: f.rrhh },
        expanded: true,
        children: hijos,
      },
    ];
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [flujo, candidatos] = await Promise.all([
        this.api.get<FlujoDto>('/config/flujo-permisos'),
        this.api.get<UsuarioFlujo[]>('/config/candidatos-jefe'),
      ]);
      this.flujo.set(flujo);
      this.candidatos.set(candidatos);
    } finally {
      this.cargando.set(false);
    }
  }

  /**
   * El arbol es mas ancho que la pantalla y la raiz queda en el medio. Se
   * centra recien cuando el contenedor es visible: la pestana de
   * Configuracion puede estar oculta al cargar y ahi el ancho es 0.
   */
  private readonly centrar = effect((onCleanup) => {
    const el = this.lienzo()?.nativeElement;
    if (!el) return;
    const io = new IntersectionObserver((entradas) => {
      const visible = entradas.some((e) => e.isIntersecting) && el.clientWidth > 0;
      if (!visible) return;
      el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
      io.disconnect();
    });
    io.observe(el);
    onCleanup(() => io.disconnect());
  });

  nombre(u: UsuarioFlujo): string {
    return u.nombreCompleto?.trim() || u.email;
  }

  /** Iniciales para el avatar del nodo. */
  iniciales(u: UsuarioFlujo | { nombre: string }): string {
    const texto = 'nombre' in u ? u.nombre : this.nombre(u);
    const partes = texto.split(/[\s.@]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  /** Los primeros nombres de un cargo; el resto se resume. */
  visibles(c: CargoFlujo): PersonaFlujo[] {
    return c.personas.slice(0, MAX_NOMBRES);
  }

  resto(c: CargoFlujo): number {
    return Math.max(0, c.personas.length - MAX_NOMBRES);
  }

  abrir(area: AreaFlujo): void {
    this.editando.set(area);
    this.nuevoJefeId.set(null);
    this.nuevoEsSuplente.set(false);
  }

  /** Candidatos que todavia no son jefes de esta area. */
  readonly disponibles = computed(() => {
    const area = this.editando();
    if (!area) return [];
    const yaEstan = new Set(area.jefes.map((j) => j.id));
    return this.candidatos()
      .filter((c) => !yaEstan.has(c.id))
      .map((c) => ({ ...c, etiqueta: `${this.nombre(c)} · ${ROL_LABEL[c.rol as Rol] ?? c.rol}` }));
  });

  async agregarJefe(): Promise<void> {
    const area = this.editando();
    const usuarioId = this.nuevoJefeId();
    if (!area || usuarioId === null) return;
    this.guardando.set(true);
    try {
      await this.api.post(`/config/areas/${area.id}/jefes`, {
        usuarioId,
        esSuplente: this.nuevoEsSuplente(),
      });
      this.toast.add({ severity: 'success', summary: 'Jefe asignado', detail: area.nombre });
      await this.recargarModal(area.id);
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo asignar' });
    } finally {
      this.guardando.set(false);
    }
  }

  async quitarJefe(usuarioId: number): Promise<void> {
    const area = this.editando();
    if (!area) return;
    this.guardando.set(true);
    try {
      await this.api.del(`/config/areas/${area.id}/jefes/${usuarioId}`);
      this.toast.add({ severity: 'success', summary: 'Jefe quitado' });
      await this.recargarModal(area.id);
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo quitar' });
    } finally {
      this.guardando.set(false);
    }
  }

  /** Refresca el mapa y deja el modal mostrando el area ya actualizada. */
  private async recargarModal(areaId: number): Promise<void> {
    await this.cargar();
    this.editando.set(this.flujo()?.areas.find((a) => a.id === areaId) ?? null);
    this.nuevoJefeId.set(null);
    this.nuevoEsSuplente.set(false);
  }
}
