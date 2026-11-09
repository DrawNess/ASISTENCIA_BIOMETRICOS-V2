import { Component, effect, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import { MapaMarca } from './mapa-marca';

/** GET /marcas-fuera/:id: una marca hecha desde la app del celular (ADR-066). */
interface MarcaFueraDetalle {
  id: number;
  fecha: string;
  hora: string;
  latitud: number;
  longitud: number;
  precisionM: number;
  mapa: string;
  alertas: Array<{ codigo: string; texto: string }>;
  comentario: string | null;
  estado: 'por_revisar' | 'aceptada' | 'rechazada';
  foto: string | null;
  fotoBorrada: boolean;
  revisadoPor: string | null;
  revisadoEn: string | null;
  motivoRechazo: string | null;
  empleado: {
    id: number;
    nombre: string;
    cargo: string | null;
    area: string | null;
    sucursal: string;
    fotoPerfil: string | null;
  };
  celular: string | null;
  puedeRevisar: boolean;
}

/**
 * La ventana de una marca hecha desde la app del celular: la foto al marcar
 * junto a la de perfil, lo que escribió la persona, las alertas y lo que dijo
 * el jefe, con el mapa al lado (ADR-108). Quien la revisa la acepta o la rechaza
 * desde aquí. Se abre desde Últimas marcaciones, la ficha de la persona, las
 * marcas del día de Reportes y Mi asistencia.
 */
@Component({
  selector: 'app-marca-fuera-dialog',
  imports: [FormsModule, DialogModule, MapaMarca],
  styles: `
    /* La ficha de la marca a la izquierda y el mapa al lado, del mismo alto */
    .mfd-cuerpo {
      display: grid;
      grid-template-columns: minmax(0, 24rem) minmax(0, 1fr);
      gap: 18px;
    }
    @media (max-width: 760px) {
      .mfd-cuerpo {
        grid-template-columns: minmax(0, 1fr);
      }
      .mfd-mapa {
        height: 260px;
      }
    }
    .mfd-fotos {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .mfd-foto {
      width: 100%;
      aspect-ratio: 3 / 4;
      object-fit: cover;
      border-radius: 12px;
      background: #f1f3f6;
      display: block;
    }
    .mfd-vacia {
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 10px;
      font-size: 12px;
    }
    .mfd-pie {
      font-size: 11px;
      text-align: center;
      margin-top: 4px;
      color: var(--color-gx-muted, #57606a);
    }
    .mfd-alerta {
      display: inline-flex;
      gap: 6px;
      align-items: center;
      font-size: 12px;
      color: #8a3b00;
      background: #ffe3cc;
      border-radius: 999px;
      padding: 3px 10px;
    }
    .mfd-comentario {
      background: #f1f3f6;
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 14px;
      line-height: 1.4;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .mfd-comentario small {
      display: block;
      font-size: 11px;
      font-weight: 700;
      color: var(--color-gx-muted, #57606a);
    }
    .mfd-estado {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      border-radius: 999px;
      padding: 3px 10px;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="visible.set($event)"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="true"
      appendTo="body"
      [style]="{ width: '56rem', maxWidth: '96vw' }"
      header="Marca desde el celular"
    >
      <!-- Los botones usan el estilo de Solicitudes (pm-btn), que cuelga de .permisos-v2 -->
      <div class="permisos-v2" style="display: block; padding: 0">
        @if (cargando()) {
          <p class="text-gx-muted py-8 text-center text-sm">Cargando…</p>
        } @else if (error()) {
          <p class="text-gx-muted py-8 text-center text-sm">{{ error() }}</p>
        } @else if (m(); as m) {
          <div class="mfd-cuerpo">
            <div class="flex min-w-0 flex-col gap-3">
              <div>
                <strong>{{ m.empleado.nombre }}</strong>
                <div class="text-gx-muted text-xs">
                  {{ unir(m.empleado.cargo, m.empleado.area, m.empleado.sucursal) }}
                </div>
              </div>
              <div class="mfd-fotos">
                <div>
                  @if (m.foto) {
                    <img class="mfd-foto" [src]="'/api/v1' + m.foto" alt="Foto al marcar" />
                  } @else {
                    <div class="mfd-foto mfd-vacia text-gx-muted">
                      {{ m.fotoBorrada ? 'La foto se borró a los 90 días' : 'Sin foto' }}
                    </div>
                  }
                  <div class="mfd-pie">Al marcar</div>
                </div>
                <div>
                  @if (m.empleado.fotoPerfil) {
                    <img
                      class="mfd-foto"
                      [src]="
                        m.empleado.fotoPerfil.startsWith('/api/')
                          ? m.empleado.fotoPerfil
                          : '/api/v1' + m.empleado.fotoPerfil
                      "
                      alt="Foto de perfil"
                    />
                  } @else {
                    <div class="mfd-foto mfd-vacia text-gx-muted">Sin foto de perfil</div>
                  }
                  <div class="mfd-pie">Foto de perfil</div>
                </div>
              </div>
              <div class="text-sm">
                <div>
                  <strong>{{ fecha(m.fecha) }} a las {{ m.hora }}</strong>
                </div>
                @if (m.celular) {
                  <div class="text-gx-muted">Celular: {{ m.celular }}</div>
                }
              </div>
              @if (m.comentario) {
                <div class="mfd-comentario"><small>Comentario</small>{{ m.comentario }}</div>
              }
              @if (m.alertas.length) {
                <div class="flex flex-wrap gap-1.5">
                  @for (a of m.alertas; track a.codigo) {
                    <span class="mfd-alerta"
                      ><i aria-hidden="true" class="pi pi-exclamation-triangle"></i
                      >{{ a.texto }}</span
                    >
                  }
                </div>
              }
              <div class="text-sm">
                @switch (m.estado) {
                  @case ('aceptada') {
                    <span class="mfd-estado" style="background: #ddf4e4; color: #0f8a3c"
                      >Aceptada</span
                    >
                  }
                  @case ('rechazada') {
                    <span class="mfd-estado" style="background: #fff1f1; color: #d10000"
                      >Rechazada</span
                    >
                  }
                  @default {
                    <span class="mfd-estado" style="background: #fff7e0; color: #8a5a00"
                      >Por revisar</span
                    >
                  }
                }
                @if (m.revisadoPor) {
                  <span class="text-gx-muted">
                    por {{ m.revisadoPor
                    }}{{ m.revisadoEn ? ', ' + cuando(m.revisadoEn) : '' }}</span
                  >
                }
                @if (m.motivoRechazo) {
                  <div class="text-gx-muted mt-1">Motivo: {{ m.motivoRechazo }}</div>
                }
              </div>
              @if (m.puedeRevisar) {
                @if (rechazando()) {
                  <div class="flex flex-col gap-2">
                    <p class="text-xs">
                      Se borra la marca: ese día se recalcula sin ella y puede quedar como falta.
                      {{ m.empleado.nombre }} recibe el motivo.
                    </p>
                    <textarea
                      class="w-full rounded border p-2 text-sm"
                      rows="2"
                      [(ngModel)]="motivo"
                      placeholder="Motivo"
                    ></textarea>
                    <div class="flex justify-end gap-2">
                      <button
                        type="button"
                        class="pm-btn pm-btn-suave"
                        (click)="rechazando.set(false)"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        class="pm-btn pm-btn-primario"
                        [disabled]="trabajando() || motivo.trim().length < 3"
                        (click)="rechazar()"
                      >
                        Rechazar
                      </button>
                    </div>
                  </div>
                } @else {
                  <div class="flex gap-2">
                    @if (m.estado === 'por_revisar') {
                      <button
                        type="button"
                        class="pm-btn pm-btn-primario"
                        [disabled]="trabajando()"
                        (click)="aceptar()"
                      >
                        <i aria-hidden="true" class="pi pi-check"></i>Aceptar
                      </button>
                    }
                    <button
                      type="button"
                      class="pm-btn pm-btn-suave"
                      [disabled]="trabajando()"
                      (click)="rechazando.set(true)"
                    >
                      <i aria-hidden="true" class="pi pi-times"></i
                      >{{ m.estado === 'aceptada' ? 'Rechazar de todos modos' : 'Rechazar' }}
                    </button>
                  </div>
                }
              }
            </div>
            <app-mapa-marca
              class="mfd-mapa"
              [latitud]="m.latitud"
              [longitud]="m.longitud"
              [precisionM]="m.precisionM"
              [enlace]="m.mapa"
            />
          </div>
        }
      </div>
    </p-dialog>
  `,
})
export class MarcaFueraDialog {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  readonly id = input<number | null>(null);
  readonly cambio = output<void>();

  readonly m = signal<MarcaFueraDetalle | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly trabajando = signal(false);
  readonly rechazando = signal(false);
  motivo = '';

  constructor() {
    effect(() => {
      const id = this.id();
      if (this.visible() && id) void this.cargar(id);
    });
  }

  private async cargar(id: number): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    this.rechazando.set(false);
    this.motivo = '';
    try {
      this.m.set(await this.api.get<MarcaFueraDetalle>(`/marcas-fuera/${id}`));
    } catch (e) {
      this.m.set(null);
      this.error.set(
        e instanceof HttpErrorResponse && e.status === 404
          ? 'La foto y la ubicación las ven la persona y quien revisa sus marcas.'
          : 'No se pudo cargar la marca.',
      );
    } finally {
      this.cargando.set(false);
    }
  }

  unir(...partes: Array<string | null | undefined>): string {
    return partes.filter((x) => !!x).join(' · ');
  }

  fecha(f: string): string {
    const [y, m, d] = f.split('-');
    return `${d}/${m}/${y}`;
  }

  cuando(iso: string): string {
    return new Date(iso).toLocaleString('es-BO', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  async aceptar(): Promise<void> {
    const m = this.m();
    if (!m) return;
    await this.hacer(() => this.api.post(`/marcas-fuera/${m.id}/aceptar`, {}), 'Marca aceptada');
  }

  async rechazar(): Promise<void> {
    const m = this.m();
    if (!m) return;
    await this.hacer(
      () => this.api.post(`/marcas-fuera/${m.id}/rechazar`, { motivo: this.motivo.trim() }),
      'Marca rechazada: se borró de ese día',
    );
  }

  private async hacer(accion: () => Promise<unknown>, listo: string): Promise<void> {
    this.trabajando.set(true);
    try {
      await accion();
      this.toast.add({ severity: 'success', summary: listo });
      this.cambio.emit();
      const id = this.id();
      if (id) await this.cargar(id);
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : String(e);
      this.toast.add({
        severity: 'error',
        summary: 'No se pudo',
        detail: Array.isArray(msg) ? msg.join(' ') : msg,
      });
    } finally {
      this.trabajando.set(false);
    }
  }
}
