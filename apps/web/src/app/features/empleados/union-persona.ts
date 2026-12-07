import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { bonito, fechaLarga } from './persona-modelo';

interface Candidato {
  id: number;
  nombre: string;
  pin: string;
  sucursal: string;
  activo: boolean;
  cuenta: string | null;
  erp: string | null;
  marcas: number;
  mismoNombre: boolean;
  mismoErp: boolean;
}

interface EstadoUnion {
  unidoA: { id: number; nombre: string } | null;
  unidos: Array<{ unionId: number | null; id: number; nombre: string; pin: string; sucursal: string; cuando: string | null; por: string | null }>;
  candidatos: Candidato[];
}

interface Registro {
  id: number;
  nombre: string;
  pin: string;
  sucursal: string;
  activo: boolean;
  cuenta: string | null;
  erp: string | null;
  marcas: number;
}

interface Previa {
  principal: Registro;
  otro: Registro;
  pasan: Array<{ que: string; n: number }>;
  /** Lo de antes de la fecha de corte y a quién va (null = se queda en el registro unido). */
  antes: { a: string | null; marcas: number; otros: number } | null;
  sugerencia: { desde: string; texto: string } | null;
  avisos: string[];
  freno: string | null;
}

/**
 * Otros registros de la misma persona (ADR-139). Un traslado de sucursal deja dos registros: el
 * equipo nuevo no la conoce y la app crea otro. Aquí se unen: todo pasa al que queda (el de la
 * cuenta) y el ID del otro sigue sirviendo. Se puede separar.
 */
@Component({
  selector: 'app-union-persona',
  imports: [FormsModule, RouterLink, DialogModule, SelectModule],
  template: `
    <section class="pf-card pf-seccion">
      <header class="pf-seccion-cab">
        <h2 class="pf-h2">Otros registros de esta persona</h2>
        @if (estado() && !estado()!.unidoA) {
          <div class="pf-cab-btns">
            <button type="button" class="pf-editar" (click)="abrir()"><i class="pi pi-clone"></i> Unir con otro registro</button>
          </div>
        }
      </header>

      @if (estado(); as e) {
        @if (e.unidoA) {
          <p class="up-texto">
            Este registro está unido a <a [routerLink]="['/empleados', e.unidoA.id, 'equipo']">{{ e.unidoA.nombre }}</a>. Sus marcas nuevas van allá; para separarlos,
            entra a ese registro.
          </p>
        } @else {
          @for (x of e.unidos; track x.id) {
            <div class="up-fila">
              <div class="up-fila-datos">
                <b>ID {{ x.pin }} · {{ bonito(x.sucursal) }}</b>
                <span class="up-gris">Unido{{ x.cuando ? ' el ' + fecha(x.cuando) : '' }}{{ x.por ? ' por ' + x.por : '' }}. Si marca con ese ID, la marca llega aquí.</span>
              </div>
              @if (separando() === x.unionId) {
                <div class="up-confirma">
                  <span>Sus marcas y lo demás vuelven a ese registro.</span>
                  <button type="button" class="pf-btn" [disabled]="trabajando()" (click)="separando.set(null)">Cancelar</button>
                  <button type="button" class="pf-btn pf-btn-primario" [disabled]="trabajando()" (click)="separar(x.unionId!)">Sí, separar</button>
                </div>
              } @else if (x.unionId) {
                <button type="button" class="pf-btn" [disabled]="trabajando()" (click)="separando.set(x.unionId)"><i class="pi pi-arrows-h"></i> Separar</button>
              }
            </div>
          } @empty {
            <p class="up-texto up-gris">
              Ninguno. Si un traslado le creó otro registro en otro equipo, únelos: sus marcas, permisos y lo demás pasan al registro que queda.
            </p>
          }
        }
      } @else if (cargando()) {
        <p class="up-texto up-gris">Cargando…</p>
      } @else {
        <p class="up-texto up-gris">No se pudo cargar.</p>
      }

      <p-dialog header="Unir con otro registro" [visible]="ventana()" (visibleChange)="ventana.set($event)" [modal]="true" [style]="{ width: '44rem' }" [breakpoints]="{ '640px': '96vw' }" [draggable]="false">
        <p class="up-texto">Elige el otro registro de la misma persona (por ejemplo, el que se creó al trasladarla a otra sucursal).</p>
        <p-select
          appendTo="body"
          [options]="opciones()"
          optionLabel="etiqueta"
          optionValue="id"
          [filter]="true"
          filterBy="etiqueta"
          placeholder="Buscar el otro registro"
          [ngModel]="otroId()"
          (ngModelChange)="elegir($event)"
          styleClass="w-full"
        />

        @if (previa(); as p) {
          <h3 class="up-h3">¿Cuál queda?</h3>
          <div class="up-dos">
            @for (r of [p.principal, p.otro]; track r.id; let primero = $first) {
              <button type="button" class="up-reg" [class.up-reg-elegido]="primero" [disabled]="trabajando()" (click)="!primero && invertir()">
                <span class="up-reg-cab">
                  <i class="pi" [class.pi-check-circle]="primero" [class.pi-circle]="!primero"></i>
                  {{ primero ? 'Queda' : 'Se une al que queda' }}
                </span>
                <b>{{ r.nombre }}</b>
                <span>ID {{ r.pin }} · {{ bonito(r.sucursal) }}</span>
                <span class="up-gris">{{ r.marcas }} marcas · {{ r.cuenta ? 'cuenta ' + r.cuenta : 'sin cuenta' }} · {{ r.erp ? 'ERP ' + r.erp : 'sin ERP' }}</span>
              </button>
            }
          </div>

          <h3 class="up-h3">¿Desde cuándo es de esta persona?</h3>
          @if (p.sugerencia) {
            <p class="up-aviso up-aviso-arriba">{{ p.sugerencia.texto }}</p>
          }
          <div class="up-corte">
            <label class="up-op">
              <input type="radio" name="corte" [checked]="corteDesde() === null" [disabled]="trabajando()" (change)="ponerCorte(null)" />
              Todo lo del otro registro
            </label>
            <label class="up-op">
              <input type="radio" name="corte" [checked]="corteDesde() !== null" [disabled]="trabajando()" (change)="ponerCorte(p.sugerencia?.desde ?? hoy)" />
              Solo desde el
              <input type="date" class="up-fecha" [value]="corteDesde() ?? ''" [disabled]="trabajando()" (change)="ponerCorte($any($event.target).value || null)" />
            </label>
          </div>
          @if (p.antes; as an) {
            <div class="up-antes">
              <span>
                Lo de antes ({{ an.marcas }} marcas{{ an.otros ? ' y ' + an.otros + ' más' : '' }}) no pasa al que queda. Es de:
              </span>
              <p-select
                appendTo="body"
                [options]="opcionesAntes()"
                optionLabel="etiqueta"
                optionValue="id"
                [filter]="true"
                filterBy="etiqueta"
                [showClear]="true"
                placeholder="Nadie: se queda en el registro unido"
                [ngModel]="antesA()"
                (ngModelChange)="ponerAntesA($event)"
                styleClass="w-full"
              />
            </div>
          }

          @if (p.freno) {
            <p class="up-freno">{{ p.freno }}</p>
          } @else {
            <h3 class="up-h3">Pasan al que queda{{ corteDesde() ? ' (desde el ' + fechaCorta(corteDesde()!) + ')' : '' }}</h3>
            @if (p.pasan.length) {
              <ul class="up-lista">
                @for (x of p.pasan; track x.que) {
                  <li>
                    <b>{{ x.n }}</b> · {{ x.que }}
                  </li>
                }
              </ul>
            } @else {
              <p class="up-texto up-gris">Nada: el otro registro está vacío.</p>
            }
            <p class="up-texto up-gris">
              Vale la ficha del que queda; del otro solo se toma lo que le falte. El ID {{ p.otro.pin }} de {{ bonito(p.otro.sucursal) }} sigue sirviendo: si marca con él, la marca
              llega al que queda. Se puede deshacer con «Separar».
            </p>
          }
          @for (a of p.avisos; track a) {
            <p class="up-aviso">{{ a }}</p>
          }
        } @else if (cargandoPrevia()) {
          <p class="up-texto up-gris">Revisando…</p>
        }

        <ng-template #footer>
          <button type="button" class="pf-btn" [disabled]="trabajando()" (click)="ventana.set(false)">Cancelar</button>
          <button type="button" class="pf-btn pf-btn-primario" [disabled]="!previa() || !!previa()!.freno || trabajando()" (click)="unir()">
            <i class="pi" [class.pi-clone]="!trabajando()" [class.pi-spinner]="trabajando()" [class.pi-spin]="trabajando()"></i> Unir
          </button>
        </ng-template>
      </p-dialog>
    </section>
  `,
  styles: `
    .up-texto {
      margin: 0 0 8px;
      font-size: var(--gx-texto-sm);
      color: var(--gx-texto);
    }
    .up-gris {
      color: var(--gx-gris);
    }
    .up-fila {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 0;
      border-top: 1px solid var(--gx-linea);
    }
    .up-fila:first-of-type {
      border-top: 0;
    }
    .up-fila-datos {
      display: grid;
      gap: 2px;
      font-size: var(--gx-texto-sm);
    }
    .up-confirma {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      font-size: var(--gx-texto-sm);
    }
    .up-h3 {
      margin: 18px 0 8px;
      font-size: var(--gx-texto-base);
      font-weight: 800;
      color: var(--gx-texto);
    }
    .up-dos {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    @media (max-width: 640px) {
      .up-dos {
        grid-template-columns: 1fr;
      }
    }
    .up-reg {
      display: grid;
      gap: 3px;
      padding: 12px 14px;
      border: 1px solid var(--gx-borde-control);
      border-radius: var(--gx-radio-sm);
      background: var(--gx-superficie);
      font: inherit;
      font-size: var(--gx-texto-sm);
      text-align: left;
      color: var(--gx-texto);
      cursor: pointer;
    }
    .up-reg-elegido {
      border-color: var(--gx-azul);
      background: var(--gx-azul-fondo);
      cursor: default;
    }
    .up-reg-cab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      color: var(--gx-azul);
    }
    .up-corte {
      display: grid;
      gap: 6px;
      font-size: var(--gx-texto-sm);
    }
    .up-op {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      cursor: pointer;
    }
    .up-fecha {
      height: 32px;
      padding: 0 8px;
      border: 1px solid var(--gx-borde-control);
      border-radius: var(--gx-radio-xs);
      font: inherit;
    }
    .up-antes {
      display: grid;
      gap: 6px;
      margin-top: 10px;
      font-size: var(--gx-texto-sm);
    }
    .up-aviso-arriba {
      margin: 0 0 10px;
    }
    .up-lista {
      margin: 0 0 10px;
      padding-left: 18px;
      font-size: var(--gx-texto-sm);
    }
    .up-freno,
    .up-aviso {
      margin: 12px 0 0;
      padding: 10px 12px;
      border-radius: var(--gx-radio-sm);
      font-size: var(--gx-texto-sm);
    }
    .up-freno {
      border: 1px solid var(--gx-rojo);
      color: var(--gx-rojo);
    }
    .up-aviso {
      border: 1px solid var(--gx-naranja-borde);
      background: var(--gx-naranja-fondo);
      color: var(--gx-naranja-texto);
    }
  `,
})
export class UnionPersona implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);

  readonly empleadoId = input.required<number>();
  /** Avisa cuando unió o separó: la cabecera de la página se vuelve a leer. */
  readonly cambiado = output<void>();

  readonly estado = signal<EstadoUnion | null>(null);
  readonly cargando = signal(true);
  readonly ventana = signal(false);
  readonly otroId = signal<number | null>(null);
  readonly previa = signal<Previa | null>(null);
  readonly cargandoPrevia = signal(false);
  readonly trabajando = signal(false);
  readonly separando = signal<number | null>(null);
  /** La fecha de corte y a quién va lo de antes (ADR-139). */
  readonly corteDesde = signal<string | null>(null);
  readonly antesA = signal<number | null>(null);
  private corteTocado = false;
  readonly hoy = new Date().toISOString().slice(0, 10);

  readonly opciones = computed(() =>
    (this.estado()?.candidatos ?? []).map((c) => ({
      id: c.id,
      etiqueta: `${c.nombre} · ID ${c.pin} · ${bonito(c.sucursal)}${c.mismoNombre ? ' · mismo nombre' : c.mismoErp ? ' · mismo del ERP' : ''}${c.activo ? '' : ' · inactivo'}`,
    })),
  );

  /** Para lo de antes del corte: cualquiera menos los dos que se unen. */
  readonly opcionesAntes = computed(() => {
    const p = this.previa();
    return this.opciones().filter((o) => o.id !== p?.principal.id && o.id !== p?.otro.id);
  });

  readonly bonito = bonito;
  readonly fecha = fechaLarga;
  fechaCorta(iso: string): string {
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  }

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.estado.set(await this.api.get<EstadoUnion>(`/empleados/${this.empleadoId()}/union`));
    } catch {
      this.estado.set(null);
    } finally {
      this.cargando.set(false);
    }
  }

  abrir(): void {
    const sugerido = this.estado()?.candidatos.find((c) => c.mismoNombre || c.mismoErp);
    this.previa.set(null);
    this.otroId.set(null);
    this.limpiarCorte();
    this.ventana.set(true);
    if (sugerido) void this.elegir(sugerido.id);
  }

  /** Al elegir el otro, queda el que tiene la cuenta; si ninguno o los dos, este. */
  async elegir(id: number | null): Promise<void> {
    this.otroId.set(id);
    this.previa.set(null);
    this.limpiarCorte();
    if (!id) return;
    const otro = this.estado()?.candidatos.find((c) => c.id === id);
    const yo = this.empleadoId();
    await this.revisar(otro?.cuenta ? id : yo, otro?.cuenta ? yo : id);
  }

  async invertir(): Promise<void> {
    const p = this.previa();
    if (!p) return;
    this.limpiarCorte();
    await this.revisar(p.otro.id, p.principal.id);
  }

  async ponerCorte(desde: string | null): Promise<void> {
    this.corteTocado = true;
    this.corteDesde.set(desde);
    if (!desde) this.antesA.set(null);
    const p = this.previa();
    if (p) await this.revisar(p.principal.id, p.otro.id);
  }

  async ponerAntesA(id: number | null): Promise<void> {
    this.antesA.set(id);
    const p = this.previa();
    if (p) await this.revisar(p.principal.id, p.otro.id);
  }

  private limpiarCorte(): void {
    this.corteDesde.set(null);
    this.antesA.set(null);
    this.corteTocado = false;
  }

  private async revisar(principalId: number, unidoId: number): Promise<void> {
    this.cargandoPrevia.set(true);
    try {
      const p = await this.api.post<Previa>('/empleados/union/previa', { principalId, unidoId, desde: this.corteDesde(), antesA: this.antesA() });
      // Si sus marcas tienen un hueco largo (el ID pasó de una persona a otra), se propone cortar ahí.
      if (p.sugerencia && !this.corteTocado && this.corteDesde() === null) {
        this.corteTocado = true;
        this.corteDesde.set(p.sugerencia.desde);
        await this.revisar(principalId, unidoId);
        return;
      }
      this.previa.set(p);
    } catch (e) {
      this.previa.set(null);
      this.toast.add({ severity: 'error', summary: 'No se pudo revisar', detail: mensaje(e) });
    } finally {
      this.cargandoPrevia.set(false);
    }
  }

  async unir(): Promise<void> {
    const p = this.previa();
    if (!p || p.freno || this.trabajando()) return;
    this.trabajando.set(true);
    try {
      await this.api.post('/empleados/union', { principalId: p.principal.id, unidoId: p.otro.id, desde: this.corteDesde(), antesA: this.antesA() });
      this.toast.add({ severity: 'success', summary: 'Registros unidos', detail: `Todo pasó a ${p.principal.nombre} (ID ${p.principal.pin}).` });
      this.ventana.set(false);
      if (p.principal.id !== this.empleadoId()) {
        // La página se reutiliza al cambiar el :id: se pasa por otra ruta para que todo se lea de nuevo.
        await this.router.navigateByUrl('/empleados', { skipLocationChange: true });
        await this.router.navigate(['/empleados', p.principal.id, 'equipo']);
        return;
      }
      await this.cargar();
      this.cambiado.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo unir', detail: mensaje(e) });
    } finally {
      this.trabajando.set(false);
    }
  }

  async separar(unionId: number): Promise<void> {
    if (this.trabajando()) return;
    this.trabajando.set(true);
    try {
      await this.api.post(`/empleados/union/${unionId}/separar`, {});
      this.toast.add({ severity: 'success', summary: 'Registros separados' });
      this.separando.set(null);
      await this.cargar();
      this.cambiado.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo separar', detail: mensaje(e) });
    } finally {
      this.trabajando.set(false);
    }
  }
}

function mensaje(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Algo salió mal';
}
