import {
  Component,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService, type TreeNode } from 'primeng/api';
import { OrganizationChartModule } from 'primeng/organizationchart';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { ROL_LABEL, RELACIONES_CARGO, etiquetaNivel, type Rol } from '@asistencia/shared';
import { ApiService, type EmpleadoDto } from '../../core/api.service';

export interface UsuarioFlujo {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol?: Rol;
  esSuplente?: boolean;
  /** Cargo del empleado vinculado, si lo tiene en su ficha. */
  cargo?: string | null;
  /** Registro del biometrico vinculado (misma persona) y en que area esta hoy. */
  empleadoId?: number | null;
  empleadoAreaId?: number | null;
  empleadoArea?: string | null;
}

export interface PersonaFlujo {
  id: number;
  nombre: string;
  pin: string;
  /** A quien reporta segun el organigrama (cadena de cargos o jefe del area). */
  jefeDirecto: { nombres: string; via: string } | null;
  /** Quien aprueba sus permisos: el primero de la cadena que tiene usuario. */
  aprueba: { nombres: string; via: string } | null;
}

export interface CargoFlujo {
  nombre: string;
  personas: PersonaFlujo[];
  /** Es la jefatura del area segun el catalogo de cargos. */
  jefatura: boolean;
  /** Cargo del catalogo sin nadie: se dibuja igual, como en el organigrama oficial. */
  vacante: boolean;
  /** El catalogo ubica este cargo en otra area (la persona esta "prestada"). */
  deArea: string | null;
  /** Cargo al que reporta dentro del area: arma el arbol como el organigrama oficial. */
  reportaA: string | null;
  nivel: string | null;
  relacion: 'jerarquica' | 'staff' | 'externa';
}

/** Alguien que ocupa la jefatura del area por su cargo, pero no esta nombrado jefe. */
export interface SugerenciaJefe {
  empleadoId: number;
  nombre: string;
  cargo: string;
  usuarioId: number | null;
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
  sugerenciasJefe: SugerenciaJefe[];
  /** A quien reporta el area (y su jefe): el jefe del area de arriba. null = es la cabeza. */
  reportaA: { jefes: UsuarioFlujo[]; area: { id: number; nombre: string } } | null;
}

interface FlujoDto {
  empresa: string;
  /** Con rol "jefe de area" pero sin nadie a cargo en el organigrama. */
  jefesSinArea: UsuarioFlujo[];
  /** Tienen gente abajo pero no tienen usuario: no pueden aprobar, sus permisos suben. */
  sinUsuarioConGente: Array<{ empleadoId: number; nombre: string; cargo: string | null; aCargo: number }>;
  rrhh: UsuarioFlujo[];
  sinArea: number;
  areas: AreaFlujo[];
}

/** Lo que cada nodo del organigrama lleva adentro. */
interface Nodo {
  tipo: 'empresa' | 'area' | 'cargo' | 'sin-area';
  area?: AreaFlujo;
  cargo?: CargoFlujo;
  /** Area a la que pertenece el cargo (para mover a su gente). */
  areaId?: number;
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
 * quien los ocupa. Desde aca se administra la gente: arrastrar una persona a
 * otra area la mueve; tocar un area muestra sus jefes y sus personas, con
 * agregar, mover y quitar. En cada area se ve quien aprueba la primera etapa
 * de los permisos (jefe propio o heredado, ADR-023).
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
    MultiSelectModule,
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
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly cargando = signal(true);
  readonly rolLabel = ROL_LABEL;
  readonly maxNombres = MAX_NOMBRES;
  /** Dibujar tambien los cargos del catalogo que nadie ocupa. */
  readonly verVacantes = signal(true);

  // Modal del area (ADR-011: la configuracion va en modales)
  readonly editando = signal<AreaFlujo | null>(null);
  readonly nuevoJefeId = signal<number | null>(null);
  readonly nuevoEsSuplente = signal(false);
  readonly guardando = signal(false);
  readonly agregarIds = signal<number[]>([]);

  // Mover a una persona (boton o arrastre)
  readonly moviendo = signal<{ id: number; nombre: string; areaId: number | null } | null>(null);
  readonly destino = signal<number | null>(null);
  readonly arrastrando = signal<number | null>(null);
  readonly sobreArea = signal<number | 'sin-area' | null>(null);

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

  /** Areas como opciones de "mover a", en orden de arbol con sangria. */
  readonly opcionesAreas = computed(() => {
    const f = this.flujo();
    if (!f) return [];
    const salida: { id: number | null; etiqueta: string }[] = [];
    const ids = new Set(f.areas.map((a) => a.id));
    const vistos = new Set<number>();
    const bajar = (padreId: number | null, nivel: number) => {
      for (const a of f.areas
        .filter((x) => x.padreId === padreId && !vistos.has(x.id))
        .sort((x, y) => x.nombre.localeCompare(y.nombre))) {
        vistos.add(a.id);
        salida.push({ id: a.id, etiqueta: `${'  '.repeat(nivel)}${a.nombre}` });
        bajar(a.id, nivel + 1);
      }
    };
    bajar(null, 0);
    // Areas cuyo padre ya no existe: van al final, sin sangria.
    for (const a of f.areas) {
      if (!vistos.has(a.id) && (a.padreId === null || !ids.has(a.padreId))) {
        salida.push({ id: a.id, etiqueta: a.nombre });
      }
    }
    salida.push({ id: null, etiqueta: 'Sin area' });
    return salida;
  });

  /** Personas del area abierta en el modal. */
  readonly personasDelArea = computed(() => {
    const a = this.editando();
    if (!a) return [];
    return this.empleados()
      .filter((e) => e.activo && e.areaId === a.id)
      .sort((x, y) => x.nombre.localeCompare(y.nombre));
  });

  /** Gente que no esta en el area abierta, para agregarla (se ve de donde viene). */
  readonly candidatasAgregar = computed(() => {
    const a = this.editando();
    if (!a) return [];
    return this.empleados()
      .filter((e) => e.activo && e.areaId !== a.id)
      .map((e) => ({
        id: e.id,
        etiqueta: `${e.nombre} · ${e.sucursal.codigo}-${e.pin} · ${e.area ? e.area.nombre : 'sin area'}`,
      }));
  });

  readonly arbol = computed<TreeNode<Nodo>[]>(() => {
    const f = this.flujo();
    const verVacantes = this.verVacantes();
    if (!f) return [];
    const ids = new Set(f.areas.map((a) => a.id));
    // Cada area cuelga de la que depende; abajo del todo, sus cargos con la gente.
    const nodo = (area: AreaFlujo, vistos: Set<number>): TreeNode<Nodo> => {
      vistos.add(area.id);
      const hijas = f.areas
        .filter((h) => h.padreId === area.id && !vistos.has(h.id))
        .sort((x, y) => x.nombre.localeCompare(y.nombre))
        .map((h) => nodo(h, vistos));
      // Los cargos cuelgan del cargo al que reportan (Cajero → Jefe de Tesoreria →
      // Jefe de Adm. y Finanzas). Si se ocultan las vacantes, cada cargo sube
      // hasta su primer ancestro visible; sin ancestro, cuelga del area.
      const visibles = area.cargos.filter((c) => verVacantes || !c.vacante);
      const porNombre = new Map(area.cargos.map((c) => [c.nombre.toLowerCase(), c]));
      const padreVisible = (c: CargoFlujo): CargoFlujo | null => {
        const vistos = new Set<CargoFlujo>([c]);
        let actual = c.reportaA ? porNombre.get(c.reportaA.toLowerCase()) : undefined;
        while (actual && !vistos.has(actual)) {
          if (visibles.includes(actual)) return actual;
          vistos.add(actual);
          actual = actual.reportaA ? porNombre.get(actual.reportaA.toLowerCase()) : undefined;
        }
        return null;
      };
      const hijosDe = (padre: CargoFlujo | null) => visibles.filter((c) => padreVisible(c) === padre);
      const nodoCargo = (cargo: CargoFlujo, vistosC: Set<CargoFlujo>): TreeNode<Nodo> => {
        vistosC.add(cargo);
        const hijos = hijosDe(cargo)
          .filter((h) => !vistosC.has(h))
          .map((h) => nodoCargo(h, vistosC));
        const clases = [
          cargo.vacante ? 'gx-vacante' : '',
          cargo.relacion === 'staff' ? 'gx-staff' : '',
          cargo.relacion === 'externa' ? 'gx-externa' : '',
        ].filter(Boolean);
        return {
          key: `cargo-${area.id}-${cargo.nombre}`,
          type: 'cargo',
          data: { tipo: 'cargo', cargo, areaId: area.id, color: area.color },
          expanded: true,
          ...(clases.length ? { styleClass: clases.join(' ') } : {}),
          ...(hijos.length > 0 ? { children: hijos } : {}),
        };
      };
      const vistosC = new Set<CargoFlujo>();
      const cargos = hijosDe(null)
        .filter((c) => !vistosC.has(c))
        .map((c) => nodoCargo(c, vistosC));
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
    // Siempre presente: es donde se suelta a alguien para sacarlo de su area.
    hijos.push({
      key: 'sin-area',
      type: 'sin-area',
      data: { tipo: 'sin-area', personas: f.sinArea },
      expanded: true,
    });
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
      const [flujo, candidatos, empleados] = await Promise.all([
        this.api.get<FlujoDto>('/config/flujo-permisos'),
        this.api.get<UsuarioFlujo[]>('/config/candidatos-jefe'),
        this.api.get<EmpleadoDto[]>('/empleados'),
      ]);
      this.flujo.set(flujo);
      this.candidatos.set(candidatos);
      this.empleados.set(empleados);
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

  nombresDe(lista: UsuarioFlujo[]): string {
    return lista.map((u) => this.nombre(u)).join(', ');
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

  /** El jefe esta anotado en otra area que la que dirige: se avisa y se arregla con un clic. */
  desubicado(j: UsuarioFlujo, area: AreaFlujo): boolean {
    return j.empleadoId != null && j.empleadoAreaId != null && j.empleadoAreaId !== area.id;
  }

  /** Ids de empleados que son jefes del area abierta, para marcarlos en la lista. */
  readonly jefesDelArea = computed(() => {
    const a = this.editando();
    return new Set((a?.jefes ?? []).map((j) => j.empleadoId).filter((x): x is number => x != null));
  });

  cargoDe(e: EmpleadoDto): string | null {
    return this.cargoInfoDe(e)?.nombre ?? null;
  }

  private personaDe(e: EmpleadoDto): PersonaFlujo | null {
    const a = this.editando();
    if (!a) return null;
    for (const c of a.cargos) {
      const p = c.personas.find((x) => x.id === e.id);
      if (p) return p;
    }
    return null;
  }

  /** A quien reporta la persona, segun el organigrama. */
  jefeDirectoDe(e: EmpleadoDto): { nombres: string; via: string } | null {
    return this.personaDe(e)?.jefeDirecto ?? null;
  }

  /** Quien le aprueba los permisos, si no es el mismo que su jefe directo. */
  apruebaDistintoDe(e: EmpleadoDto): { nombres: string; via: string } | null {
    const p = this.personaDe(e);
    if (!p?.aprueba) return null;
    if (p.jefeDirecto && p.jefeDirecto.nombres === p.aprueba.nombres) return null;
    return p.aprueba;
  }

  nivelDe(c: CargoFlujo): string | null {
    return etiquetaNivel(c.nivel);
  }

  relacionDe(c: CargoFlujo): string | null {
    if (c.relacion === 'jerarquica') return null;
    return RELACIONES_CARGO.find((r) => r.clave === c.relacion)?.label ?? null;
  }

  cargoInfoDe(e: EmpleadoDto): CargoFlujo | null {
    const a = this.editando();
    if (!a) return null;
    return a.cargos.find((c) => c.personas.some((p) => p.id === e.id)) ?? null;
  }

  /** Nombra jefe con un clic a quien ya ocupa la jefatura por su cargo. */
  async nombrarJefe(area: AreaFlujo, usuarioId: number): Promise<void> {
    this.guardando.set(true);
    try {
      const r = await this.api.post<{ movido: boolean; ascendido: boolean }>(
        `/config/areas/${area.id}/jefes`,
        { usuarioId, esSuplente: false },
      );
      this.toast.add({
        severity: 'success',
        summary: `Jefe de ${area.nombre}`,
        detail: r.ascendido ? 'Nombrado · ahora tiene rol Jefe de area' : 'Nombrado',
        life: 6000,
      });
      if (this.editando()?.id === area.id) await this.recargarModal(area.id);
      else await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e, 'No se pudo nombrar') });
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------- modal del area ----------

  abrir(area: AreaFlujo): void {
    this.editando.set(area);
    this.nuevoJefeId.set(null);
    this.nuevoEsSuplente.set(false);
    this.agregarIds.set([]);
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
      const r = await this.api.post<{ movido: boolean; ascendido: boolean }>(
        `/config/areas/${area.id}/jefes`,
        { usuarioId, esSuplente: this.nuevoEsSuplente() },
      );
      const notas = [
        r.ascendido ? 'ahora tiene rol Jefe de area' : '',
        r.movido ? 'su registro paso a esta area' : '',
      ].filter(Boolean);
      this.toast.add({
        severity: 'success',
        summary: 'Jefe asignado',
        detail: notas.length ? `${area.nombre} · ${notas.join(' · ')}` : area.nombre,
        life: 6000,
      });
      await this.recargarModal(area.id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e, 'No se pudo asignar') });
    } finally {
      this.guardando.set(false);
    }
  }

  async quitarJefe(usuarioId: number): Promise<void> {
    const area = this.editando();
    if (!area) return;
    this.guardando.set(true);
    try {
      const r = await this.api.del<{ descendido: boolean }>(`/config/areas/${area.id}/jefes/${usuarioId}`);
      this.toast.add({
        severity: 'success',
        summary: 'Jefe quitado',
        detail: r.descendido ? 'Ya no dirige ninguna area: vuelve a rol Trabajador' : undefined,
        life: 6000,
      });
      await this.recargarModal(area.id);
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo quitar' });
    } finally {
      this.guardando.set(false);
    }
  }

  /** Suma al area a las personas marcadas en el selector. */
  async agregarPersonas(): Promise<void> {
    const area = this.editando();
    const ids = this.agregarIds();
    if (!area || ids.length === 0) return;
    this.guardando.set(true);
    try {
      for (const id of ids) await this.api.patch(`/empleados/${id}`, { areaId: area.id });
      this.toast.add({
        severity: 'success',
        summary: `${ids.length} ${ids.length === 1 ? 'persona agregada' : 'personas agregadas'} a ${area.nombre}`,
      });
      this.agregarIds.set([]);
      await this.recargarModal(area.id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e, 'No se pudo agregar') });
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------- mover / quitar ----------

  abrirMover(p: { id: number; nombre: string }, areaId: number | null): void {
    this.moviendo.set({ id: p.id, nombre: p.nombre, areaId });
    this.destino.set(areaId);
  }

  async confirmarMover(): Promise<void> {
    const m = this.moviendo();
    if (!m) return;
    await this.moverA(m.id, m.nombre, this.destino());
    this.moviendo.set(null);
  }

  /** Cambia el area de una persona (null = la deja sin area). */
  async moverA(empleadoId: number, nombre: string, areaId: number | null): Promise<void> {
    const actual = this.empleados().find((e) => e.id === empleadoId)?.areaId ?? null;
    if (actual === areaId) return;
    const destino =
      areaId === null ? 'sin area' : (this.flujo()?.areas.find((a) => a.id === areaId)?.nombre ?? '');
    this.guardando.set(true);
    try {
      await this.api.patch(`/empleados/${empleadoId}`, { areaId });
      this.toast.add({ severity: 'success', summary: `${nombre} → ${destino}` });
      const abierta = this.editando();
      await this.cargar();
      if (abierta) this.editando.set(this.flujo()?.areas.find((a) => a.id === abierta.id) ?? null);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo mover', detail: mensajeDe(e, 'Intenta de nuevo') });
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------- arrastrar y soltar ----------

  onDragStart(ev: DragEvent, p: PersonaFlujo): void {
    ev.dataTransfer?.setData('text/plain', String(p.id));
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
    this.arrastrando.set(p.id);
  }

  onDragEnd(): void {
    this.arrastrando.set(null);
    this.sobreArea.set(null);
  }

  onDragOver(ev: DragEvent, destino: number | 'sin-area'): void {
    if (this.arrastrando() === null) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    this.sobreArea.set(destino);
  }

  onDragLeave(destino: number | 'sin-area'): void {
    if (this.sobreArea() === destino) this.sobreArea.set(null);
  }

  async onDrop(ev: DragEvent, destino: number | null): Promise<void> {
    ev.preventDefault();
    const id = Number(ev.dataTransfer?.getData('text/plain')) || this.arrastrando();
    this.onDragEnd();
    if (!id) return;
    const p = this.empleados().find((e) => e.id === id);
    if (!p) return;
    await this.moverA(p.id, p.nombre, destino);
  }

  /** Refresca el mapa y deja el modal mostrando el area ya actualizada. */
  private async recargarModal(areaId: number): Promise<void> {
    await this.cargar();
    this.editando.set(this.flujo()?.areas.find((a) => a.id === areaId) ?? null);
    this.nuevoJefeId.set(null);
    this.nuevoEsSuplente.set(false);
  }
}

function mensajeDe(e: unknown, porDefecto: string): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : porDefecto;
}
