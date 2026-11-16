import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { ROL_LABEL, ROLES, type Rol } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

export type CategoriaDocumento = 'manual' | 'politica' | 'formulario' | 'otro' | 'reglamento' | 'procedimiento';

export interface DocumentoDto {
  id: number;
  titulo: string;
  descripcion: string | null;
  categoria: CategoriaDocumento;
  nombreArchivo: string;
  mime: string;
  tamano: number;
  paraRoles: Rol[];
  paraCargos: string[];
  paraAreas: number[];
  /** Solo en los que vienen del ERP: las unidades a las que les toca. */
  paraUnidades?: string[];
  orden: number;
  archivado: boolean;
  /** No nulo = lo publica el ERP (ADR-117). */
  erpId?: string | null;
  codigo?: string | null;
  version?: string | null;
  creado: string;
  actualizado: string;
  creadoPor: { id: number; nombreCompleto: string | null; email: string } | null;
}

export const CATEGORIAS: Array<{ value: CategoriaDocumento; label: string; icon: string }> = [
  { value: 'reglamento', label: 'Reglamento', icon: 'pi pi-verified' },
  { value: 'manual', label: 'Manual de funciones', icon: 'pi pi-book' },
  { value: 'procedimiento', label: 'Procedimiento', icon: 'pi pi-list-check' },
  { value: 'politica', label: 'Politica de la empresa', icon: 'pi pi-shield' },
  { value: 'formulario', label: 'Formulario', icon: 'pi pi-file-edit' },
  { value: 'otro', label: 'Otro', icon: 'pi pi-file' },
];

export function iconoCategoria(c: CategoriaDocumento): string {
  return CATEGORIAS.find((x) => x.value === c)?.icon ?? 'pi pi-file';
}

export function etiquetaCategoria(c: CategoriaDocumento): string {
  return CATEGORIAS.find((x) => x.value === c)?.label ?? c;
}

export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface Borrador {
  id: number | null;
  titulo: string;
  descripcion: string;
  categoria: CategoriaDocumento;
  paraRoles: Rol[];
  paraCargos: string[];
  paraAreas: number[];
  orden: number;
  archivo: { nombre: string; mime: string; base64: string } | null;
  nombreActual: string | null;
}

/**
 * Biblioteca de la empresa (ADR-030): manuales por rol o cargo, politicas y
 * formularios en PDF. Cada documento dice quien lo ve (rol, cargo, area; vacio
 * = todos) y aparece en el Inicio como "Recursos de interes".
 */
@Component({
  selector: 'app-documentos-config',
  imports: [FormsModule, DatePipe, ButtonModule, DialogModule, InputTextModule, TextareaModule, SelectModule, MultiSelectModule],
  template: `
    @if (delErp()) {
      <div class="gx-card mb-4">
        <div class="text-sm font-semibold"><i aria-hidden="true" class="pi pi-lock mr-1.5 text-xs"></i>Los documentos se publican desde el ERP</div>
        <p class="text-gx-muted mt-1 text-sm">
          Se suben y se cambian en el ERP, en Configuración de Recursos Humanos → Documentos de la empresa, marcando «Publicar este
          documento en la app de asistencia». La app copia
          cada archivo y lo muestra en el Inicio, en "Recursos de interés", a quien le toca. Acá se ven de solo lectura.
        </p>
        @for (p of pendientes(); track p) {
          <p class="mt-1.5 text-sm text-amber-700"><i aria-hidden="true" class="pi pi-exclamation-triangle mr-1 text-xs"></i>{{ p }}</p>
        }
      </div>
    } @else {
      <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p class="text-gx-muted max-w-2xl text-sm">
          Reglamentos, manuales de funciones, políticas y formularios (permiso, anticipo...) en PDF. Cada uno dice
          para quién es: por rol, por cargo o por área; sin nada marcado lo ve toda la empresa. La gente
          lo ve y lo descarga desde el Inicio, en "Recursos de interés".
        </p>
        <p-button label="Subir documento" icon="pi pi-upload" (onClick)="nuevo()" />
      </div>
    }

    <div class="gx-card p-0! overflow-hidden">
      <table class="w-full text-sm">
        <thead>
          <tr class="text-gx-navy bg-gx-active/40 border-gx-border-soft border-b text-xs uppercase">
            <th class="px-4 py-2 text-left">Documento</th>
            <th class="px-3 py-2 text-left">Para quién</th>
            <th class="px-3 py-2 text-right">Tamaño</th>
            <th class="px-3 py-2 text-left">Subido</th>
            <th class="px-3 py-2"></th>
          </tr>
        </thead>
        <tbody>
          @if (cargando()) {
            <tr><td colspan="5" class="text-gx-muted px-4 py-8 text-center">Cargando...</td></tr>
          } @else if (lista().length === 0) {
            <tr><td colspan="5" class="text-gx-muted px-4 py-8 text-center">{{ delErp() ? 'El ERP todavía no publicó ningún documento para la app.' : 'Todavía no hay documentos. Sube el primero.' }}</td></tr>
          }
          @for (d of lista(); track d.id) {
            <tr class="border-gx-border-soft border-b last:border-0" [class.opacity-50]="d.archivado">
              <td class="px-4 py-2">
                <div class="flex items-center gap-2.5">
                  <span class="bg-gx-primary/10 text-gx-primary grid size-8 shrink-0 place-items-center rounded-lg"><i [class]="icono(d.categoria)"></i></span>
                  <div class="min-w-0">
                    <div class="truncate font-semibold">{{ d.titulo }} @if (d.archivado) { <span class="text-gx-muted text-xs font-normal">· archivado</span> }</div>
                    <div class="text-gx-muted truncate text-xs">{{ etiqueta(d.categoria) }}@if (d.codigo) { · {{ d.codigo }} }@if (d.version) { · versión {{ d.version }} } · {{ d.nombreArchivo }}</div>
                  </div>
                </div>
              </td>
              <td class="px-3 py-2 text-xs">{{ audiencia(d) }}</td>
              <td class="px-3 py-2 text-right text-xs tabular-nums">{{ tamano(d.tamano) }}</td>
              <td class="text-gx-muted px-3 py-2 text-xs">{{ d.actualizado | date: 'dd/MM/yy' }} · {{ d.creadoPor ? d.creadoPor.nombreCompleto || d.creadoPor.email : 'ERP' }}</td>
              <td class="px-3 py-2 text-right whitespace-nowrap">
                <a [href]="urlVer(d)" target="_blank" rel="noopener" class="text-gx-primary mr-2 text-xs font-semibold hover:underline">Ver</a>
                @if (!delErp()) {
                  <p-button label="Editar" size="small" [text]="true" (onClick)="editar(d)" />
                  @if (d.archivado) {
                    <p-button label="Restaurar" size="small" [text]="true" (onClick)="archivar(d, false)" />
                  } @else {
                    <p-button icon="pi pi-trash" size="small" severity="danger" [text]="true" title="Archivar" (onClick)="archivar(d, true)" />
                  }
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    <p-dialog
      [header]="borrador()?.id ? 'Editar documento' : 'Subir documento'"
      [visible]="borrador() !== null"
      (visibleChange)="!$event && borrador.set(null)"
      [modal]="true"
      [style]="{ width: '36rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      @if (borrador(); as b) {
        <div class="flex flex-col gap-3">
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Titulo</span>
            <input pInputText [ngModel]="b.titulo" (ngModelChange)="set('titulo', $event)" placeholder="Ej: Manual del asesor comercial" />
          </label>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="flex flex-col gap-1">
              <span class="text-gx-muted text-xs font-semibold">Tipo</span>
              <p-select appendTo="body" [options]="categorias" optionLabel="label" optionValue="value" [ngModel]="b.categoria" (ngModelChange)="set('categoria', $event)" styleClass="w-full" />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-gx-muted text-xs font-semibold">Orden (menor primero)</span>
              <input pInputText type="number" min="0" [ngModel]="b.orden" (ngModelChange)="set('orden', $event)" />
            </label>
          </div>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Descripcion (opcional)</span>
            <textarea pTextarea rows="2" [ngModel]="b.descripcion" (ngModelChange)="set('descripcion', $event)" placeholder="Una linea que diga de que se trata"></textarea>
          </label>
          <div class="border-gx-border-soft flex flex-col gap-1 rounded-lg border p-3">
            <span class="text-gx-muted text-xs font-semibold">Archivo PDF (hasta 10 MB)</span>
            <input type="file" accept="application/pdf" (change)="elegirArchivo($event)" class="text-sm" />
            @if (b.archivo) {
              <span class="text-gx-success text-xs"><i class="pi pi-check mr-1"></i>{{ b.archivo.nombre }}</span>
            } @else if (b.nombreActual) {
              <span class="text-gx-muted text-xs">Actual: {{ b.nombreActual }} (elegi otro para reemplazarlo)</span>
            }
          </div>
          <div class="border-gx-border-soft flex flex-col gap-2 rounded-lg border p-3">
            <span class="text-gx-muted text-xs font-semibold">Para quien (sin nada marcado, para toda la empresa)</span>
            <p-multiselect appendTo="body" [options]="opcionesRoles" optionLabel="label" optionValue="value" [ngModel]="b.paraRoles" (ngModelChange)="set('paraRoles', $event)" display="chip" placeholder="Por rol de la app" styleClass="w-full" />
            <p-multiselect appendTo="body" [options]="opcionesCargos()" optionLabel="nombre" optionValue="nombre" [ngModel]="b.paraCargos" (ngModelChange)="set('paraCargos', $event)" [filter]="true" filterBy="nombre" display="chip" placeholder="Por cargo del organigrama" styleClass="w-full" [maxSelectedLabels]="4" />
            <p-multiselect appendTo="body" [options]="areas()" optionLabel="nombre" optionValue="id" [ngModel]="b.paraAreas" (ngModelChange)="set('paraAreas', $event)" display="chip" placeholder="Por area" styleClass="w-full" />
            <span class="text-gx-muted text-xs">Si marcas varias cosas, se combinan: la persona tiene que cumplir todas.</span>
          </div>
        </div>
      }
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="borrador.set(null)" />
        <p-button label="Guardar" icon="pi pi-check" [disabled]="!puedeGuardar() || guardando()" [loading]="guardando()" (onClick)="guardar()" />
      </ng-template>
    </p-dialog>
  `,
})
export class DocumentosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly lista = signal<DocumentoDto[]>([]);
  /** La biblioteca la publica el ERP (ADR-117): acá es de solo lectura. */
  readonly delErp = signal(false);
  /** Lo que la app no pudo copiar del ERP, con el motivo. */
  readonly pendientes = signal<string[]>([]);
  readonly areas = signal<Array<{ id: number; nombre: string }>>([]);
  readonly cargos = signal<Array<{ nombre: string }>>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly borrador = signal<Borrador | null>(null);
  readonly categorias = CATEGORIAS;
  readonly opcionesRoles = ROLES.map((r) => ({ value: r, label: ROL_LABEL[r] }));
  readonly opcionesCargos = computed(() => this.cargos());

  readonly puedeGuardar = computed(() => {
    const b = this.borrador();
    return !!b && b.titulo.trim().length > 0 && (b.id !== null || b.archivo !== null);
  });

  icono = iconoCategoria;
  etiqueta = etiquetaCategoria;
  tamano = tamanoLegible;

  urlVer(d: DocumentoDto): string {
    return `/api/v1/documentos/${d.id}/archivo`;
  }

  audiencia(d: DocumentoDto): string {
    const partes: string[] = [];
    if (d.paraRoles.length) partes.push(d.paraRoles.map((r) => ROL_LABEL[r]).join(', '));
    if (d.paraCargos.length) partes.push(d.paraCargos.join(', '));
    if (d.paraAreas.length) partes.push(d.paraAreas.map((id) => this.areas().find((a) => a.id === id)?.nombre ?? (id < 0 ? 'un área que la app no conoce' : `área ${id}`)).join(', '));
    if (d.paraUnidades?.length) partes.push(d.paraUnidades.map((u) => u.replace(/ - [A-Z]+$/, '')).join(', '));
    return partes.length ? partes.join(' · ') : 'Toda la empresa';
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [lista, origen, areas, cargos] = await Promise.all([
        this.api.get<DocumentoDto[]>('/documentos/todos'),
        this.api.get<{ delErp: boolean; pendientes?: string[] }>('/documentos/origen').catch(() => ({ delErp: false, pendientes: [] as string[] })),
        this.api.get<Array<{ id: number; nombre: string }>>('/areas').catch(() => []),
        this.api.get<Array<{ nombre: string }>>('/cargos').catch(() => []),
      ]);
      this.lista.set(lista);
      this.delErp.set(origen.delErp);
      this.pendientes.set(origen.pendientes ?? []);
      this.areas.set(areas);
      this.cargos.set(cargos);
    } finally {
      this.cargando.set(false);
    }
  }

  nuevo(): void {
    this.borrador.set({ id: null, titulo: '', descripcion: '', categoria: 'manual', paraRoles: [], paraCargos: [], paraAreas: [], orden: 0, archivo: null, nombreActual: null });
  }

  editar(d: DocumentoDto): void {
    this.borrador.set({
      id: d.id,
      titulo: d.titulo,
      descripcion: d.descripcion ?? '',
      categoria: d.categoria,
      paraRoles: [...d.paraRoles],
      paraCargos: [...d.paraCargos],
      paraAreas: [...d.paraAreas],
      orden: d.orden,
      archivo: null,
      nombreActual: d.nombreArchivo,
    });
  }

  set<K extends keyof Borrador>(campo: K, valor: Borrador[K]): void {
    this.borrador.update((b) => (b ? { ...b, [campo]: campo === 'orden' ? Number(valor) || 0 : valor } : b));
  }

  elegirArchivo(ev: Event): void {
    const archivo = (ev.target as HTMLInputElement).files?.[0];
    if (!archivo) return;
    if (archivo.type !== 'application/pdf') {
      this.toast.add({ severity: 'warn', summary: 'Solo PDF', detail: 'Elige un archivo .pdf' });
      return;
    }
    if (archivo.size > 10 * 1024 * 1024) {
      this.toast.add({ severity: 'warn', summary: 'Muy pesado', detail: 'El PDF no puede pasar de 10 MB' });
      return;
    }
    const lector = new FileReader();
    lector.onload = () => {
      const base64 = String(lector.result).split(',')[1] ?? '';
      this.set('archivo', { nombre: archivo.name, mime: 'application/pdf', base64 });
      if (!this.borrador()?.titulo.trim()) this.set('titulo', archivo.name.replace(/\.pdf$/i, ''));
    };
    lector.readAsDataURL(archivo);
  }

  async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b || !this.puedeGuardar()) return;
    this.guardando.set(true);
    try {
      const cuerpo = {
        titulo: b.titulo.trim(),
        descripcion: b.descripcion.trim() || null,
        categoria: b.categoria,
        paraRoles: b.paraRoles,
        paraCargos: b.paraCargos,
        paraAreas: b.paraAreas,
        orden: b.orden,
        ...(b.archivo ? { archivo: b.archivo } : {}),
      };
      if (b.id === null) await this.api.post('/documentos', cuerpo);
      else await this.api.patch(`/documentos/${b.id}`, cuerpo);
      this.toast.add({ severity: 'success', summary: 'Documento guardado' });
      this.borrador.set(null);
      await this.cargar();
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: m ?? 'Algo salio mal' });
    } finally {
      this.guardando.set(false);
    }
  }

  async archivar(d: DocumentoDto, archivado: boolean): Promise<void> {
    try {
      await this.api.patch(`/documentos/${d.id}`, { archivado });
      this.toast.add({ severity: 'success', summary: archivado ? 'Documento archivado' : 'Documento restaurado', detail: d.titulo });
      await this.cargar();
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: m ?? 'Algo salio mal' });
    }
  }
}
