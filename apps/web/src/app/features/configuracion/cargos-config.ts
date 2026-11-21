import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { MultiSelectModule } from 'primeng/multiselect';
import { DialogModule } from 'primeng/dialog';
import { NIVELES_ORGANIZACIONALES, RELACIONES_CARGO, etiquetaNivel } from '@asistencia/shared';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { ConfiguracionTabs } from './configuracion-tabs.service';
import { pleno, suave } from '../../core/colores';

/** Un cargo del catalogo: a que area pertenece, si es su jefatura, a que cargo reporta y quien lo cubre. */
export interface CargoDto {
  nombre: string;
  areaId: number | null;
  jefatura: boolean;
  reportaA: string | null;
  nivel: string | null;
  relacion: 'jerarquica' | 'staff' | 'externa';
  /** Usuarios que cubren el cargo (aprueban junto al titular, o en su lugar si esta vacante). */
  suplentes: number[];
  /** El cargo que da el visto bueno antes del jefe, en la misma sede (ADR-097). */
  vistoBuenoDe?: string | null;
  /** Los cargos que se enteran cuando se aprueba un permiso de este (ADR-099). */
  avisarA?: string[];
  areaNombre?: string | null;
  suplentesNombres?: string[];
  /** El catalogo se copia del organigrama del ERP (ADR-131): lo de la estructura se cambia alla. */
  deErp?: boolean;
  /** El visto bueno tambien viene del organigrama del ERP (sus vinculos de visto bueno previo). */
  vistoBuenoDelErp?: boolean;
}

interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
}

interface UsuarioElegible {
  id: number;
  nombreCompleto: string | null;
  email: string;
}

/** Lo que se edita en la ficha de un cargo (nuevo o existente). */
interface Borrador {
  original: CargoDto | null;
  nombre: string;
  areaId: number | null;
  reportaA: string | null;
  nivel: string | null;
  relacion: 'jerarquica' | 'staff' | 'externa';
  jefatura: boolean;
  suplentes: number[];
  vistoBuenoDe: string | null;
  avisarA: string[];
  personas: number[];
}

interface Grupo {
  area: AreaDto | null;
  cargos: CargoDto[];
}

/**
 * Paso 2 del organigrama: los cargos. Una lista por area con cada cargo, a
 * quien reporta y quien lo ocupa; tocar un cargo abre su ficha, donde se
 * edita todo junto (nombre, area, reporta a, nivel, relacion, jefatura,
 * suplente y personas). Renombrar arrastra a las fichas de la gente y a
 * quien reportaba a el. Los cambios se guardan al confirmar la ficha.
 */
@Component({
  selector: 'app-cargos-config',
  imports: [FormsModule, ButtonModule, InputTextModule, TextareaModule, SelectModule, CheckboxModule, MultiSelectModule, DialogModule],
  template: `
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div class="max-w-2xl">
        <div class="text-gx-muted text-[0.62rem] font-semibold tracking-wider uppercase">Paso 2 de 3</div>
        <p class="text-gx-muted mt-1 text-sm">
          La estructura y la gente. Cada cargo dice a que cargo <b class="text-gx-ink">reporta</b>,
          en que area esta (su color) y quienes lo <b class="text-gx-ink">ocupan</b>. Quien esta
          arriba aprueba permisos y ve tareas de los de abajo; el suplente cubre el cargo si esta
          vacante o el titular no esta. Toca un cargo para editarlo.
        </p>
      </div>
      @if (!deErp()) {
        <div class="flex gap-2">
          <p-button label="Pegar varios" icon="pi pi-list" [outlined]="true" (onClick)="abrirVarios()" />
          <p-button label="Nuevo cargo" icon="pi pi-plus" (onClick)="nuevo()" />
        </div>
      }
    </div>
    @if (deErp()) {
      <p class="text-gx-muted mb-4 text-sm">
        <i class="pi pi-lock"></i> Los cargos vienen del <b class="text-gx-ink">organigrama del ERP</b>: el nombre, el área,
        a quién reporta, el nivel, la relación, la jefatura, quién lo ocupa{{ vistoBuenoDelErp() ? ' y el visto bueno' : '' }} se cambian
        allá y llegan solos. Aquí se cambian los suplentes{{ vistoBuenoDelErp() ? '' : ', el visto bueno' }} y a quién se avisa.
      </p>
    }

    @if (!cargando() && lista().length > 0) {
      <!-- La lista fija de la matriz: todo permiso aprobado se avisa a estos, sea de quien sea (ADR-099) -->
      <div class="gx-card mb-3 flex flex-wrap items-end gap-3">
        <div class="min-w-60 flex-1">
          <div class="text-gx-heading text-sm font-bold">Todo permiso aprobado se avisa a</div>
          <p class="text-gx-muted m-0 mt-0.5 text-xs">
            Además del área de cada cargo ("Avisar también a"). RR.HH. ya se entera siempre: le llega para registrarlo.
          </p>
        </div>
        <label class="flex min-w-60 flex-1 flex-col gap-1">
          <span class="text-gx-muted text-xs font-semibold">Cargos</span>
          <p-multiselect appendTo="body" [options]="opcionesTodos()" optionLabel="etiqueta" optionValue="nombre" [ngModel]="avisosFijos().cargos" (ngModelChange)="avisosFijos.set({ cargos: $event, usuarioIds: avisosFijos().usuarioIds })" [filter]="true" filterBy="etiqueta" display="chip" placeholder="Ej.: Gerente General" styleClass="w-full" [maxSelectedLabels]="4" />
        </label>
        <label class="flex min-w-60 flex-1 flex-col gap-1">
          <span class="text-gx-muted text-xs font-semibold">Personas</span>
          <p-multiselect appendTo="body" [options]="usuarios()" optionLabel="etiqueta" optionValue="id" [ngModel]="avisosFijos().usuarioIds" (ngModelChange)="avisosFijos.set({ cargos: avisosFijos().cargos, usuarioIds: $event })" [filter]="true" filterBy="etiqueta" display="chip" placeholder="Usuarios con cuenta" styleClass="w-full" [maxSelectedLabels]="4" />
        </label>
        <p-button label="Guardar" icon="pi pi-check" size="small" [loading]="guardandoAvisos()" (onClick)="guardarAvisosFijos()" />
      </div>
    }

    @if (cargando()) {
      <div class="text-gx-muted py-10 text-center text-sm">Cargando...</div>
    } @else if (lista().length === 0) {
      <div class="gx-card text-gx-muted py-10 text-center text-sm">
        Todavia no hay cargos. Crea el primero, o pega la lista completa del organigrama.
      </div>
    } @else {
      <div class="flex flex-col gap-3">
        @for (g of grupos(); track g.area?.id ?? 'sin') {
          <div class="gx-card p-0! overflow-hidden border-l-4" [style.border-left-color]="pleno(g.area?.color)">
            <div class="border-gx-border-soft flex items-center gap-2 border-b px-4 py-2" [style.background]="suave(g.area?.color, 18)">
              <span class="text-xs font-bold uppercase" [style.color]="pleno(g.area?.color)">{{ g.area?.nombre ?? 'Sin area' }}</span>
              <span class="text-gx-muted text-xs">· {{ g.cargos.length }} {{ g.cargos.length === 1 ? 'cargo' : 'cargos' }} · {{ personasEn(g) }} personas</span>
              @if (!g.area) {
                <span class="text-gx-warn ml-auto text-xs">Asignales un area: sin ella no se pintan en el organigrama</span>
              } @else {
                <span class="ml-auto"><p-button label="Editar area" size="small" [text]="true" (onClick)="tabs.ir('areas')" /></span>
              }
            </div>
            @if (g.cargos.length === 0) {
              <div class="text-gx-muted px-4 py-3 text-sm italic">Sin cargos en esta area todavia.</div>
            }
            <ul class="divide-gx-border-soft divide-y" [style.background]="suave(g.area?.color, 5)">
              @for (c of g.cargos; track c.nombre) {
                <li
                  class="hover:bg-gx-hover flex cursor-pointer items-center gap-3 px-4 py-2.5"
                  role="button"
                  tabindex="0"
                  (click)="editar(c)"
                  (keydown.enter)="editar(c)"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-x-2 text-sm">
                      <span class="font-semibold">{{ c.nombre }}</span>
                      @if (c.jefatura) {
                        <span class="text-gx-muted text-xs">· jefatura del area</span>
                      }
                      @if (c.relacion !== 'jerarquica') {
                        <span class="text-gx-muted text-xs italic">· {{ relacionLabel(c.relacion) }}</span>
                      }
                    </div>
                    <div class="text-gx-muted mt-0.5 flex flex-wrap items-center gap-x-3 text-xs">
                      @if (c.reportaA) {
                        <span><i class="pi pi-arrow-up text-[0.55rem]"></i> reporta a {{ c.reportaA }}</span>
                      } @else {
                        <span>no reporta a ningun cargo</span>
                      }
                      @if (nivelLabel(c.nivel); as n) {
                        <span>{{ n }}</span>
                      }
                      @if (c.suplentesNombres?.length) {
                        <span>suplente: {{ c.suplentesNombres!.join(', ') }}</span>
                      }
                      @if (c.vistoBuenoDe) {
                        <span><i class="pi pi-thumbs-up text-[0.55rem]"></i> visto bueno de {{ c.vistoBuenoDe }} de su sede</span>
                      }
                      @if (c.avisarA?.length) {
                        <span><i class="pi pi-bell text-[0.55rem]"></i> avisa a {{ c.avisarA!.join(', ') }}</span>
                      }
                    </div>
                  </div>
                  <div class="text-right text-xs">
                    @if (personasDe(c).length > 0) {
                      <div class="text-gx-ink">{{ personasDe(c).length }} {{ personasDe(c).length === 1 ? 'persona' : 'personas' }}</div>
                      <div class="text-gx-muted max-w-56 truncate">{{ nombresDe(c) }}</div>
                    } @else {
                      <div class="text-gx-muted italic">vacante</div>
                    }
                  </div>
                  <i class="pi pi-pencil text-gx-muted text-xs"></i>
                </li>
              }
            </ul>
          </div>
        }
      </div>
    }

    @if (!cargando()) {
      <div class="mt-4 flex justify-between">
        <p-button label="Anterior: 1 · Areas" icon="pi pi-arrow-left" [text]="true" (onClick)="tabs.ir('areas')" />
        <p-button label="Siguiente: 3 · Organigrama" icon="pi pi-arrow-right" iconPos="right" [outlined]="true" (onClick)="tabs.ir('flujo')" />
      </div>
    }

    <!-- Ficha del cargo -->
    <p-dialog
      [header]="borrador()?.original ? 'Cargo · ' + borrador()!.original!.nombre : 'Nuevo cargo'"
      [visible]="borrador() !== null"
      (visibleChange)="!$event && borrador.set(null)"
      [modal]="true"
      [style]="{ width: '40rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      @if (borrador(); as b) {
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Nombre</span>
            <input pInputText [disabled]="deErp()" [ngModel]="b.nombre" (ngModelChange)="set('nombre', $event)" placeholder="Ej: Jefe de Tesoreria y Cajas" />
            @if (b.original && b.nombre.trim() !== b.original.nombre) {
              <span class="text-gx-muted text-xs">Al renombrar, cambia tambien en las fichas de quienes lo tienen y en quienes reportan a el.</span>
            }
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Area (su color en el organigrama)</span>
            <p-select appendTo="body" [options]="areas()" optionLabel="nombre" optionValue="id" [showClear]="true" placeholder="Elegir area" [disabled]="deErp()" [ngModel]="b.areaId" (ngModelChange)="set('areaId', $event)" styleClass="w-full" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Reporta a</span>
            <p-select appendTo="body" [options]="opcionesReporta()" optionLabel="etiqueta" optionValue="nombre" [showClear]="true" [filter]="true" filterBy="etiqueta" placeholder="Ningun cargo (cabeza)" [disabled]="deErp()" [ngModel]="b.reportaA" (ngModelChange)="set('reportaA', $event)" styleClass="w-full" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Nivel</span>
            <p-select appendTo="body" [options]="niveles" optionLabel="label" optionValue="clave" [showClear]="true" placeholder="Sin nivel" [disabled]="deErp()" [ngModel]="b.nivel" (ngModelChange)="set('nivel', $event)" styleClass="w-full" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Relacion con el de arriba</span>
            <p-select appendTo="body" [options]="relaciones" optionLabel="label" optionValue="clave" [disabled]="deErp()" [ngModel]="b.relacion" (ngModelChange)="set('relacion', $event)" styleClass="w-full" />
          </label>
          <label class="flex items-center gap-2 text-sm sm:col-span-2" [class.opacity-50]="b.areaId === null">
            <p-checkbox [binary]="true" [ngModel]="b.jefatura" (ngModelChange)="set('jefatura', $event)" [disabled]="b.areaId === null || deErp()" inputId="jefaturaCargo" />
            Es la jefatura de su area (quien no tiene cargo en esa area arranca aca)
          </label>
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Suplente (opcional)</span>
            <p-multiselect appendTo="body" [options]="usuarios()" optionLabel="etiqueta" optionValue="id" [ngModel]="b.suplentes" (ngModelChange)="set('suplentes', $event)" [filter]="true" filterBy="etiqueta" display="chip" placeholder="Usuarios que cubren el cargo" styleClass="w-full" [maxSelectedLabels]="3" />
            <span class="text-gx-muted text-xs">Aprueba y ve al equipo junto al titular, o en su lugar si el cargo esta vacante.</span>
          </label>
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Visto bueno antes del jefe (opcional)</span>
            <p-select appendTo="body" [options]="opcionesReporta()" optionLabel="etiqueta" optionValue="nombre" [showClear]="true" [filter]="true" filterBy="etiqueta" placeholder="Sin visto bueno" [disabled]="vistoBuenoDelErp()" [ngModel]="b.vistoBuenoDe" (ngModelChange)="set('vistoBuenoDe', $event)" styleClass="w-full" />
            <span class="text-gx-muted text-xs">Lo da quien ocupa ese cargo en la misma sede de quien pide, o su suplente si en esa sede no hay. Sin el visto bueno la solicitud no llega al jefe.</span>
          </label>
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Avisar también a (opcional)</span>
            <p-multiselect appendTo="body" [options]="opcionesAvisar()" optionLabel="etiqueta" optionValue="nombre" [ngModel]="b.avisarA" (ngModelChange)="set('avisarA', $event)" [filter]="true" filterBy="etiqueta" display="chip" placeholder="Nadie más" styleClass="w-full" [maxSelectedLabels]="4" />
            <span class="text-gx-muted text-xs">Cuando el jefe aprueba un permiso de este cargo, también se enteran quienes ocupan esos cargos (el "notificado propio" de la matriz). Solo se enteran: no aprueban.</span>
          </label>
          <div class="border-gx-border-soft flex flex-col gap-1 border-t pt-3 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Personas que ocupan este cargo · {{ b.personas.length }}</span>
            <p-multiselect appendTo="body" [options]="opcionesPersonas()" optionLabel="etiqueta" optionValue="id" [ngModel]="b.personas" (ngModelChange)="set('personas', $event)" [filter]="true" filterBy="etiqueta" display="chip" placeholder="Buscar por nombre o ID" [disabled]="deErp()" styleClass="w-full" [maxSelectedLabels]="40" />
            <span class="text-gx-muted text-xs">Los que saques quedan sin cargo; los que agregues vienen del cargo que tengan. El area va con el cargo.</span>
          </div>
        </div>
      }
      <ng-template #footer>
        <div class="flex w-full items-center justify-between">
          <div>
            @if (borrador()?.original && !deErp()) {
              <p-button label="Quitar del catalogo" icon="pi pi-trash" severity="danger" [text]="true" size="small" [disabled]="guardando()" (onClick)="quitar()" />
            }
          </div>
          <div class="flex gap-2">
            <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="borrador.set(null)" />
            <p-button label="Guardar" icon="pi pi-check" [disabled]="!puedeGuardar() || guardando()" [loading]="guardando()" (onClick)="guardar()" />
          </div>
        </div>
      </ng-template>
    </p-dialog>

    <!-- Pegar varios -->
    <p-dialog header="Pegar varios cargos" [visible]="variosAbierto()" (visibleChange)="variosAbierto.set($event)" [modal]="true" [style]="{ width: '28rem' }" [draggable]="false">
      <p class="text-gx-muted mb-2 text-sm">Uno por linea. Van al area elegida; despues les pones a quien reportan desde su ficha.</p>
      <p-select appendTo="body" [options]="areas()" optionLabel="nombre" optionValue="id" [showClear]="true" placeholder="Area (opcional)" [ngModel]="variosArea()" (ngModelChange)="variosArea.set($event)" styleClass="mb-2 w-full" />
      <textarea pTextarea rows="7" class="w-full" placeholder="Jefe de Operaciones&#10;Encargado de Almacen&#10;Operador de Almacen" [ngModel]="varios()" (ngModelChange)="varios.set($event)"></textarea>
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="variosAbierto.set(false)" />
        <p-button label="Agregar" icon="pi pi-plus" [disabled]="!varios().trim() || guardando()" [loading]="guardando()" (onClick)="agregarVarios()" />
      </ng-template>
    </p-dialog>
  `,
})
export class CargosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  protected readonly tabs = inject(ConfiguracionTabs);

  readonly lista = signal<CargoDto[]>([]);
  /** El catalogo viene del organigrama del ERP (ADR-131). */
  readonly deErp = computed(() => this.lista().some((c) => c.deErp));
  readonly vistoBuenoDelErp = computed(() => this.lista().some((c) => c.vistoBuenoDelErp));
  readonly areas = signal<AreaDto[]>([]);
  readonly usuarios = signal<Array<UsuarioElegible & { etiqueta: string }>>([]);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);

  readonly borrador = signal<Borrador | null>(null);
  readonly variosAbierto = signal(false);
  readonly varios = signal('');
  readonly variosArea = signal<number | null>(null);

  readonly niveles = NIVELES_ORGANIZACIONALES.map((n) => ({ clave: n.clave, label: etiquetaNivel(n.clave) }));
  readonly relaciones = RELACIONES_CARGO.map((r) => ({ clave: r.clave, label: r.label }));

  /** Los cargos agrupados por area, en el orden de las areas; sin area al final. */
  readonly grupos = computed<Grupo[]>(() => {
    const lista = this.lista();
    const grupos: Grupo[] = this.areas()
      .slice()
      .sort((x, y) => x.nombre.localeCompare(y.nombre))
      .map((area) => ({ area, cargos: lista.filter((c) => c.areaId === area.id) }));
    const sinArea = lista.filter((c) => c.areaId === null || !this.areas().some((a) => a.id === c.areaId));
    if (sinArea.length > 0) grupos.push({ area: null, cargos: sinArea });
    return grupos;
  });

  readonly opcionesReporta = computed(() => {
    const b = this.borrador();
    const areaDe = (id: number | null) => this.areas().find((a) => a.id === id)?.nombre ?? 'sin area';
    return this.lista()
      .filter((c) => !b?.original || c.nombre !== b.original.nombre)
      .map((c) => ({ nombre: c.nombre, etiqueta: `${c.nombre} · ${areaDe(c.areaId)}` }));
  });

  /** Para "Avisar también a": cualquier otro cargo del catálogo. */
  readonly opcionesAvisar = computed(() => this.opcionesReporta());
  /** Todos los cargos, para la lista fija de avisos. */
  readonly opcionesTodos = computed(() => this.lista().map((c) => ({ nombre: c.nombre, etiqueta: c.nombre })));
  /** La lista fija: a quién se avisa de todo permiso aprobado (ADR-099; la matriz: Gerencia General, RR.HH. y Emma). */
  readonly avisosFijos = signal<{ cargos: string[]; usuarioIds: number[] }>({ cargos: [], usuarioIds: [] });
  readonly guardandoAvisos = signal(false);

  readonly opcionesPersonas = computed(() =>
    this.empleados()
      .filter((e) => e.activo)
      .map((e) => ({
        id: e.id,
        etiqueta: `${e.nombre} · ${e.sucursal.codigo}-${e.pin} · ${e.cargo ? e.cargo : 'sin cargo'}`,
      })),
  );

  readonly puedeGuardar = computed(() => {
    const b = this.borrador();
    if (!b) return false;
    const nombre = b.nombre.trim().toLowerCase();
    if (!nombre) return false;
    return !this.lista().some((c) => c.nombre.toLowerCase() === nombre && c !== b.original);
  });

  readonly suave = suave;
  readonly pleno = pleno;

  nivelLabel(clave: string | null): string | null {
    return etiquetaNivel(clave);
  }

  relacionLabel(clave: string): string {
    return RELACIONES_CARGO.find((r) => r.clave === clave)?.label ?? clave;
  }

  /** Quienes tienen este cargo hoy (por el nombre en su ficha). */
  personasDe(c: CargoDto): EmpleadoDto[] {
    return this.empleados().filter((e) => e.activo && (e.cargo ?? '').toLowerCase() === c.nombre.toLowerCase());
  }

  nombresDe(c: CargoDto): string {
    const gente = this.personasDe(c);
    return gente.slice(0, 3).map((e) => e.nombre).join(', ') + (gente.length > 3 ? ` y ${gente.length - 3} mas` : '');
  }

  personasEn(g: Grupo): number {
    return g.cargos.reduce((n, c) => n + this.personasDe(c).length, 0);
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [cargos, areas, usuarios, empleados, avisos] = await Promise.all([
        this.api.get<CargoDto[]>('/cargos'),
        this.api.get<AreaDto[]>('/areas'),
        this.api.get<UsuarioElegible[]>('/config/usuarios-elegibles'),
        this.api.get<EmpleadoDto[]>('/empleados'),
        this.api
          .get<{ cargos: string[]; usuarioIds: number[] }>('/config/avisos-permisos')
          .catch(() => ({ cargos: [] as string[], usuarioIds: [] as number[] })),
      ]);
      this.lista.set(cargos);
      this.avisosFijos.set(avisos);
      this.areas.set(areas);
      this.usuarios.set(usuarios.map((u) => ({ ...u, etiqueta: u.nombreCompleto?.trim() || u.email })));
      this.empleados.set(empleados);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Guarda la lista fija de avisos de permisos aprobados. */
  async guardarAvisosFijos(): Promise<void> {
    this.guardandoAvisos.set(true);
    try {
      this.avisosFijos.set(await this.api.put<{ cargos: string[]; usuarioIds: number[] }>('/config/avisos-permisos', this.avisosFijos()));
      this.toast.add({ severity: 'success', summary: 'Avisos guardados' });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardandoAvisos.set(false);
    }
  }

  // ---------- ficha del cargo ----------

  nuevo(): void {
    this.borrador.set({
      original: null,
      nombre: '',
      areaId: null,
      reportaA: null,
      nivel: null,
      relacion: 'jerarquica',
      jefatura: false,
      suplentes: [],
      vistoBuenoDe: null,
      avisarA: [],
      personas: [],
    });
  }

  editar(c: CargoDto): void {
    this.borrador.set({
      original: c,
      nombre: c.nombre,
      areaId: c.areaId,
      reportaA: c.reportaA,
      nivel: c.nivel,
      relacion: c.relacion,
      jefatura: c.jefatura,
      suplentes: [...c.suplentes],
      vistoBuenoDe: c.vistoBuenoDe ?? null,
      avisarA: [...(c.avisarA ?? [])],
      personas: this.personasDe(c).map((e) => e.id),
    });
  }

  set<K extends keyof Borrador>(campo: K, valor: Borrador[K]): void {
    this.borrador.update((b) => {
      if (!b) return b;
      const nuevo = { ...b, [campo]: valor };
      if (campo === 'areaId' && valor === null) nuevo.jefatura = false;
      if (campo === 'relacion' && valor === null) nuevo.relacion = 'jerarquica';
      return nuevo;
    });
  }

  /** Guarda todo junto: renombrar si cambio el nombre, el catalogo y la gente del cargo. */
  async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b || !this.puedeGuardar()) return;
    this.guardando.set(true);
    try {
      let nombre = b.nombre.trim();
      let lista = this.lista();
      if (b.original && b.original.nombre !== nombre) {
        const r = await this.api.patch<{ nombre: string; fichas: number }>('/config/cargos/renombrar', {
          de: b.original.nombre,
          a: nombre,
        });
        nombre = r.nombre;
        lista = await this.api.get<CargoDto[]>('/cargos');
        if (r.fichas > 0) {
          this.toast.add({ severity: 'info', summary: 'Cargo renombrado', detail: `${r.fichas} fichas actualizadas` });
        }
      }
      const entrada = {
        nombre,
        areaId: b.areaId,
        jefatura: b.jefatura && b.areaId !== null,
        reportaA: b.reportaA,
        nivel: b.nivel,
        relacion: b.relacion,
        suplentes: b.suplentes,
        vistoBuenoDe: b.vistoBuenoDe,
        avisarA: b.avisarA,
      };
      const cuerpo = lista.map(({ nombre: n, areaId, jefatura, reportaA, nivel, relacion, suplentes, vistoBuenoDe, avisarA }) => ({
        nombre: n,
        areaId,
        jefatura,
        reportaA,
        nivel,
        relacion,
        suplentes,
        vistoBuenoDe: vistoBuenoDe ?? null,
        avisarA: avisarA ?? [],
      }));
      const idx = cuerpo.findIndex((c) => c.nombre.toLowerCase() === nombre.toLowerCase());
      if (idx >= 0) cuerpo[idx] = entrada;
      else cuerpo.push(entrada);
      await this.api.put('/config/cargos', { lista: cuerpo });

      // La gente del cargo, solo si cambio.
      const antes = b.original ? this.personasDe(b.original).map((e) => e.id).sort() : [];
      const despues = [...b.personas].sort();
      if (!this.deErp() && antes.join(',') !== despues.join(',')) {
        await this.api.put(`/cargos/${encodeURIComponent(nombre)}/personas`, { empleadoIds: b.personas });
      }
      this.toast.add({ severity: 'success', summary: `${nombre} guardado` });
      this.borrador.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e), life: 7000 });
    } finally {
      this.guardando.set(false);
    }
  }

  /** Saca el cargo del catalogo. Con gente adentro no se puede: primero se la reubica. */
  async quitar(): Promise<void> {
    const b = this.borrador();
    if (!b?.original) return;
    if (this.personasDe(b.original).length > 0) {
      this.toast.add({
        severity: 'warn',
        summary: 'Tiene gente adentro',
        detail: 'Saca a las personas del cargo (o pasalas a otro) antes de quitarlo del catalogo.',
        life: 7000,
      });
      return;
    }
    this.guardando.set(true);
    try {
      const cuerpo = this.lista()
        .filter((c) => c !== b.original)
        .map(({ nombre, areaId, jefatura, reportaA, nivel, relacion, suplentes, vistoBuenoDe, avisarA }) => ({
          nombre,
          areaId,
          jefatura,
          reportaA: reportaA && reportaA.toLowerCase() === b.original!.nombre.toLowerCase() ? null : reportaA,
          nivel,
          relacion,
          suplentes,
          vistoBuenoDe: vistoBuenoDe && vistoBuenoDe.toLowerCase() === b.original!.nombre.toLowerCase() ? null : (vistoBuenoDe ?? null),
          avisarA: (avisarA ?? []).filter((n) => n.toLowerCase() !== b.original!.nombre.toLowerCase()),
        }));
      await this.api.put('/config/cargos', { lista: cuerpo });
      this.toast.add({ severity: 'success', summary: 'Cargo quitado', detail: b.original.nombre });
      this.borrador.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------- pegar varios ----------

  abrirVarios(): void {
    this.varios.set('');
    this.variosArea.set(null);
    this.variosAbierto.set(true);
  }

  async agregarVarios(): Promise<void> {
    const actuales = new Set(this.lista().map((c) => c.nombre.toLowerCase()));
    const nuevos = this.varios()
      .split('\n')
      .map((c) => c.trim())
      .filter((c) => c && !actuales.has(c.toLowerCase()) && actuales.add(c.toLowerCase()))
      .map((nombre) => ({
        nombre,
        areaId: this.variosArea(),
        jefatura: false,
        reportaA: null,
        nivel: null,
        relacion: 'jerarquica' as const,
        suplentes: [] as number[],
        vistoBuenoDe: null,
        avisarA: [] as string[],
      }));
    if (nuevos.length === 0) {
      this.variosAbierto.set(false);
      return;
    }
    this.guardando.set(true);
    try {
      const cuerpo = this.lista().map(({ nombre, areaId, jefatura, reportaA, nivel, relacion, suplentes, vistoBuenoDe, avisarA }) => ({
        nombre,
        areaId,
        jefatura,
        reportaA,
        nivel,
        relacion,
        suplentes,
        vistoBuenoDe: vistoBuenoDe ?? null,
        avisarA: avisarA ?? [],
      }));
      await this.api.put('/config/cargos', { lista: [...cuerpo, ...nuevos] });
      this.toast.add({ severity: 'success', summary: `${nuevos.length} cargos agregados` });
      this.variosAbierto.set(false);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
