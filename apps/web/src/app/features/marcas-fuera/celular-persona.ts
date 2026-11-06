import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import { MarcaFueraDialog } from './marca-fuera-dialog';
import {
  ESTADO_CELULAR,
  ESTADO_MARCA,
  ORIGEN_MARCA,
  cuandoCorto,
  fechaCorta,
  type CelularDto,
  type CelularPersonaDto,
  type MarcaFueraFila,
} from './modelo';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/**
 * Lo del celular de una persona, en su ficha (ADR-066): las marcas de hoy
 * (las del celular con la foto y el mapa), las del celular del periodo, si
 * puede marcar afuera y desde qué celular. Su jefe y RRHH aceptan o rechazan
 * las marcas desde aquí; RRHH también da el permiso y aprueba los celulares.
 * Si quien mira no revisa a esa persona, no se muestra.
 *
 * `modo="propio"` (Mi perfil) muestra solo el permiso y los celulares.
 */
@Component({
  selector: 'app-celular-persona',
  imports: [FormsModule, DialogModule, MarcaFueraDialog],
  styles: `
    :host {
      display: block;
    }
    .cp {
      padding: 16px 18px;
      gap: 14px;
      border-color: var(--gx-borde-control);
      box-shadow: 0 1px 2px rgba(16, 24, 40, 0.05);
    }
    .cp-cab {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .cp-h2 {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
      color: var(--gx-azul);
    }
    .cp-h3 {
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--gx-gris);
    }
    .cp-estado {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
      border-radius: 999px;
      padding: 4px 12px;
    }
    .cp-si {
      background: var(--gx-verde-fondo);
      color: var(--gx-verde-texto);
    }
    .cp-no {
      background: var(--pm-caja-gris);
      color: var(--pm-gris-texto);
    }
    .cp-hoy {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
      gap: 10px;
    }
    .cp-marca {
      display: flex;
      gap: 10px;
      border: 1px solid var(--gx-borde);
      border-radius: 12px;
      padding: 10px;
      background: var(--gx-superficie);
    }
    .cp-rechazada {
      opacity: 0.65;
    }
    /* La marca del celular: celeste si ya se acepto; con el borde azul Gemmatex si falta revisarla */
    .cp-marca-cel {
      background: #eef4ff;
      border-color: #b9d1fb;
    }
    .cp-marca-revisar {
      border: 2px solid #0b4db5;
    }
    .cp-mini {
      width: 56px;
      height: 72px;
      flex-shrink: 0;
      object-fit: cover;
      border-radius: 8px;
      background: var(--pm-caja-gris);
      border: 0;
      padding: 0;
      cursor: pointer;
      display: grid;
      place-items: center;
      color: var(--gx-gris);
    }
    .cp-mini img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 8px;
    }
    .cp-hora {
      font-size: 20px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      line-height: 1.1;
    }
    .cp-alerta {
      display: inline-flex;
      gap: 4px;
      align-items: center;
      font-size: 11px;
      color: #8a3b00;
      background: #ffe3cc;
      border-radius: 999px;
      padding: 1px 8px;
    }
    .cp-pastilla {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      border-radius: 999px;
      padding: 1px 8px;
    }
    .cp-aceptada {
      background: #ddf4e4;
      color: #0f8a3c;
    }
    .cp-por_revisar {
      background: #fff7e0;
      color: #8a5a00;
    }
    .cp-rechazada-p {
      background: #fff1f1;
      color: #d10000;
    }
    .cp-tabla {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .cp-tabla td {
      padding: 7px 6px;
      border-top: 1px solid var(--pm-borde-suave);
      vertical-align: middle;
    }
    .cp-tabla .cp-mini {
      width: 36px;
      height: 46px;
    }
    .cp-comentario {
      margin-top: 4px;
      font-size: 13px;
      line-height: 1.35;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .cp-acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }
    .cp-link {
      color: var(--gx-azul);
      font-weight: 700;
      background: none;
      border: 0;
      padding: 0;
      cursor: pointer;
      text-decoration: none;
    }
    .cp-link:hover {
      text-decoration: underline;
    }
  `,
  template: `
    @if (d(); as d) {
      @if (modo() === 'ficha' || d.habilitado || d.celulares.length) {
        <section class="permisos-v2 pm-card cp no-print">
          <div class="cp-cab">
            <div>
              <h2 class="cp-h2">
                {{ modo() === 'ficha' ? 'Marcas de hoy y celular' : 'Marcar desde el celular' }}
              </h2>
              @if (modo() === 'ficha') {
                <div class="pm-muted text-sm">{{ fechaLarga(d.hoy) }}</div>
              }
            </div>
            <div class="flex flex-wrap items-center gap-2">
              @if (d.habilitado) {
                <span class="cp-estado cp-si"
                  ><i aria-hidden="true" class="pi pi-mobile"></i>Marca desde el celular</span
                >
              } @else {
                <span class="cp-estado cp-no">No marca desde el celular</span>
              }
              @if (d.gestiona && d.tieneUsuario) {
                <button
                  type="button"
                  class="pm-btn pm-btn-suave pm-btn-chico"
                  [disabled]="trabajando()"
                  (click)="habilitar(!d.habilitado)"
                >
                  {{ d.habilitado ? 'Quitar permiso' : 'Dar permiso' }}
                </button>
              }
            </div>
          </div>

          @if (modo() === 'ficha') {
            <!-- Hoy: todas sus marcas; las del celular con la foto y el mapa -->
            <div>
              @if (!d.hoyMarcas.length) {
                <p class="pm-muted text-sm">Hoy todavía no marcó.</p>
              } @else {
                <div class="cp-hoy">
                  @for (x of d.hoyMarcas; track $index) {
                    <div
                      class="cp-marca"
                      [class.cp-marca-cel]="!!x.movil"
                      [class.cp-marca-revisar]="x.movil?.estado === 'por_revisar'"
                      [class.cp-rechazada]="x.movil?.estado === 'rechazada'"
                    >
                      @if (x.movil; as m) {
                        <button
                          type="button"
                          class="cp-mini"
                          [attr.aria-label]="'Ver la foto de las ' + m.hora"
                          (click)="ver(m)"
                        >
                          @if (m.foto) {
                            <img [src]="'/api/v1' + m.foto" alt="" loading="lazy" />
                          } @else {
                            <i aria-hidden="true" class="pi pi-image"></i>
                          }
                        </button>
                      }
                      <div class="min-w-0 flex-1">
                        <div class="cp-hora" [style.color]="x.movil ? '#0b4db5' : null">
                          @if (x.movil) {
                            <i aria-hidden="true" class="pi pi-mobile" style="font-size: 0.7em"></i>
                          }
                          {{ x.hora }}
                        </div>
                        @if (x.movil; as m) {
                          <div class="text-sm">
                            Celular ·
                            <span class="cp-pastilla" [class]="claseEstado(m)">{{
                              estadoMarca[m.estado]
                            }}</span>
                          </div>
                          <div class="pm-muted text-xs">
                            Unos {{ m.precisionM }} m ·
                            <a class="cp-link" [href]="m.mapa" target="_blank" rel="noopener"
                              >Google Maps</a
                            >
                          </div>
                          @if (m.comentario) {
                            <div class="cp-comentario">{{ m.comentario }}</div>
                          }
                          @for (a of m.alertas; track a.codigo) {
                            <div class="mt-1">
                              <span class="cp-alerta"
                                ><i aria-hidden="true" class="pi pi-exclamation-triangle"></i
                                >{{ a.texto }}</span
                              >
                            </div>
                          }
                          @if (m.motivoRechazo) {
                            <div class="pm-muted text-xs">Motivo: {{ m.motivoRechazo }}</div>
                          }
                          <div class="cp-acciones">
                            @if (m.puedeRevisar && m.estado === 'por_revisar') {
                              <button
                                type="button"
                                class="pm-btn pm-btn-primario pm-btn-chico"
                                [disabled]="trabajando()"
                                (click)="aceptar(m)"
                              >
                                Aceptar
                              </button>
                            }
                            @if (m.puedeRevisar) {
                              <button
                                type="button"
                                class="pm-btn pm-btn-suave pm-btn-chico"
                                [disabled]="trabajando()"
                                (click)="pedirRechazo({ tipo: 'marca', m })"
                              >
                                Rechazar
                              </button>
                            }
                          </div>
                        } @else {
                          <div class="text-sm">{{ origen(x.origen) }}</div>
                          @if (x.lugar || x.motivo) {
                            <div class="pm-muted text-xs">{{ x.lugar ?? x.motivo }}</div>
                          }
                        }
                      </div>
                    </div>
                  }
                </div>
              }
            </div>

            <!-- Las del celular del periodo, menos las de hoy -->
            @if (delPeriodo().length) {
              <div>
                <h3 class="cp-h3">
                  Desde el celular, del {{ fecha(d.desde) }} al {{ fecha(d.hasta) }}
                  @if (porRevisar()) {
                    · {{ porRevisar() }} por revisar
                  }
                </h3>
                <div class="overflow-x-auto">
                  <table class="cp-tabla">
                    <tbody>
                      @for (m of delPeriodo(); track m.id) {
                        <tr [class.cp-rechazada]="m.estado === 'rechazada'">
                          <td class="whitespace-nowrap">
                            <strong>{{ fecha(m.fecha) }}</strong>
                            <span
                              class="marca-cel ml-1"
                              [class.marca-cel-revisar]="m.estado === 'por_revisar'"
                              ><i aria-hidden="true" class="pi pi-mobile"></i>{{ m.hora }}</span
                            >
                          </td>
                          <td>
                            <button
                              type="button"
                              class="cp-mini"
                              [attr.aria-label]="'Ver la foto del ' + fecha(m.fecha)"
                              (click)="ver(m)"
                            >
                              @if (m.foto) {
                                <img [src]="'/api/v1' + m.foto" alt="" loading="lazy" />
                              } @else {
                                <i aria-hidden="true" class="pi pi-image"></i>
                              }
                            </button>
                          </td>
                          <td>
                            <span class="cp-pastilla" [class]="claseEstado(m)">{{
                              estadoMarca[m.estado]
                            }}</span>
                            @if (m.alertas.length) {
                              <span class="cp-alerta ml-1" [title]="alertasTexto(m)"
                                ><i aria-hidden="true" class="pi pi-exclamation-triangle"></i
                                >{{ m.alertas.length }}</span
                              >
                            }
                            @if (m.revisadoPor) {
                              <div class="pm-muted text-xs">{{ m.revisadoPor }}</div>
                            }
                            @if (m.comentario) {
                              <div class="cp-comentario">{{ m.comentario }}</div>
                            }
                          </td>
                          <td>
                            <a
                              class="cp-link text-xs"
                              [href]="m.mapa"
                              target="_blank"
                              rel="noopener"
                              >Google Maps</a
                            >
                          </td>
                          <td class="text-right whitespace-nowrap">
                            @if (m.puedeRevisar && m.estado === 'por_revisar') {
                              <button
                                type="button"
                                class="pm-btn pm-btn-primario pm-btn-chico"
                                [disabled]="trabajando()"
                                (click)="aceptar(m)"
                              >
                                Aceptar
                              </button>
                            }
                            @if (m.puedeRevisar) {
                              <button
                                type="button"
                                class="pm-btn pm-btn-suave pm-btn-chico ml-1"
                                [disabled]="trabajando()"
                                (click)="pedirRechazo({ tipo: 'marca', m })"
                              >
                                Rechazar
                              </button>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            }
          }

          <!-- Desde qué celular marca -->
          @if (d.habilitado || d.celulares.length) {
            <div>
              <h3 class="cp-h3">Celular para marcar</h3>
              @if (!d.celulares.length) {
                <p class="pm-muted text-sm">
                  {{ d.propia ? 'Todavía no entraste' : 'Todavía no entró' }} desde la app del
                  celular. El primer celular desde el que {{ d.propia ? 'entres' : 'entre' }} queda
                  habilitado para marcar.
                </p>
              } @else {
                <div class="overflow-x-auto">
                  <table class="cp-tabla">
                    <tbody>
                      @for (c of visibles(); track c.id) {
                        <tr
                          [class.cp-rechazada]="c.estado === 'rechazado' || c.estado === 'revocado'"
                        >
                          <td>
                            <strong>{{ c.nombre ?? 'Sin nombre' }}</strong>
                            <div class="pm-muted text-xs">
                              {{ unir(c.plataforma, c.versionApp ? 'app ' + c.versionApp : null) }}
                            </div>
                          </td>
                          <td>
                            {{ estadoCelular[c.estado] }}
                            @if (c.motivo) {
                              <div class="pm-muted text-xs">"{{ c.motivo }}"</div>
                            }
                            @if (c.resueltoPor) {
                              <div class="pm-muted text-xs">
                                {{ c.resueltoPor }}, {{ cuando(c.resueltoEn) }}
                              </div>
                            }
                          </td>
                          <td class="pm-muted text-xs">
                            @if (c.ultimoUso) {
                              Último uso {{ cuando(c.ultimoUso) }}
                            }
                          </td>
                          @if (d.gestiona) {
                            <td class="text-right whitespace-nowrap">
                              @if (c.estado === 'pendiente') {
                                <button
                                  type="button"
                                  class="pm-btn pm-btn-primario pm-btn-chico"
                                  [disabled]="trabajando()"
                                  (click)="aprobarCelular(c)"
                                >
                                  Aprobar
                                </button>
                                <button
                                  type="button"
                                  class="pm-btn pm-btn-suave pm-btn-chico ml-1"
                                  [disabled]="trabajando()"
                                  (click)="pedirRechazo({ tipo: 'celular', c })"
                                >
                                  Rechazar
                                </button>
                              } @else if (c.estado === 'activo') {
                                <button
                                  type="button"
                                  class="pm-btn pm-btn-suave pm-btn-chico"
                                  [disabled]="trabajando()"
                                  (click)="pedirRechazo({ tipo: 'celular', c })"
                                >
                                  Dar de baja
                                </button>
                              } @else if (c.estado !== 'inactivo') {
                                <button
                                  type="button"
                                  class="pm-btn pm-btn-suave pm-btn-chico"
                                  [disabled]="trabajando()"
                                  (click)="aprobarCelular(c)"
                                >
                                  Habilitar
                                </button>
                              }
                            </td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                @if (ocultos() > 0) {
                  <button type="button" class="cp-link mt-2 text-sm" (click)="todos.set(true)">
                    Ver {{ ocultos() }}
                    {{ ocultos() === 1 ? 'celular anterior' : 'celulares anteriores' }}
                  </button>
                }
                @if (d.propia) {
                  <p class="pm-muted mt-2 text-xs">
                    Si cambias de celular, entra a la app desde el nuevo y toca "Pedir marcar desde
                    este celular". RR.HH. lo aprueba.
                  </p>
                }
              }
            </div>
          }
        </section>
      }
    }

    <app-marca-fuera-dialog [(visible)]="verVisible" [id]="verId()" (cambio)="recargar(true)" />

    <p-dialog
      [visible]="!!rechazando()"
      (visibleChange)="!$event && rechazando.set(null)"
      [modal]="true"
      [draggable]="false"
      appendTo="body"
      [style]="{ width: '26rem', maxWidth: '96vw' }"
      [header]="rechazando()?.tipo === 'marca' ? 'Rechazar la marca' : 'Celular'"
    >
      <div class="permisos-v2" style="display: block; padding: 0">
        @if (rechazando(); as r) {
          @if (r.tipo === 'marca') {
            <p class="mb-2 text-sm">
              Se borra la marca del {{ fecha(r.m.fecha) }} a las {{ r.m.hora }}: ese día se
              recalcula sin ella y puede quedar como falta. La persona recibe el motivo.
            </p>
          } @else {
            <p class="mb-2 text-sm">
              {{ r.c.estado === 'activo' ? 'Dar de baja' : 'Rechazar' }}
              {{ r.c.nombre ?? 'el celular' }}: no podrá marcar desde ahí.
            </p>
          }
          <textarea
            class="w-full rounded border p-2 text-sm"
            rows="3"
            [(ngModel)]="motivo"
            [placeholder]="r.tipo === 'marca' ? 'Motivo' : 'Motivo (opcional)'"
          ></textarea>
          <div class="mt-3 flex justify-end gap-2">
            <button type="button" class="pm-btn pm-btn-suave" (click)="rechazando.set(null)">
              Cancelar
            </button>
            <button
              type="button"
              class="pm-btn pm-btn-primario"
              [disabled]="trabajando() || (r.tipo === 'marca' && motivo.trim().length < 3)"
              (click)="confirmarRechazo()"
            >
              {{ r.tipo === 'celular' && r.c.estado === 'activo' ? 'Dar de baja' : 'Rechazar' }}
            </button>
          </div>
        }
      </div>
    </p-dialog>
  `,
})
export class CelularPersona {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly empleadoId = input<number | null>(null);
  readonly desde = input<string | null>(null);
  readonly hasta = input<string | null>(null);
  readonly modo = input<'ficha' | 'propio'>('ficha');
  /** Aceptar o rechazar cambia el día: la ficha se recarga. */
  readonly cambio = output<void>();

  readonly estadoMarca = ESTADO_MARCA;
  readonly estadoCelular = ESTADO_CELULAR;
  readonly fecha = fechaCorta;
  readonly cuando = cuandoCorto;

  readonly d = signal<CelularPersonaDto | null>(null);
  readonly trabajando = signal(false);
  readonly todos = signal(false);
  readonly verVisible = signal(false);
  readonly verId = signal<number | null>(null);
  readonly rechazando = signal<
    { tipo: 'marca'; m: MarcaFueraFila } | { tipo: 'celular'; c: CelularDto } | null
  >(null);
  motivo = '';

  /** Las del celular del periodo que no son de hoy (las de hoy van arriba). */
  readonly delPeriodo = computed(() => {
    const d = this.d();
    return d ? d.marcas.filter((m) => m.fecha !== d.hoy) : [];
  });
  readonly porRevisar = computed(
    () => this.d()?.marcas.filter((m) => m.estado === 'por_revisar').length ?? 0,
  );
  /** Los celulares que cuentan; los rechazados y dados de baja, a pedido. */
  readonly visibles = computed(() => {
    const cs = this.d()?.celulares ?? [];
    if (this.todos()) return cs;
    const vivos = cs.filter((c) => c.estado === 'activo' || c.estado === 'pendiente');
    return vivos.length ? vivos : cs.slice(0, 1);
  });
  readonly ocultos = computed(() => (this.d()?.celulares.length ?? 0) - this.visibles().length);

  constructor() {
    effect(() => {
      const id = this.empleadoId();
      const desde = this.desde();
      const hasta = this.hasta();
      if (id) void this.cargar(id, desde, hasta);
    });
  }

  private async cargar(id: number, desde: string | null, hasta: string | null): Promise<void> {
    try {
      this.d.set(
        await this.api.get<CelularPersonaDto>(`/marcas-fuera/persona/${id}`, {
          ...(desde ? { desde } : {}),
          ...(hasta ? { hasta } : {}),
        }),
      );
    } catch {
      // 404: quien mira no revisa a esta persona; el panel no se muestra
      this.d.set(null);
    }
  }

  async recargar(avisar = false): Promise<void> {
    const id = this.empleadoId();
    if (id) await this.cargar(id, this.desde(), this.hasta());
    if (avisar) this.cambio.emit();
  }

  fechaLarga(f: string): string {
    const [y, m, d] = f.split('-').map(Number);
    const dia = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
    return `Hoy, ${DIAS[dia]} ${d} de ${MESES[m! - 1]}`;
  }

  origen(o: string): string {
    return ORIGEN_MARCA[o] ?? o;
  }

  claseEstado(m: MarcaFueraFila): string {
    return m.estado === 'rechazada' ? 'cp-pastilla cp-rechazada-p' : `cp-pastilla cp-${m.estado}`;
  }

  alertasTexto(m: MarcaFueraFila): string {
    return m.alertas.map((a) => a.texto).join(' · ');
  }

  unir(...partes: Array<string | null | undefined>): string {
    return partes.filter((x) => !!x).join(' · ');
  }

  ver(m: MarcaFueraFila): void {
    this.verId.set(m.id);
    this.verVisible.set(true);
  }

  async aceptar(m: MarcaFueraFila): Promise<void> {
    await this.hacer(
      () => this.api.post(`/marcas-fuera/${m.id}/aceptar`, {}),
      `Marca de las ${m.hora} aceptada`,
    );
  }

  pedirRechazo(r: { tipo: 'marca'; m: MarcaFueraFila } | { tipo: 'celular'; c: CelularDto }): void {
    this.motivo = '';
    this.rechazando.set(r);
  }

  async confirmarRechazo(): Promise<void> {
    const r = this.rechazando();
    if (!r) return;
    const ok =
      r.tipo === 'marca'
        ? await this.hacer(
            () => this.api.post(`/marcas-fuera/${r.m.id}/rechazar`, { motivo: this.motivo.trim() }),
            'Marca rechazada: se borró de ese día',
          )
        : await this.hacer(
            () =>
              this.api.post(`/celulares/${r.c.id}/rechazar`, {
                motivo: this.motivo.trim() || undefined,
              }),
            r.c.estado === 'activo' ? 'Celular dado de baja' : 'Pedido rechazado',
          );
    if (ok) this.rechazando.set(null);
  }

  async aprobarCelular(c: CelularDto): Promise<void> {
    await this.hacer(
      () => this.api.post(`/celulares/${c.id}/aprobar`, {}),
      `Ya marca desde ${c.nombre ?? 'el celular nuevo'}`,
    );
  }

  async habilitar(si: boolean): Promise<void> {
    const id = this.empleadoId();
    if (!id) return;
    await this.hacer(
      () => this.api.post(`/celulares/personas/${id}/habilitar`, { habilitado: si }),
      si ? 'Ya puede marcar desde el celular' : 'Ya no marca desde el celular',
    );
  }

  private async hacer(accion: () => Promise<unknown>, listo: string): Promise<boolean> {
    this.trabajando.set(true);
    try {
      await accion();
      this.toast.add({ severity: 'success', summary: listo });
      await this.recargar(true);
      return true;
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : String(e);
      this.toast.add({
        severity: 'error',
        summary: 'No se pudo',
        detail: Array.isArray(msg) ? msg.join(' ') : msg,
      });
      return false;
    } finally {
      this.trabajando.set(false);
    }
  }
}
