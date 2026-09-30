import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';

interface DocumentoLegajo {
  id: number;
  categoria: string;
  titulo: string;
  nota: string | null;
  mime: string;
  nombreArchivo: string;
  tamano: number;
  fecha: string | null;
  vence: string | null;
  estadoVence: 'vencido' | 'por_vencer' | 'vigente' | null;
  archivado: boolean;
  creado: string;
  subidoPor: string | null;
}

interface Legajo {
  puedeEditar: boolean;
  categorias: Array<{ clave: string; nombre: string }>;
  documentos: DocumentoLegajo[];
}

const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

/**
 * Legajo digital de una persona (ADR-054): contratos, carnet, titulos,
 * certificados, memorandos. RRHH sube y archiva; la persona y quien ve el
 * kardex, solo miran. Lo usan la ficha y el kardex.
 */
@Component({
  selector: 'app-legajo',
  imports: [DatePipe, FormsModule, ButtonModule, SelectModule, InputTextModule],
  template: `
    <div class="gx-card">
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-0 flex-1">
          <h2>Legajo</h2>
          <p class="text-gx-muted mt-1 text-sm">
            Documentos de la persona: contratos, carnet, títulos, certificados, memorandos.
            {{ legajo()?.puedeEditar ? 'Se archivan, no se borran.' : '' }}
          </p>
        </div>
        @if (legajo()?.puedeEditar) {
          <label class="no-print flex items-center gap-2 text-sm">
            <input type="checkbox" [ngModel]="conArchivados()" (ngModelChange)="conArchivados.set($event); cargar()" />
            Ver archivados
          </label>
          <p-button
            class="no-print"
            [label]="subiendo() ? 'Cancelar' : 'Agregar documento'"
            [icon]="subiendo() ? 'pi pi-times' : 'pi pi-upload'"
            severity="secondary"
            [outlined]="true"
            (onClick)="subiendo.set(!subiendo())"
          />
        }
      </div>

      @if (subiendo()) {
        <div class="no-print border-gx-border-soft mt-3 grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Tipo de documento</span>
            <p-select
              appendTo="body"
              [options]="legajo()?.categorias ?? []"
              optionLabel="nombre"
              optionValue="clave"
              [ngModel]="nuevo().categoria"
              (ngModelChange)="set('categoria', $event)"
              ariaLabel="Tipo de documento"
            />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Título</span>
            <input pInputText [ngModel]="nuevo().titulo" (ngModelChange)="set('titulo', $event)" placeholder="Contrato de trabajo 2026" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Fecha del documento</span>
            <input pInputText type="date" [ngModel]="nuevo().fecha" (ngModelChange)="set('fecha', $event)" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Vence (si vence)</span>
            <input pInputText type="date" [ngModel]="nuevo().vence" (ngModelChange)="set('vence', $event)" />
          </label>
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Nota</span>
            <input pInputText [ngModel]="nuevo().nota" (ngModelChange)="set('nota', $event)" />
          </label>
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-gx-muted text-xs font-semibold">Archivo (PDF, JPG, PNG o WebP; hasta 10 MB)</span>
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" (change)="elegir($event)" aria-label="Archivo del documento" />
          </label>
          <div class="flex justify-end sm:col-span-2">
            <p-button label="Guardar en el legajo" icon="pi pi-check" [loading]="guardando()" [disabled]="!listo()" (onClick)="guardar()" />
          </div>
        </div>
      }

      @if (legajo(); as l) {
        @if (l.documentos.length) {
          <table class="mt-3 w-full text-sm">
            <thead>
              <tr class="text-gx-muted border-gx-border-soft border-b text-left text-xs">
                <th class="py-2 pr-3 font-semibold">Documento</th>
                <th class="py-2 pr-3 font-semibold">Fecha</th>
                <th class="py-2 pr-3 font-semibold">Vence</th>
                <th class="no-print py-2 text-right font-semibold"></th>
              </tr>
            </thead>
            <tbody>
              @for (d of l.documentos; track d.id) {
                <tr class="border-gx-border-soft border-b align-top" [class.text-gx-muted]="d.archivado">
                  <td class="py-2 pr-3">
                    <div class="font-semibold">{{ d.titulo }}</div>
                    <div class="text-gx-muted text-xs">
                      {{ categoria(d.categoria) }} · {{ kb(d.tamano) }}{{ d.subidoPor ? ' · subido por ' + d.subidoPor : '' }}
                      {{ d.archivado ? ' · archivado' : '' }}
                    </div>
                    @if (d.nota) {
                      <div class="text-gx-muted text-xs">{{ d.nota }}</div>
                    }
                  </td>
                  <td class="py-2 pr-3 whitespace-nowrap">{{ d.fecha ? (d.fecha | date: 'dd/MM/yyyy') : '—' }}</td>
                  <td class="py-2 pr-3 whitespace-nowrap">
                    @if (d.vence) {
                      <span
                        [class.text-gx-danger]="d.estadoVence === 'vencido'"
                        [class.text-gx-warn]="d.estadoVence === 'por_vencer'"
                        [class.font-semibold]="d.estadoVence !== 'vigente'"
                      >
                        {{ d.vence | date: 'dd/MM/yyyy' }}
                        {{ d.estadoVence === 'vencido' ? '· vencido' : d.estadoVence === 'por_vencer' ? '· por vencer' : '' }}
                      </span>
                    } @else {
                      —
                    }
                  </td>
                  <td class="no-print py-2 text-right whitespace-nowrap">
                    <a class="text-gx-primary text-xs font-semibold" [href]="url(d)" target="_blank" rel="noopener">Ver</a>
                    @if (l.puedeEditar) {
                      <p-button
                        [label]="d.archivado ? 'Recuperar' : 'Archivar'"
                        size="small"
                        severity="secondary"
                        [text]="true"
                        (onClick)="archivar(d, !d.archivado)"
                      />
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="text-gx-muted mt-3 text-sm">Todavía no hay documentos en el legajo.</p>
        }
      }
    </div>
  `,
})
export class LegajoComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly empleadoId = input.required<number>();

  readonly legajo = signal<Legajo | null>(null);
  readonly conArchivados = signal(false);
  readonly subiendo = signal(false);
  readonly guardando = signal(false);
  readonly nuevo = signal<{ categoria: string; titulo: string; fecha: string; vence: string; nota: string }>({
    categoria: 'contrato',
    titulo: '',
    fecha: '',
    vence: '',
    nota: '',
  });
  private readonly archivo = signal<{ nombre: string; mime: string; base64: string } | null>(null);

  readonly listo = computed(() => !!this.nuevo().titulo.trim() && !!this.archivo());

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    try {
      this.legajo.set(
        await this.api.get<Legajo>(`/empleados/${this.empleadoId()}/documentos`, this.conArchivados() ? { archivados: 1 } : undefined),
      );
    } catch (e) {
      this.error(e, 'No se pudo leer el legajo');
    }
  }

  set(campo: 'categoria' | 'titulo' | 'fecha' | 'vence' | 'nota', valor: string): void {
    this.nuevo.update((n) => ({ ...n, [campo]: valor ?? '' }));
  }

  elegir(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    if (!MIMES.includes(f.type)) {
      this.toast.add({ severity: 'warn', summary: 'El documento tiene que ser PDF, JPG, PNG o WebP' });
      input.value = '';
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      this.toast.add({ severity: 'warn', summary: 'El documento no puede pasar de 10 MB' });
      input.value = '';
      return;
    }
    const lector = new FileReader();
    lector.onload = () => {
      const base64 = String(lector.result).split(',')[1] ?? '';
      this.archivo.set({ nombre: f.name, mime: f.type, base64 });
      if (!this.nuevo().titulo.trim()) this.set('titulo', f.name.replace(/\.[^.]+$/, ''));
    };
    lector.readAsDataURL(f);
  }

  async guardar(): Promise<void> {
    const a = this.archivo();
    if (!a) return;
    this.guardando.set(true);
    try {
      const n = this.nuevo();
      await this.api.post(`/empleados/${this.empleadoId()}/documentos`, {
        categoria: n.categoria,
        titulo: n.titulo,
        nota: n.nota || null,
        fecha: n.fecha || null,
        vence: n.vence || null,
        archivo: a,
      });
      this.toast.add({ severity: 'success', summary: 'Documento guardado en el legajo', detail: n.titulo });
      this.subiendo.set(false);
      this.archivo.set(null);
      this.nuevo.set({ categoria: 'contrato', titulo: '', fecha: '', vence: '', nota: '' });
      await this.cargar();
    } catch (e) {
      this.error(e, 'No se pudo guardar el documento');
    } finally {
      this.guardando.set(false);
    }
  }

  async archivar(d: DocumentoLegajo, archivar: boolean): Promise<void> {
    try {
      await this.api.patch(`/empleados/${this.empleadoId()}/documentos/${d.id}`, { archivado: archivar });
      this.toast.add({ severity: 'success', summary: archivar ? 'Documento archivado' : 'Documento recuperado', detail: d.titulo });
      await this.cargar();
    } catch (e) {
      this.error(e, 'No se pudo cambiar el documento');
    }
  }

  url(d: DocumentoLegajo): string {
    return `/api/v1/empleados/${this.empleadoId()}/documentos/${d.id}/archivo`;
  }

  categoria(clave: string): string {
    return this.legajo()?.categorias.find((c) => c.clave === clave)?.nombre ?? clave;
  }

  kb(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  private error(e: unknown, titulo: string): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}
