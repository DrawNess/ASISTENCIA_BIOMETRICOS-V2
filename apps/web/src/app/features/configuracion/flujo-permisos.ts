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
import { RELACIONES_CARGO, etiquetaNivel, type Rol } from '@asistencia/shared';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { ConfiguracionTabs } from './configuracion-tabs.service';
import { COLOR_SIN_AREA, contraste, pleno, suave } from '../../core/colores';

export interface UsuarioFlujo {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol?: Rol;
  cargo?: string | null;
  empleadoId?: number | null;
}

export interface PersonaFlujo {
  id: number;
  nombre: string;
  pin: string;
  sucursal: string;
  areaId: number | null;
  areaNombre: string | null;
  usuarioId: number | null;
  /** A quien reporta segun el organigrama (el cargo de arriba, o el jefe del area). */
  jefeDirecto: { nombres: string; via: string } | null;
  /** Quien aprueba sus permisos: el primero de la cadena que tiene usuario. */
  aprueba: { nombres: string; via: string } | null;
}

/** Una caja del organigrama: un cargo y quien lo ocupa. */
export interface CargoFlujo {
  nombre: string;
  areaId: number | null;
  areaNombre: string | null;
  color: string | null;
  jefatura: boolean;
  /** Cargo al que reporta: arma el arbol como el organigrama oficial. */
  reportaA: string | null;
  nivel: string | null;
  relacion: 'jerarquica' | 'staff' | 'externa';
  /** false = alguien tiene este cargo en su ficha pero no esta en el catalogo. */
  enCatalogo: boolean;
  vacante: boolean;
  personas: PersonaFlujo[];
}

interface FlujoDto {
  empresa: string;
  rrhh: UsuarioFlujo[];
  areas: Array<{ id: number; nombre: string; color: string | null }>;
  cargos: CargoFlujo[];
  sinCargo: PersonaFlujo[];
  /** Con rol "jefe de area" pero sin nadie a cargo en el organigrama. */
  rolJefeSinGente: UsuarioFlujo[];
  /** Tienen gente abajo pero no tienen usuario: no pueden aprobar, sus permisos suben. */
  sinUsuarioConGente: Array<{ empleadoId: number; nombre: string; cargo: string | null; aCargo: number }>;
}

/** Lo que cada nodo del organigrama lleva adentro. */
interface Nodo {
  tipo: 'empresa' | 'cargo' | 'sin-cargo';
  cargo?: CargoFlujo;
  empresa?: string;
  rrhh?: UsuarioFlujo[];
  personas?: PersonaFlujo[];
}

/** Cuantos nombres se listan en una caja antes de resumir con "+N". */
const MAX_NOMBRES = 6;

/**
 * El organigrama por cargos, como el oficial (ADR-024): cada cargo cuelga del
 * cargo al que reporta, el color es su area, y adentro va quien lo ocupa.
 * Desde aca se administra a la gente: arrastrar a una persona a otro cargo le
 * cambia el cargo (y el area va con el); tocar un cargo muestra quien lo
 * ocupa, a quien reporta y quien aprueba sus permisos. El rol de la app
 * (Trabajador, Jefe de area...) no se toca aca: se deriva solo de la cadena.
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
  ],
  templateUrl: './flujo-permisos.html',
})
export class FlujoPermisos implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  protected readonly tabs = inject(ConfiguracionTabs);

  readonly flujo = signal<FlujoDto | null>(null);
  readonly empleados = signal<EmpleadoDto[]>([]);
  /** Suplentes por cargo (del catalogo), para mostrarlos en el panel. */
  readonly suplentes = signal<Map<string, string[]>>(new Map());
  readonly cargando = signal(true);
  readonly maxNombres = MAX_NOMBRES;
  /** Dibujar tambien los cargos del catalogo que nadie ocupa. */
  readonly verVacantes = signal(true);

  // Panel del cargo (ADR-011: la configuracion va en modales)
  readonly editando = signal<CargoFlujo | null>(null);
  readonly guardando = signal(false);
  readonly agregarIds = signal<number[]>([]);

  // Mover a una persona a otro cargo (boton o arrastre)
  readonly moviendo = signal<{ id: number; nombre: string; cargo: string | null } | null>(null);
  readonly destino = signal<string | null>(null);
  readonly arrastrando = signal<number | null>(null);
  readonly sobreCargo = signal<string | null>(null);

  /** El contenedor con scroll horizontal: el arbol es mas ancho que la pantalla. */
  readonly lienzo = viewChild<ElementRef<HTMLDivElement>>('lienzo');

  readonly sinCargo = computed(() => this.flujo()?.sinCargo.length ?? 0);
  readonly fueraDeCatalogo = computed(() => this.flujo()?.cargos.filter((c) => !c.enCatalogo) ?? []);

  /** Cargos como opciones de "mover a", con su area; "Sin cargo" al final. */
  readonly opcionesCargos = computed(() => {
    const f = this.flujo();
    if (!f) return [];
    const salida = f.cargos
      .filter((c) => c.enCatalogo)
      .map((c) => ({ nombre: c.nombre, etiqueta: `${c.nombre} · ${c.areaNombre ?? 'sin area'}` }));
    salida.push({ nombre: SIN_CARGO, etiqueta: 'Sin cargo' });
    return salida;
  });

  /** Gente que no ocupa el cargo abierto, para sumarla (se ve de donde viene). */
  readonly candidatasAgregar = computed(() => {
    const c = this.editando();
    if (!c) return [];
    const yaEstan = new Set(c.personas.map((p) => p.id));
    return this.empleados()
      .filter((e) => e.activo && !yaEstan.has(e.id))
      .map((e) => ({
        id: e.id,
        etiqueta: `${e.nombre} · ${e.sucursal.codigo}-${e.pin} · ${e.area ? e.area.nombre : 'sin area'}`,
      }));
  });

  readonly arbol = computed<TreeNode<Nodo>[]>(() => {
    const f = this.flujo();
    const verVacantes = this.verVacantes();
    if (!f) return [];
    // Cada cargo cuelga del cargo al que reporta (Cajero → Jefe de Tesoreria →
    // Jefe de Adm. y Finanzas → Gerente General). Si se ocultan las vacantes,
    // cada cargo sube hasta su primer ancestro visible; sin ancestro, cuelga
    // de la empresa. Los cargos fuera del catalogo cuelgan de la jefatura de
    // su area, para que se vean cerca de donde deberian estar.
    const visibles = f.cargos.filter((c) => verVacantes || !c.vacante);
    const porNombre = new Map(f.cargos.map((c) => [c.nombre.toLowerCase(), c]));
    const jefaturaDe = (areaId: number | null) =>
      areaId === null ? undefined : visibles.find((c) => c.jefatura && c.areaId === areaId);
    const padreVisible = (c: CargoFlujo): CargoFlujo | null => {
      if (!c.enCatalogo) return jefaturaDe(c.areaId) ?? null;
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
    const nodo = (cargo: CargoFlujo, vistos: Set<CargoFlujo>): TreeNode<Nodo> => {
      vistos.add(cargo);
      const hijos = hijosDe(cargo)
        .filter((h) => !vistos.has(h))
        .map((h) => nodo(h, vistos));
      const clases = [
        `gx-area-${cargo.areaId ?? 'sin'}`,
        cargo.vacante ? 'gx-vacante' : '',
        cargo.relacion === 'staff' ? 'gx-staff' : '',
        cargo.relacion === 'externa' ? 'gx-externa' : '',
      ].filter(Boolean);
      return {
        key: `cargo-${cargo.nombre}`,
        type: 'cargo',
        data: { tipo: 'cargo', cargo },
        expanded: true,
        ...(clases.length ? { styleClass: clases.join(' ') } : {}),
        ...(hijos.length > 0 ? { children: hijos } : {}),
      };
    };
    const vistos = new Set<CargoFlujo>();
    const hijos: TreeNode<Nodo>[] = hijosDe(null)
      .filter((c) => !vistos.has(c))
      .map((c) => nodo(c, vistos));
    // Siempre presente: es donde se suelta a alguien para sacarle el cargo.
    hijos.push({
      key: 'sin-cargo',
      type: 'sin-cargo',
      data: { tipo: 'sin-cargo', personas: f.sinCargo },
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
      const [flujo, empleados, catalogo] = await Promise.all([
        this.api.get<FlujoDto>('/config/flujo-permisos'),
        this.api.get<EmpleadoDto[]>('/empleados'),
        this.api.get<Array<{ nombre: string; suplentesNombres?: string[] }>>('/cargos'),
      ]);
      this.flujo.set(flujo);
      this.empleados.set(empleados);
      this.suplentes.set(new Map(catalogo.map((c) => [c.nombre.toLowerCase(), c.suplentesNombres ?? []])));
      this.pintarAreas(flujo.areas);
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

  readonly suave = suave;
  readonly pleno = pleno;
  readonly contraste = contraste;

  /**
   * Cada caja del organigrama va del color de su area (fondo suave, borde
   * pleno). El nodo lo dibuja PrimeNG y solo acepta una clase, asi que las
   * reglas por area se escriben en una hoja de estilos propia.
   */
  private pintarAreas(areas: Array<{ id: number; color: string | null }>): void {
    const id = 'gx-areas-css';
    let hoja = document.getElementById(id) as HTMLStyleElement | null;
    if (!hoja) {
      hoja = document.createElement('style');
      hoja.id = id;
      document.head.appendChild(hoja);
    }
    const regla = (clase: string, color: string) =>
      `.gx-flujo .p-organizationchart-node.${clase}{border-color:${color};}`;
    hoja.textContent = [
      ...areas.map((a) => regla(`gx-area-${a.id}`, pleno(a.color))),
      regla('gx-area-sin', COLOR_SIN_AREA),
    ].join('\n');
  }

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

  /** Los primeros nombres de una caja; el resto se resume. */
  visibles(c: CargoFlujo): PersonaFlujo[] {
    return c.personas.slice(0, MAX_NOMBRES);
  }

  resto(c: CargoFlujo): number {
    return Math.max(0, c.personas.length - MAX_NOMBRES);
  }

  nivelDe(c: CargoFlujo): string | null {
    return etiquetaNivel(c.nivel);
  }

  relacionDe(c: CargoFlujo): string | null {
    if (c.relacion === 'jerarquica') return null;
    return RELACIONES_CARGO.find((r) => r.clave === c.relacion)?.label ?? null;
  }

  suplentesDe(c: CargoFlujo): string | null {
    const s = this.suplentes().get(c.nombre.toLowerCase()) ?? [];
    return s.length > 0 ? s.join(', ') : null;
  }

  /** Alguien esta en este cargo pero su registro quedo en otra area que la del cargo. */
  enOtraArea(p: PersonaFlujo, c: CargoFlujo): boolean {
    return c.areaId !== null && p.areaId !== c.areaId;
  }

  /** A que cargo reporta y quien lo ocupa hoy (o vacante). */
  reportaInfo(c: CargoFlujo): { cargo: string; titulares: string | null } | null {
    if (!c.reportaA) return null;
    const padre = this.flujo()?.cargos.find((x) => x.nombre.toLowerCase() === c.reportaA!.toLowerCase());
    return {
      cargo: c.reportaA,
      titulares: padre && padre.personas.length > 0 ? padre.personas.map((p) => p.nombre).join(', ') : null,
    };
  }

  /** Quien aprueba los permisos de la gente de este cargo (todos comparten cadena). */
  apruebaDe(c: CargoFlujo): { nombres: string; via: string } | null {
    return c.personas[0]?.aprueba ?? null;
  }

  // ---------- panel del cargo ----------

  abrir(cargo: CargoFlujo): void {
    this.editando.set(cargo);
    this.agregarIds.set([]);
  }

  /** Suma al cargo a las personas marcadas en el selector. */
  async agregarPersonas(): Promise<void> {
    const c = this.editando();
    const ids = this.agregarIds();
    if (!c || ids.length === 0) return;
    this.guardando.set(true);
    try {
      for (const id of ids) await this.api.patch(`/empleados/${id}/cargo`, { cargo: c.nombre });
      this.toast.add({
        severity: 'success',
        summary: `${ids.length} ${ids.length === 1 ? 'persona' : 'personas'} → ${c.nombre}`,
        detail: c.areaNombre ? `Pasan al area ${c.areaNombre}` : undefined,
      });
      this.agregarIds.set([]);
      await this.recargarPanel(c.nombre);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(e, 'No se pudo agregar') });
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------- mover / quitar ----------

  abrirMover(p: { id: number; nombre: string }, cargo: string | null): void {
    this.moviendo.set({ id: p.id, nombre: p.nombre, cargo });
    this.destino.set(cargo ?? SIN_CARGO);
  }

  async confirmarMover(): Promise<void> {
    const m = this.moviendo();
    if (!m) return;
    const d = this.destino();
    await this.cambiarCargo(m.id, m.nombre, d === SIN_CARGO ? null : d);
    this.moviendo.set(null);
  }

  /** Cambia el cargo de una persona (null = se lo saca). El area va con el cargo. */
  async cambiarCargo(empleadoId: number, nombre: string, cargo: string | null): Promise<void> {
    this.guardando.set(true);
    try {
      const r = await this.api.patch<{ cargo: string | null; area: { nombre: string } | null }>(
        `/empleados/${empleadoId}/cargo`,
        { cargo },
      );
      this.toast.add({
        severity: 'success',
        summary: `${nombre} → ${r.cargo ?? 'sin cargo'}`,
        detail: r.area ? `Area: ${r.area.nombre}` : undefined,
      });
      const abierto = this.editando();
      await this.cargar();
      if (abierto) this.editando.set(this.flujo()?.cargos.find((c) => c.nombre === abierto.nombre) ?? null);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: mensajeDe(e, 'Intenta de nuevo') });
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
    this.sobreCargo.set(null);
  }

  onDragOver(ev: DragEvent, destino: string): void {
    if (this.arrastrando() === null) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    this.sobreCargo.set(destino);
  }

  onDragLeave(destino: string): void {
    if (this.sobreCargo() === destino) this.sobreCargo.set(null);
  }

  async onDrop(ev: DragEvent, cargo: string | null): Promise<void> {
    ev.preventDefault();
    const id = Number(ev.dataTransfer?.getData('text/plain')) || this.arrastrando();
    this.onDragEnd();
    if (!id) return;
    const p = this.personaPorId(id);
    if (!p) return;
    const actual = this.cargoDe(id);
    if ((actual ?? null) === (cargo ?? null)) return;
    await this.cambiarCargo(p.id, p.nombre, cargo);
  }

  private personaPorId(id: number): PersonaFlujo | null {
    const f = this.flujo();
    if (!f) return null;
    for (const c of f.cargos) {
      const p = c.personas.find((x) => x.id === id);
      if (p) return p;
    }
    return f.sinCargo.find((x) => x.id === id) ?? null;
  }

  private cargoDe(id: number): string | null {
    return this.flujo()?.cargos.find((c) => c.personas.some((p) => p.id === id))?.nombre ?? null;
  }

  /** Refresca el mapa y deja el panel mostrando el cargo ya actualizado. */
  private async recargarPanel(nombre: string): Promise<void> {
    await this.cargar();
    this.editando.set(this.flujo()?.cargos.find((c) => c.nombre === nombre) ?? null);
  }
}

/** Valor del selector de "mover a" que significa sacarle el cargo. */
const SIN_CARGO = '__sin_cargo__';

function mensajeDe(e: unknown, porDefecto: string): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : porDefecto;
}
