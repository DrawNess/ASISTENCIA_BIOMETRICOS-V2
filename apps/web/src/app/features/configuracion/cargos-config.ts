import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { NIVELES_ORGANIZACIONALES, RELACIONES_CARGO } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

/** Un cargo del catalogo: a que area pertenece, si es su jefatura y a que cargo reporta. */
export interface CargoDto {
  nombre: string;
  areaId: number | null;
  jefatura: boolean;
  reportaA: string | null;
  nivel: string | null;
  relacion: 'jerarquica' | 'staff' | 'externa';
  areaNombre?: string | null;
}

interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
  padreId: number | null;
}

interface Grupo {
  clave: string;
  nombre: string;
  color: string | null;
  nivel: number;
  cargos: CargoDto[];
}

/**
 * Catalogo de cargos de la empresa, agrupado por area como el organigrama.
 * Cada cargo pertenece a un area y uno de ellos es su jefatura: con eso el
 * organigrama dibuja los cargos (vacantes incluidos), muestra quien es el
 * responsable de cada area y sugiere nombrarlo jefe. En la ficha y en la
 * plantilla de importacion se eligen de esta lista, asi los reportes agrupan
 * bien; y al poner un cargo, la persona sin area va al area de ese cargo.
 */
@Component({
  selector: 'app-cargos-config',
  imports: [FormsModule, ButtonModule, InputTextModule, TextareaModule, SelectModule, CheckboxModule],
  template: `
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <p class="text-gx-muted max-w-2xl text-sm">
        Los cargos tal como figuran en el organigrama, agrupados por area. Marca cual es la
        <b class="text-gx-ink">jefatura</b> de cada area y a que cargo
        <b class="text-gx-ink">reporta</b> cada uno: con eso el organigrama arma la cadena
        (Cajero → Jefe de Tesoreria → Jefe de Administracion) y cada persona sabe quien es su
        jefe directo. El nivel y el tipo de relacion son los del organigrama oficial.
      </p>
      <p-button
        label="Guardar cambios"
        icon="pi pi-check"
        [disabled]="!cambiado() || guardando()"
        [loading]="guardando()"
        (onClick)="guardar()"
      />
    </div>

    <div class="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div class="flex flex-col gap-3">
        @if (cargando()) {
          <div class="text-gx-muted py-10 text-center text-sm">Cargando...</div>
        } @else if (lista().length === 0) {
          <div class="gx-card text-gx-muted py-10 text-center text-sm">
            Todavia no hay cargos. Agregalos de a uno o pega la lista completa.
          </div>
        } @else {
          @for (g of grupos(); track g.clave) {
            <div class="gx-card p-0! overflow-hidden">
              <div class="bg-gx-active/40 border-gx-border-soft flex items-center gap-2 border-b px-4 py-2">
                @if (g.nivel > 0) {
                  <span class="text-gx-border">└</span>
                }
                <span class="inline-block size-2.5 shrink-0 rounded-full" [style.background]="g.color ?? '#d8dee4'"></span>
                <span class="text-gx-navy text-xs font-semibold uppercase">{{ g.nombre }}</span>
                <span class="text-gx-muted text-xs">· {{ g.cargos.length }}</span>
              </div>
              @if (g.cargos.length === 0) {
                <div class="text-gx-muted px-4 py-3 text-sm italic">Sin cargos en esta area todavia.</div>
              }
              <ul class="divide-gx-border-soft divide-y">
                @for (c of g.cargos; track c.nombre) {
                  <li class="px-4 py-2 text-sm">
                  <div class="flex flex-wrap items-center gap-3">
                    <span class="min-w-40 flex-1">
                      {{ c.nombre }}
                      @if (c.jefatura) {
                        <span class="text-gx-muted text-xs">· jefatura</span>
                      }
                    </span>
                    <p-select
                      appendTo="body"
                      size="small"
                      [options]="opcionesArea()"
                      optionLabel="etiqueta"
                      optionValue="id"
                      [showClear]="true"
                      placeholder="Sin area"
                      [ngModel]="c.areaId"
                      (ngModelChange)="setArea(c, $event)"
                      styleClass="w-56"
                    />
                    <label class="flex items-center gap-1.5 text-xs" [class.opacity-50]="c.areaId === null">
                      <p-checkbox [binary]="true" [ngModel]="c.jefatura" (ngModelChange)="setJefatura(c, $event)" [disabled]="c.areaId === null" [inputId]="'jef-' + c.nombre" />
                      Jefatura
                    </label>
                    <p-button icon="pi pi-times" size="small" severity="danger" [text]="true" [rounded]="true" (onClick)="quitar(c)" />
                  </div>
                  <div class="mt-1.5 flex flex-wrap items-center gap-2">
                    <p-select
                      appendTo="body"
                      size="small"
                      [options]="opcionesReporta(c)"
                      optionLabel="etiqueta"
                      optionValue="nombre"
                      [showClear]="true"
                      [filter]="true"
                      filterBy="etiqueta"
                      placeholder="Reporta a..."
                      [disabled]="c.areaId === null"
                      [ngModel]="c.reportaA"
                      (ngModelChange)="setCampo(c, 'reportaA', $event)"
                      styleClass="w-64"
                    />
                    <p-select
                      appendTo="body"
                      size="small"
                      [options]="niveles"
                      optionLabel="label"
                      optionValue="clave"
                      [showClear]="true"
                      placeholder="Nivel"
                      [ngModel]="c.nivel"
                      (ngModelChange)="setCampo(c, 'nivel', $event)"
                      styleClass="w-56"
                    />
                    <p-select
                      appendTo="body"
                      size="small"
                      [options]="relaciones"
                      optionLabel="label"
                      optionValue="clave"
                      [ngModel]="c.relacion"
                      (ngModelChange)="setCampo(c, 'relacion', $event)"
                      styleClass="w-48"
                    />
                  </div>
                  </li>
                }
              </ul>
            </div>
          }
        }
      </div>

      <div class="flex flex-col gap-4">
        <div class="gx-card flex flex-col gap-2">
          <div class="text-gx-muted text-xs font-semibold">Agregar un cargo</div>
          <input
            pInputText
            placeholder="Ej: Asesor comercial mostrador"
            [ngModel]="nuevo()"
            (ngModelChange)="nuevo.set($event)"
            (keyup.enter)="agregar()"
          />
          <p-select
            appendTo="body"
            [options]="opcionesArea()"
            optionLabel="etiqueta"
            optionValue="id"
            [showClear]="true"
            placeholder="Area del cargo"
            [ngModel]="nuevaArea()"
            (ngModelChange)="nuevaArea.set($event)"
            styleClass="w-full"
          />
          <div class="flex items-center justify-between gap-2">
            <label class="flex items-center gap-1.5 text-xs" [class.opacity-50]="nuevaArea() === null">
              <p-checkbox [binary]="true" [ngModel]="nuevaJefatura()" (ngModelChange)="nuevaJefatura.set($event)" [disabled]="nuevaArea() === null" inputId="nuevaJef" />
              Es la jefatura del area
            </label>
            <p-button icon="pi pi-plus" label="Agregar" size="small" [disabled]="!nuevo().trim()" (onClick)="agregar()" />
          </div>
        </div>
        <div class="gx-card">
          <div class="text-gx-muted mb-1.5 text-xs font-semibold">Pegar varios (uno por linea)</div>
          <textarea
            pTextarea
            rows="6"
            class="w-full"
            placeholder="Jefe de Operaciones&#10;Encargado de Almacen&#10;Operador de Almacen"
            [ngModel]="varios()"
            (ngModelChange)="varios.set($event)"
          ></textarea>
          <div class="mt-2 flex items-center justify-between gap-2">
            <span class="text-gx-muted text-xs">Van al area elegida arriba (o sin area).</span>
            <p-button label="Agregar todos" size="small" [outlined]="true" [disabled]="!varios().trim()" (onClick)="agregarVarios()" />
          </div>
        </div>
      </div>
    </div>
  `,
})
export class CargosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly lista = signal<CargoDto[]>([]);
  readonly areas = signal<AreaDto[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly cambiado = signal(false);
  readonly nuevo = signal('');
  readonly nuevaArea = signal<number | null>(null);
  readonly nuevaJefatura = signal(false);
  readonly varios = signal('');
  readonly niveles = NIVELES_ORGANIZACIONALES.map((n) => ({ clave: n.clave, label: `Nivel ${n.nivel} · ${n.label}` }));
  readonly relaciones = RELACIONES_CARGO.map((r) => ({ clave: r.clave, label: r.label }));

  /** A que cargos puede reportar uno: cualquiera menos el mismo (la jefatura reporta al Gerente). */
  opcionesReporta(c: CargoDto): Array<{ nombre: string; etiqueta: string }> {
    const areaDe = (id: number | null) => this.areas().find((a) => a.id === id)?.nombre ?? 'sin area';
    return this.lista()
      .filter((x) => x !== c)
      .map((x) => ({ nombre: x.nombre, etiqueta: `${x.nombre} · ${areaDe(x.areaId)}` }));
  }

  setCampo(c: CargoDto, campo: 'reportaA' | 'nivel' | 'relacion', valor: string | null): void {
    this.actualizar(c, { [campo]: valor ?? (campo === 'relacion' ? 'jerarquica' : null) });
  }

  /** Areas en orden de arbol, con sangria, para los selectores. */
  readonly areasOrdenadas = computed(() => {
    const areas = this.areas();
    const salida: Array<AreaDto & { nivel: number }> = [];
    const vistos = new Set<number>();
    const bajar = (padreId: number | null, nivel: number) => {
      for (const a of areas
        .filter((x) => x.padreId === padreId && !vistos.has(x.id))
        .sort((x, y) => x.nombre.localeCompare(y.nombre))) {
        vistos.add(a.id);
        salida.push({ ...a, nivel });
        bajar(a.id, nivel + 1);
      }
    };
    bajar(null, 0);
    for (const a of areas) if (!vistos.has(a.id)) salida.push({ ...a, nivel: 0 });
    return salida;
  });

  readonly opcionesArea = computed(() =>
    this.areasOrdenadas().map((a) => ({ id: a.id, etiqueta: `${'  '.repeat(a.nivel)}${a.nombre}` })),
  );

  /** Los cargos agrupados por area (en orden de arbol) y, al final, los que no tienen area. */
  readonly grupos = computed<Grupo[]>(() => {
    const lista = this.lista();
    const grupos: Grupo[] = this.areasOrdenadas().map((a) => ({
      clave: String(a.id),
      nombre: a.nombre,
      color: a.color,
      nivel: a.nivel,
      cargos: lista.filter((c) => c.areaId === a.id),
    }));
    const sinArea = lista.filter((c) => c.areaId === null || !this.areas().some((a) => a.id === c.areaId));
    if (sinArea.length > 0) {
      grupos.push({ clave: 'sin', nombre: 'Sin area', color: null, nivel: 0, cargos: sinArea });
    }
    return grupos;
  });

  async ngOnInit(): Promise<void> {
    try {
      const [cargos, areas] = await Promise.all([
        this.api.get<CargoDto[]>('/cargos'),
        this.api.get<AreaDto[]>('/areas'),
      ]);
      this.lista.set(cargos);
      this.areas.set(areas);
    } finally {
      this.cargando.set(false);
    }
  }

  agregar(): void {
    const c = this.nuevo().trim();
    if (!c) return;
    this.sumar([c], this.nuevaArea(), this.nuevaJefatura());
    this.nuevo.set('');
    this.nuevaJefatura.set(false);
  }

  agregarVarios(): void {
    this.sumar(this.varios().split('\n'), this.nuevaArea(), false);
    this.varios.set('');
  }

  quitar(c: CargoDto): void {
    this.lista.update((l) => l.filter((x) => x !== c));
    this.cambiado.set(true);
  }

  setArea(c: CargoDto, areaId: number | null): void {
    this.actualizar(c, { areaId, jefatura: areaId === null ? false : c.jefatura });
  }

  setJefatura(c: CargoDto, jefatura: boolean): void {
    this.actualizar(c, { jefatura });
  }

  private actualizar(c: CargoDto, cambios: Partial<CargoDto>): void {
    this.lista.update((l) => l.map((x) => (x === c ? { ...x, ...cambios } : x)));
    this.cambiado.set(true);
  }

  private sumar(nuevos: string[], areaId: number | null, jefatura: boolean): void {
    const actuales = new Set(this.lista().map((c) => c.nombre.toLowerCase()));
    const limpios = nuevos
      .map((c) => c.trim())
      .filter((c) => c && !actuales.has(c.toLowerCase()) && actuales.add(c.toLowerCase()))
      .map((nombre) => ({
        nombre,
        areaId,
        jefatura: jefatura && areaId !== null,
        reportaA: null,
        nivel: null,
        relacion: 'jerarquica' as const,
      }));
    if (limpios.length === 0) return;
    this.lista.update((l) => [...l, ...limpios]);
    this.cambiado.set(true);
  }

  async guardar(): Promise<void> {
    this.guardando.set(true);
    try {
      const lista = this.lista().map(({ nombre, areaId, jefatura, reportaA, nivel, relacion }) => ({
        nombre,
        areaId,
        jefatura,
        reportaA,
        nivel,
        relacion,
      }));
      const guardada = await this.api.put<CargoDto[]>('/config/cargos', { lista });
      this.lista.set(guardada);
      this.cambiado.set(false);
      this.toast.add({ severity: 'success', summary: 'Cargos guardados' });
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo guardar' });
    } finally {
      this.guardando.set(false);
    }
  }
}
