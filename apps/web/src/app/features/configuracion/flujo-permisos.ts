import {
  Component,
  DestroyRef,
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
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { CheckboxModule } from 'primeng/checkbox';
import { RELACIONES_CARGO, etiquetaNivel, type Rol } from '@asistencia/shared';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { ConfiguracionTabs } from './configuracion-tabs.service';
import { contraste, pleno, suave } from '../../core/colores';
import { Avatar } from '../../core/avatar';
import { ANCHO_CAJA, CABECERA, MAX_PERSONAS, armarLienzo, type CajaOrg } from './organigrama-lienzo';

export interface UsuarioFlujo {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol?: Rol;
  cargo?: string | null;
  empleadoId?: number | null;
  /** Foto de perfil (la de su ficha). */
  fotoUrl?: string | null;
}

export interface PersonaFlujo {
  id: number;
  nombre: string;
  pin: string;
  sucursal: string;
  areaId: number | null;
  areaNombre: string | null;
  usuarioId: number | null;
  /** Foto de perfil (la de su ficha): el organigrama muestra la cara de cada uno. */
  fotoUrl: string | null;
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
  /** El cargo que da el visto bueno (ADR-097): la linea punteada. */
  vistoBuenoDe: string | null;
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

/** Cuantos nombres se listan en una caja antes de resumir con "+N". */
const MAX_NOMBRES = 6;

/**
 * El organigrama por cargos, dibujado como el oficial (ADR-024, v13 en
 * ADR-098): una franja por nivel, cada cargo del color de su area colgando del
 * cargo al que reporta, staff y externos al costado con linea discontinua, y
 * la red de sucursales en columnas con el visto bueno punteado. Desde aca se
 * administra a la gente: arrastrar a una persona a otro cargo le cambia el
 * cargo (y el area va con el); tocar un cargo muestra quien lo ocupa, a quien
 * reporta y quien aprueba sus permisos. El rol de la app (Trabajador, Jefe de
 * area...) no se toca aca: se deriva solo de la cadena.
 *
 * El dibujo lo calcula organigrama-lienzo.ts (cajas y lineas en SVG): sin
 * dependencia de grafos (ADR-012).
 */
@Component({
  selector: 'app-flujo-permisos',
  imports: [
    FormsModule,
    DialogModule,
    ButtonModule,
    SelectModule,
    MultiSelectModule,
    CheckboxModule,
    Avatar,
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
  /** La persona que se esta llevando y el cargo (o "Sin cargo") que tiene abajo. */
  readonly arrastrando = signal<number | null>(null);
  readonly sobreCargo = signal<string | null>(null);
  /** La etiqueta que sigue al puntero mientras se lleva a alguien. */
  readonly llevando = signal<{ persona: PersonaFlujo; x: number; y: number } | null>(null);
  private agarre: {
    persona: PersonaFlujo;
    desde: string | null;
    x: number;
    y: number;
    /** Ya se la puede llevar: se tomo del asa o se mantuvo apretada un momento. */
    lista: boolean;
    reloj: ReturnType<typeof setTimeout> | null;
  } | null = null;
  /** La persona que se mantuvo apretada y ya esta lista para llevar. */
  readonly levantada = signal<number | null>(null);
  private puntero = { x: 0, y: 0 };
  private autoDesplazar = 0;
  readonly claveSinCargo = SIN_CARGO;
  /** El ultimo cambio hecho arrastrando, para deshacerlo (unos segundos): el cargo y el area de antes. */
  readonly deshacer = signal<{
    id: number;
    nombre: string;
    antes: string | null;
    areaAntes: number | null;
    ahora: string | null;
  } | null>(null);
  private reloj: ReturnType<typeof setTimeout> | null = null;

  /** El marco con scroll: el organigrama es mas grande que la pantalla. */
  readonly marco = viewChild<ElementRef<HTMLDivElement>>('marco');
  /** Zoom del dibujo (1 = tamaño real). */
  readonly zoom = signal(0.85);
  /** Moviendo el dibujo con la mano (arrastrando el fondo). */
  readonly paneando = signal(false);
  /** La mano: que puntero la lleva (con dos dedos, solo el primero) y desde donde. */
  private pan: { id: number; x: number; y: number; izq: number; arriba: number; movio: boolean } | null = null;
  /** A donde tiene que quedar el scroll tras el zoom de este cuadro (varios giros seguidos se suman). */
  private objetivo: { izq: number; arriba: number } | null = null;
  private cuadro = 0;
  private centrado = false;
  /** Despues de mover el dibujo o soltar a alguien, el click que llega no abre el cargo. */
  private ignorarClick = false;
  readonly anchoCaja = ANCHO_CAJA;
  readonly cabecera = CABECERA;
  /** La columna fija con los nombres de los niveles. */
  readonly anchoRotulos = 132;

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

  /** Cajas, lineas, franjas y la red de sucursales, ya ubicadas. */
  readonly lienzo = computed(() => {
    const f = this.flujo();
    return f ? armarLienzo(f.cargos, this.verVacantes()) : null;
  });

  /** Las areas que aparecen, para la leyenda de colores. */
  readonly areasLeyenda = computed(() => {
    const f = this.flujo();
    if (!f) return [];
    const usadas = new Set(f.cargos.map((c) => c.areaId));
    return f.areas.filter((a) => usadas.has(a.id));
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.terminarLlevar();
      if (this.reloj) clearTimeout(this.reloj);
    });
  }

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
    } finally {
      this.cargando.set(false);
    }
  }

  /**
   * El dibujo es mas ancho que la pantalla y la cabeza (Gerente General) queda
   * hacia el medio. Se centra recien cuando el contenedor es visible: la
   * pestaña de Configuracion puede estar oculta al cargar y ahi el ancho es 0.
   */
  private readonly centrar = effect((onCleanup) => {
    // Una sola vez: despues de mover a alguien o deshacer, el dibujo queda donde estaba.
    const el = this.marco()?.nativeElement;
    if (!el || this.centrado) return;
    const io = new IntersectionObserver((entradas) => {
      const visible = entradas.some((e) => e.isIntersecting) && el.clientWidth > 0;
      if (!visible) return;
      el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
      this.centrado = true;
      io.disconnect();
    });
    io.observe(el);
    onCleanup(() => io.disconnect());
  });

  // ---------- moverse por el dibujo: la mano y la rueda ----------

  /** Que entre todo el organigrama en el marco. */
  ajustar(): void {
    const el = this.marco()?.nativeElement;
    const l = this.lienzo();
    if (!el || !l) return;
    const z = Math.min((el.clientWidth - this.anchoRotulos) / l.ancho, el.clientHeight / l.alto, 1);
    this.zoom.set(Math.max(ZOOM_MIN, Math.floor(z * 100) / 100));
    requestAnimationFrame(() => el.scrollTo({ left: 0, top: 0 }));
  }

  /** Los botones + y -: acercan sobre el centro de lo que se ve. */
  acercar(paso: number): void {
    const el = this.marco()?.nativeElement;
    if (!el) return;
    this.zoomEn(this.zoom() + paso, el.clientWidth / 2, el.clientHeight / 2);
  }

  /**
   * La rueda del raton acerca o aleja donde esta el puntero (pedido del
   * usuario). Con Ctrl (o el pellizco del trackpad) tambien; dos dedos en el
   * trackpad y Shift + rueda mueven el dibujo.
   */
  alRodar(ev: WheelEvent): void {
    const el = this.marco()?.nativeElement;
    if (!el) return;
    ev.preventDefault();
    const zoom = ev.ctrlKey || ev.metaKey || (!ev.shiftKey && !esTrackpad(ev));
    if (!zoom) {
      const deCostado = ev.shiftKey && ev.deltaX === 0;
      el.scrollLeft += deCostado ? ev.deltaY : ev.deltaX;
      el.scrollTop += deCostado ? 0 : ev.deltaY;
      return;
    }
    const r = el.getBoundingClientRect();
    const factor = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0015));
    this.zoomEn(this.zoom() * factor, ev.clientX - r.left, ev.clientY - r.top);
  }

  /**
   * Cambia el zoom dejando quieto el punto (mx, my) del marco. El scroll se
   * ajusta en el proximo cuadro (cuando el dibujo ya tiene su tamaño nuevo); si
   * llegan varios giros antes, cada uno parte de donde va a quedar, no del
   * scroll viejo, asi el punto no se corre.
   */
  private zoomEn(nuevo: number, mx: number, my: number): void {
    const el = this.marco()?.nativeElement;
    const antes = this.zoom();
    const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(nuevo * 1000) / 1000));
    if (!el || z === antes) return;
    const base = this.objetivo ?? { izq: el.scrollLeft, arriba: el.scrollTop };
    const px = (base.izq + mx - this.anchoRotulos) / antes;
    const py = (base.arriba + my) / antes;
    this.zoom.set(z);
    this.objetivo = { izq: px * z + this.anchoRotulos - mx, arriba: py * z - my };
    if (this.cuadro) return;
    this.cuadro = requestAnimationFrame(() => {
      const o = this.objetivo;
      this.cuadro = 0;
      this.objetivo = null;
      if (!o) return;
      el.scrollLeft = o.izq;
      el.scrollTop = o.arriba;
    });
  }

  /** La mano: apretar el fondo (o una caja) y arrastrar mueve el dibujo. */
  alPresionar(ev: PointerEvent): void {
    const el = this.marco()?.nativeElement;
    // Con dos dedos manda el primero: el segundo no reemplaza el punto de partida.
    if (ev.button !== 0 || this.agarre || this.pan || !el) return;
    this.pan = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, izq: el.scrollLeft, arriba: el.scrollTop, movio: false };
  }

  alMover(ev: PointerEvent): void {
    const p = this.pan;
    const el = this.marco()?.nativeElement;
    if (!p || !el || ev.pointerId !== p.id) return;
    // Se solto afuera del marco antes de arrastrar (sin captura): la mano se suelta.
    if (ev.buttons === 0) {
      this.alSoltar(ev);
      return;
    }
    const dx = ev.clientX - p.x;
    const dy = ev.clientY - p.y;
    if (!p.movio) {
      // Un toque no es arrastrar: asi el click en una caja la sigue abriendo.
      if (Math.hypot(dx, dy) < 4) return;
      p.movio = true;
      this.paneando.set(true);
      el.setPointerCapture(ev.pointerId);
    }
    el.scrollLeft = p.izq - dx;
    el.scrollTop = p.arriba - dy;
  }

  alSoltar(ev: PointerEvent): void {
    if (!this.pan || ev.pointerId !== this.pan.id) return;
    if (this.pan.movio) this.saltarClick();
    this.pan = null;
    this.paneando.set(false);
  }

  /** Tocar una caja abre el cargo, salvo que se haya movido el dibujo o soltado a alguien. */
  tocarCaja(c: CargoFlujo): void {
    if (this.ignorarClick) return;
    this.abrir(c);
  }

  private saltarClick(): void {
    this.ignorarClick = true;
    setTimeout(() => (this.ignorarClick = false));
  }

  readonly suave = suave;
  readonly pleno = pleno;
  readonly contraste = contraste;

  /** Lo que va debajo del nombre del cargo: la sede (en la red), staff o externo. */
  subtitulo(c: CajaOrg): string {
    if (c.sede) return c.sede;
    if (c.cargo.relacion === 'staff') return 'Staff';
    if (c.cargo.relacion === 'externa') return 'Externo · sin nivel';
    if (!c.cargo.enCatalogo) return 'Fuera del catálogo';
    return c.cargo.jefatura ? 'Jefatura del área' : (c.cargo.areaNombre ?? '');
  }

  nombre(u: UsuarioFlujo): string {
    return u.nombreCompleto?.trim() || u.email;
  }

  nombresDe(lista: UsuarioFlujo[]): string {
    return lista.map((u) => this.nombre(u)).join(', ');
  }

  /** Los primeros nombres de una caja del dibujo; el resto se resume. */
  visiblesCaja(c: CajaOrg): PersonaFlujo[] {
    return c.personas.slice(0, MAX_PERSONAS);
  }

  restoCaja(c: CajaOrg): number {
    return Math.max(0, c.personas.length - MAX_PERSONAS);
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

  /**
   * Cambia el cargo de una persona (null = se lo saca). El area va con el cargo.
   * Con `antes` (el cargo y el area que tenia), en vez del aviso se ofrece deshacerlo.
   */
  async cambiarCargo(
    empleadoId: number,
    nombre: string,
    cargo: string | null,
    antes?: { cargo: string | null; areaId: number | null },
  ): Promise<{ area: { id: number } | null } | null> {
    this.guardando.set(true);
    try {
      const r = await this.api.patch<{ cargo: string | null; area: { id: number; nombre: string } | null }>(
        `/empleados/${empleadoId}/cargo`,
        { cargo },
      );
      if (antes !== undefined) {
        this.deshacer.set({ id: empleadoId, nombre, antes: antes.cargo, areaAntes: antes.areaId, ahora: r.cargo });
        if (this.reloj) clearTimeout(this.reloj);
        this.reloj = setTimeout(() => this.deshacer.set(null), 10_000);
      } else {
        this.toast.add({
          severity: 'success',
          summary: `${nombre} → ${r.cargo ?? 'sin cargo'}`,
          detail: r.area ? `Area: ${r.area.nombre}` : undefined,
        });
      }
      const abierto = this.editando();
      await this.cargar();
      if (abierto) this.editando.set(this.flujo()?.cargos.find((c) => c.nombre === abierto.nombre) ?? null);
      return r;
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: mensajeDe(e, 'Intenta de nuevo') });
      return null;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * Vuelve el cargo y tambien el area: sacarle el cargo (o darle uno fuera del
   * catalogo) deja el area como esta, y la cadena de quien no tiene cargo
   * arranca en la jefatura de su area.
   */
  async deshacerUltimo(): Promise<void> {
    const d = this.deshacer();
    if (!d) return;
    this.deshacer.set(null);
    const r = await this.cambiarCargo(d.id, d.nombre, d.antes);
    if (!r || (r.area?.id ?? null) === d.areaAntes) return;
    try {
      await this.api.patch(`/empleados/${d.id}`, { areaId: d.areaAntes });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo volver el área', detail: mensajeDe(e, 'Corrígela desde su ficha') });
    }
  }

  // ---------- llevar a una persona a otro cargo ----------

  /**
   * Llevar a una persona a otro cargo: se la toma del asa (o se la mantiene
   * apretada un momento) y se la arrastra; una etiqueta con su nombre sigue al
   * puntero, la caja de abajo se marca y al soltar cambia de cargo (con
   * Deshacer). Arrastrar sobre un nombre sin tomarlo mueve el dibujo, como en
   * el resto del marco: asi nadie cambia de cargo por querer moverse. Cerca
   * del borde, el dibujo se corre solo; Escape cancela. Con eventos de
   * puntero (no el arrastre del navegador): anda con el zoom y en pantallas
   * tactiles.
   */
  tomar(ev: PointerEvent, p: PersonaFlujo, desde: string | null, conAsa = false): void {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const a: NonNullable<typeof this.agarre> = { persona: p, desde, x: ev.clientX, y: ev.clientY, lista: conAsa, reloj: null };
    if (!conAsa) {
      a.reloj = setTimeout(() => {
        if (this.agarre !== a) return;
        a.lista = true;
        this.levantada.set(p.id);
      }, MANTENER_MS);
    }
    this.agarre = a;
    window.addEventListener('pointermove', this.alLlevar);
    window.addEventListener('pointerup', this.alDejar);
    window.addEventListener('pointercancel', this.cancelarLlevar);
    window.addEventListener('keydown', this.alTecla);
  }

  private readonly alLlevar = (ev: PointerEvent): void => {
    const a = this.agarre;
    if (!a) return;
    this.puntero = { x: ev.clientX, y: ev.clientY };
    if (!this.llevando()) {
      if (Math.hypot(ev.clientX - a.x, ev.clientY - a.y) < 5) return;
      if (!a.lista) {
        // Se movio antes de tomarla: es la mano, mueve el dibujo.
        const el = this.marco()?.nativeElement;
        this.terminarLlevar();
        if (el) this.pan = { id: ev.pointerId, x: a.x, y: a.y, izq: el.scrollLeft, arriba: el.scrollTop, movio: false };
        return;
      }
      this.arrastrando.set(a.persona.id);
      this.autoDesplazar = requestAnimationFrame(this.correrBorde);
    }
    this.llevando.set({ persona: a.persona, x: ev.clientX, y: ev.clientY });
    this.sobreCargo.set(this.destinoEn(ev.clientX, ev.clientY));
  };

  private readonly alDejar = (ev: PointerEvent): void => {
    const a = this.agarre;
    const llevaba = this.llevando() !== null;
    const destino = llevaba ? this.destinoEn(ev.clientX, ev.clientY) : null;
    this.terminarLlevar();
    // Un toque sin arrastrar sigue siendo un click (abre el cargo); si se la
    // mantuvo apretada y no se la llevo, no.
    if (a?.lista && !llevaba) this.saltarClick();
    if (!a || !llevaba) return;
    this.saltarClick();
    if (destino === null) return;
    const cargo = destino === SIN_CARGO ? null : destino;
    if ((a.desde ?? null) === cargo) return;
    void this.cambiarCargo(a.persona.id, a.persona.nombre, cargo, { cargo: a.desde, areaId: a.persona.areaId });
  };

  private readonly cancelarLlevar = (): void => this.terminarLlevar();

  private readonly alTecla = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') this.terminarLlevar();
  };

  /**
   * Cerca del borde del marco, el dibujo se corre solo para llegar a otros
   * cargos; cerca del borde de la ventana, la pagina (para llegar a "Sin cargo").
   */
  private readonly correrBorde = (): void => {
    const el = this.marco()?.nativeElement;
    if (!this.agarre || !el) return;
    const r = el.getBoundingClientRect();
    const { x, y } = this.puntero;
    const vel = (d: number) => (d < BORDE ? Math.ceil((BORDE - d) / 4) : 0);
    let corrio = false;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const dx = vel(r.right - x) - vel(x - r.left - this.anchoRotulos);
      const dy = vel(r.bottom - y) - vel(y - r.top);
      if (dx || dy) {
        el.scrollLeft += dx;
        el.scrollTop += dy;
        corrio = true;
      }
    }
    const dv = vel(window.innerHeight - y) - vel(y);
    if (dv && (y < BORDE || y > window.innerHeight - BORDE)) {
      window.scrollBy(0, dv);
      corrio = true;
    }
    if (corrio) this.sobreCargo.set(this.destinoEn(x, y));
    this.autoDesplazar = requestAnimationFrame(this.correrBorde);
  };

  /** El cargo (o "Sin cargo") que esta bajo el puntero. */
  private destinoEn(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-destino]');
    return el?.dataset['destino'] ?? null;
  }

  private terminarLlevar(): void {
    window.removeEventListener('pointermove', this.alLlevar);
    window.removeEventListener('pointerup', this.alDejar);
    window.removeEventListener('pointercancel', this.cancelarLlevar);
    window.removeEventListener('keydown', this.alTecla);
    cancelAnimationFrame(this.autoDesplazar);
    if (this.agarre?.reloj) clearTimeout(this.agarre.reloj);
    this.agarre = null;
    this.levantada.set(null);
    this.llevando.set(null);
    this.arrastrando.set(null);
    this.sobreCargo.set(null);
  }

  /** A donde se esta por soltar, para la etiqueta que sigue al puntero. */
  destinoTexto(): string {
    const d = this.sobreCargo();
    if (d === SIN_CARGO) return 'Sin cargo';
    return d ?? 'suelta sobre un cargo';
  }

  /** Refresca el mapa y deja el panel mostrando el cargo ya actualizado. */
  private async recargarPanel(nombre: string): Promise<void> {
    await this.cargar();
    this.editando.set(this.flujo()?.cargos.find((c) => c.nombre === nombre) ?? null);
  }
}

/** Valor del selector de "mover a" (y del destino al soltar) que significa sacarle el cargo. */
const SIN_CARGO = '__sin_cargo__';
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 1.6;
/** A cuantos px del borde del marco el dibujo empieza a correrse solo al llevar a alguien. */
const BORDE = 60;
/** Cuanto hay que mantener apretada a una persona (sin el asa) para tomarla. */
const MANTENER_MS = 350;

/**
 * Si el giro viene de un trackpad (dos dedos) y no de la rueda del raton: la
 * rueda da saltos grandes y enteros, de a uno por vez; el trackpad, pasos chicos
 * o de costado. No hay forma exacta de saberlo: es lo mejor que da el navegador.
 */
function esTrackpad(ev: WheelEvent): boolean {
  if (ev.deltaMode !== 0) return false;
  return ev.deltaX !== 0 || !Number.isInteger(ev.deltaY) || Math.abs(ev.deltaY) < 40;
}

function mensajeDe(e: unknown, porDefecto: string): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : porDefecto;
}
