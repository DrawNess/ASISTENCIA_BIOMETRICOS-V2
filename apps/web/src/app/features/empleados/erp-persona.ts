import { Component, OnInit, computed, input, output, signal, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { fechaLarga } from './persona-modelo';

interface OpcionErp {
  id: string;
  nombre: string;
  cargo: string | null;
  estado: string | null;
  /** Otros registros de la app vinculados a la misma persona del ERP. */
  tambien: string[];
}

interface PersonaErp {
  compania: string;
  marcasEnErp: number;
  vinculo:
    | { estado: 'vinculada'; erp: OpcionErp; confirmado: string; datosTraidos: string | null }
    | { estado: 'ignorada'; erp: null; confirmado: string; datosTraidos: null }
    | null;
  sugerido: OpcionErp | null;
  opciones: OpcionErp[];
}

/**
 * La integración con el ERP de una persona, en su página (ADR-139): a quién del ERP está
 * vinculada, cambiarla, desvincularla o decir que no va al ERP. Lo mismo que Integraciones →
 * Personas, para una sola persona. Solo quien gestiona las integraciones.
 */
@Component({
  selector: 'app-erp-persona',
  imports: [FormsModule, SelectModule],
  template: `
    <section class="pf-card pf-seccion">
      <header class="pf-seccion-cab">
        <h2 class="pf-h2">Integración con el ERP</h2>
        @if (datos() && !eligiendo() && !confirmando()) {
          <div class="pf-cab-btns">
            @if (datos()!.vinculo) {
              <button type="button" class="pf-btn" [disabled]="guardando()" (click)="confirmando.set('desvincular')"><i class="pi pi-times"></i> Desvincular</button>
            }
            @if (datos()!.vinculo?.estado !== 'ignorada') {
              <button type="button" class="pf-btn" [disabled]="guardando()" (click)="confirmando.set('ignorar')"><i class="pi pi-ban"></i> No va al ERP</button>
            }
            <button type="button" class="pf-editar" [disabled]="guardando()" (click)="empezar()">
              <i class="pi pi-link"></i> {{ datos()!.vinculo?.estado === 'vinculada' ? 'Cambiar' : 'Elegir' }}
            </button>
          </div>
        }
      </header>

      @if (datos(); as d) {
        @if (confirmando(); as c) {
          <div class="ep-confirma">
            <p class="ep-texto">
              {{ c === 'desvincular' ? 'Queda sin vincular' : 'Queda como «No va al ERP»' }}: sus marcas, asistencia y permisos dejan de ir al ERP.
              @if (d.marcasEnErp) {
                <b>Sus {{ d.marcasEnErp }} marcas que ya están en el ERP se borran de allá.</b>
              }
            </p>
            <div class="pf-cab-btns">
              <button type="button" class="pf-btn" [disabled]="guardando()" (click)="confirmando.set(null)">Cancelar</button>
              <button type="button" class="pf-btn pf-btn-primario" [disabled]="guardando()" (click)="c === 'desvincular' ? desvincular() : vincular(null)">
                {{ c === 'desvincular' ? 'Sí, desvincular' : 'Sí, no va al ERP' }}
              </button>
            </div>
          </div>
        } @else if (eligiendo()) {
          <div class="ep-elegir">
            <p-select
              appendTo="body"
              [options]="d.opciones"
              optionLabel="nombre"
              optionValue="id"
              [filter]="true"
              filterBy="nombre,id,cargo"
              placeholder="Buscar a la persona en el ERP"
              [ngModel]="elegidoId()"
              (ngModelChange)="elegidoId.set($event)"
              styleClass="w-full"
            >
              <ng-template let-o #item>
                <div class="ep-op">
                  <span
                    ><b>{{ o.nombre }}</b> · {{ o.id }}{{ o.estado && o.estado !== 'Active' ? ' · ' + estadoTexto(o.estado) : '' }}</span
                  >
                  <span class="ep-gris">{{ o.cargo || 'Sin cargo' }}{{ o.tambien.length ? ' · ya vinculada a ' + o.tambien.join(', ') : '' }}</span>
                </div>
              </ng-template>
            </p-select>
            <div class="pf-cab-btns">
              <button type="button" class="pf-btn" [disabled]="guardando()" (click)="eligiendo.set(false)">Cancelar</button>
              <button type="button" class="pf-btn pf-btn-primario" [disabled]="!elegidoId() || guardando()" (click)="vincular(elegidoId())"><i class="pi pi-check"></i> Vincular</button>
            </div>
            @if (d.marcasEnErp && elegidoId() !== vinculada()?.erp?.id) {
              <p class="ep-aviso">Sus {{ d.marcasEnErp }} marcas que ya están en el ERP pasan a la persona que elijas.</p>
            }
            @if (elegidoTambien().length) {
              <p class="ep-aviso">
                Esa persona del ERP ya está vinculada a {{ elegidoTambien().join(', ') }}. Si es la misma persona con dos registros, únelos abajo en
                «Otros registros de esta persona».
              </p>
            }
          </div>
        } @else if (vinculada(); as v) {
          <div class="pf-grid">
            <div class="pf-dato pf-ancho-2">
              <span class="pf-k">Vinculada a</span>
              <span class="pf-v">{{ v.erp.nombre }}</span>
              <span class="pf-k">{{ v.erp.id }}{{ v.erp.cargo ? ' · ' + v.erp.cargo : '' }}</span>
            </div>
            <div class="pf-dato">
              <span class="pf-k">En el ERP</span>
              <span class="pf-v">{{ estadoTexto(v.erp.estado) }}</span>
            </div>
            <div class="pf-dato">
              <span class="pf-k">Datos traídos</span>
              <span class="pf-v" [class.pf-v-vacio]="!v.datosTraidos">{{ v.datosTraidos ? fecha(v.datosTraidos) : 'Todavía no' }}</span>
            </div>
          </div>
          @if (v.erp.tambien.length) {
            <p class="ep-aviso">
              También está vinculada a {{ v.erp.tambien.join(', ') }}. Si es la misma persona con dos registros (un traslado), únelos abajo en «Otros registros
              de esta persona».
            </p>
          }
        } @else if (d.vinculo?.estado === 'ignorada') {
          <p class="ep-texto">Marcada como <b>«No va al ERP»</b>: sus marcas y permisos no se mandan.</p>
        } @else {
          <p class="ep-texto">Sin vincular: lo suyo no va al ERP.</p>
          @if (d.sugerido; as s) {
            <p class="ep-texto">
              Parece ser <b>{{ s.nombre }}</b> ({{ s.id }}{{ s.cargo ? ' · ' + s.cargo : '' }}).
              <button type="button" class="pf-editar" [disabled]="guardando()" (click)="vincular(s.id)">Vincular con esa persona</button>
            </p>
          }
        }
      } @else if (cargando()) {
        <p class="ep-texto ep-gris">Cargando…</p>
      } @else {
        <p class="ep-texto ep-gris">{{ error() }}</p>
      }
    </section>
  `,
  styles: `
    .ep-texto {
      margin: 0 0 6px;
      font-size: var(--gx-texto-sm);
      color: var(--gx-texto);
    }
    .ep-gris {
      color: var(--gx-gris);
    }
    .ep-aviso {
      margin: 12px 0 0;
      padding: 10px 12px;
      border: 1px solid var(--gx-naranja-borde);
      border-radius: var(--gx-radio-sm);
      background: var(--gx-naranja-fondo);
      font-size: var(--gx-texto-sm);
      color: var(--gx-naranja-texto);
    }
    .ep-confirma {
      display: grid;
      gap: 10px;
    }
    .ep-confirma .pf-cab-btns {
      justify-content: flex-end;
    }
    .ep-elegir {
      display: grid;
      gap: 10px;
    }
    .ep-elegir .pf-cab-btns {
      justify-content: flex-end;
    }
    .ep-op {
      display: grid;
      gap: 2px;
      font-size: var(--gx-texto-sm);
    }
  `,
})
export class ErpPersona implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly empleadoId = input.required<number>();
  /** Avisa cuando cambió el vínculo: la cabecera de la página se vuelve a leer. */
  readonly cambiado = output<void>();

  readonly datos = signal<PersonaErp | null>(null);
  readonly cargando = signal(true);
  readonly error = signal('No se pudo leer el ERP.');
  readonly eligiendo = signal(false);
  readonly confirmando = signal<'desvincular' | 'ignorar' | null>(null);
  readonly guardando = signal(false);
  readonly elegidoId = signal<string | null>(null);
  readonly vinculada = computed(() => {
    const v = this.datos()?.vinculo;
    return v?.estado === 'vinculada' ? v : null;
  });
  readonly elegidoTambien = computed(() => this.datos()?.opciones.find((o) => o.id === this.elegidoId())?.tambien ?? []);

  readonly fecha = fechaLarga;

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.datos.set(await this.api.get<PersonaErp>(`/integraciones/erpnext/personas/${this.empleadoId()}`));
    } catch (e) {
      this.datos.set(null);
      this.error.set(mensaje(e, 'No se pudo leer el ERP. Revisa que la integración esté configurada.'));
    } finally {
      this.cargando.set(false);
    }
  }

  empezar(): void {
    const d = this.datos();
    this.elegidoId.set(d?.vinculo?.estado === 'vinculada' ? d.vinculo.erp.id : (d?.sugerido?.id ?? null));
    this.eligiendo.set(true);
  }

  async vincular(erpEmpleado: string | null): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.put(`/integraciones/erpnext/personas/${this.empleadoId()}`, { erpEmpleado });
      this.toast.add({ severity: 'success', summary: erpEmpleado ? `Vinculada a ${erpEmpleado}` : 'Marcada como «No va al ERP»' });
      this.eligiendo.set(false);
      this.confirmando.set(null);
      await this.cargar();
      this.cambiado.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: mensaje(e, 'Algo salió mal') });
    } finally {
      this.guardando.set(false);
    }
  }

  async desvincular(): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.del(`/integraciones/erpnext/personas/${this.empleadoId()}`);
      this.toast.add({ severity: 'success', summary: 'Desvinculada del ERP' });
      this.confirmando.set(null);
      await this.cargar();
      this.cambiado.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo desvincular', detail: mensaje(e, 'Algo salió mal') });
    } finally {
      this.guardando.set(false);
    }
  }

  estadoTexto(estado: string | null): string {
    return estado === 'Active' ? 'Activa' : estado === 'Left' ? 'De baja' : estado === 'Inactive' ? 'Inactiva' : estado === 'Suspended' ? 'Suspendida' : (estado ?? '—');
  }
}

function mensaje(e: unknown, porDefecto: string): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : porDefecto;
}
