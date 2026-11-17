import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { ApartadoIntegracion } from './apartado-integracion';

type Asistencia = { status: 'Absent' } | { status: 'Present'; in_time: string; out_time: string | null; working_hours: number; late_entry: 0 | 1; early_exit: 0 | 1 };

interface PlanConteo {
  porMandar: number;
  porCambiar: number;
  porAnular: number;
}

/** POST /integraciones/erpnext/realinear (ADR-121): lo que cambiaria, o lo que se hizo. */
interface Realineacion {
  aplicado: string[];
  usuarioErp: string;
  saldos: {
    emparejadas: number;
    apuntabanAOtroDocumento: number;
    plan: PlanConteo & { personas: number };
    sobrantes: Array<{ nombre: string; persona: string; desde: string; dias: number }>;
  };
  licencias: {
    emparejadas: number;
    apuntabanAOtroDocumento: number;
    plan: PlanConteo;
    sobrantes: Array<{ nombre: string; persona: string; tipo: string; desde: string; hasta: string; medioDia: boolean }>;
  };
  dias: {
    emparejadas: number;
    apuntabanAOtroDocumento: number;
    plan: PlanConteo;
    distintosLista: Array<{ clave: string; persona: string; fecha: string; erp: Asistencia | null; app: Asistencia; tomaLaApp: boolean }>;
    conLicenciaEnElErp: Array<{ persona: string; fecha: string; licencia: string | null }>;
  };
  marcas: {
    yaEstanEnElErp: number;
    apuntabanAOtroDocumento: number;
    porMandar: number;
    primeraPorMandar: string | null;
    ultimaPorMandar: string | null;
    sobrantes: Array<{ nombre: string; persona: string; personaNombre: string | null; hora: string; equipo: string | null; deLaApp: boolean }>;
  };
  decidido: {
    marcas: { borradas: number; traidas: number; saltadas: Array<{ nombre: string; motivo: string }> };
    licencias: { anuladas: number; saltadas: Array<{ nombre: string; motivo: string }> };
    saldos: { anuladas: number; saltadas: Array<{ nombre: string; motivo: string }> };
  };
}

type Decision = 'dejar' | 'borrar' | 'traer';
type TipoSobrante = 'marca' | 'licencia' | 'saldo';

/** Una fila de "Lo que el ERP tiene y la app no", del tipo que sea. */
interface Sobrante {
  tipo: TipoSobrante;
  nombre: string;
  persona: string;
  cuando: string;
  detalle: string;
}

/** Las primeras filas que se dibujan; las demas toman la decision de «Para todas». */
const FILAS_VISIBLES = 200;

/**
 * Configuracion → Integraciones → Revision → Diferencias con el ERP (ADR-121).
 * Busca, sin cambiar nada, lo que la app tiene distinto del ERP y deja decidir:
 * lo que el ERP tiene y la app no (borrar del ERP, traer a la app o dejar), y los
 * dias que estan en los dos con distinto contenido (tomar lo del ERP o lo de la
 * app). Lo demas lo corrige la app sola al aplicar: manda lo que falta.
 */
@Component({
  selector: 'app-diferencias-erp',
  imports: [FormsModule, ButtonModule, SelectModule, ApartadoIntegracion],
  template: `
    <app-apartado-integracion
      titulo="Diferencias con el ERP"
      resumen="Compara lo que la app tiene con lo que hay en el ERP y deja decidir qué tomar y qué borrar. Buscar no cambia nada."
      [como]="como"
    >
      <ng-container ngProjectAs="[igAcciones]">
        @if (r() && !r()!.aplicado.length && hayQueAplicar()) {
          <p-button label="Aplicar" icon="pi pi-check" [loading]="aplicando()" [disabled]="buscando()" (onClick)="confirmarAplicar()" />
        }
        <p-button
          [label]="r() ? 'Buscar de nuevo' : 'Buscar diferencias'"
          icon="pi pi-search"
          severity="secondary"
          [outlined]="true"
          [loading]="buscando()"
          [disabled]="aplicando()"
          (onClick)="buscar()"
        />
      </ng-container>

      @if (r(); as x) {
        @if (x.aplicado.length) {
          <p class="ig-ok mb-4 text-sm font-bold">Aplicado. Lo que faltaba mandar sale en las próximas vueltas de cada envío.</p>
        }
        <div class="ig-cifras">
          <div class="ig-cifra" [class.es-aviso]="x.marcas.porMandar"><b>{{ num(x.marcas.porMandar) }}</b><span>marcas por mandar</span></div>
          <div class="ig-cifra" [class.es-aviso]="x.dias.plan.porMandar + x.dias.plan.porAnular">
            <b>{{ num(x.dias.plan.porMandar + x.dias.plan.porAnular) }}</b><span>días por mandar o anular</span>
          </div>
          <div class="ig-cifra" [class.es-aviso]="x.licencias.plan.porMandar + x.licencias.plan.porCambiar">
            <b>{{ num(x.licencias.plan.porMandar + x.licencias.plan.porCambiar) }}</b><span>licencias por mandar o reemplazar</span>
          </div>
          <div class="ig-cifra" [class.es-aviso]="x.saldos.plan.porMandar + x.saldos.plan.porCambiar + x.saldos.plan.porAnular">
            <b>{{ num(x.saldos.plan.porMandar + x.saldos.plan.porCambiar + x.saldos.plan.porAnular) }}</b><span>saldos por corregir</span>
          </div>
          <div class="ig-cifra" [class.es-aviso]="referenciasViejas()"><b>{{ num(referenciasViejas()) }}</b><span>anotaciones de la app por corregir</span></div>
        </div>
        @if (x.marcas.primeraPorMandar) {
          <p class="ig-nota">Las marcas por mandar van del {{ x.marcas.primeraPorMandar.slice(0, 10) }} al {{ x.marcas.ultimaPorMandar?.slice(0, 10) }}.</p>
        }
        @if (!hayDiferencias()) {
          <p class="ig-ok mt-4 text-sm font-bold">La app y el ERP coinciden.</p>
        }
      } @else if (!buscando()) {
        <p class="text-gx-muted text-sm">«Buscar diferencias» lee los dos lados y muestra qué cambiaría. Tarda unos segundos y no escribe nada.</p>
      }

      @if (r(); as x) {
        <div igAncho class="mt-6 flex flex-col gap-8">
          <!-- Lo que el ERP tiene y la app no -->
          @if (sobrantes().length) {
            <section>
              <div class="flex flex-wrap items-center gap-3">
                <h3 class="ig-sub mb-0! flex-1">Lo que el ERP tiene y la app no ({{ num(sobrantes().length) }})</h3>
                @if (!x.aplicado.length) {
                  <span class="text-gx-muted text-xs font-bold">Para todas:</span>
                  <p-select
                    appendTo="body"
                    [options]="opcionesTodas()"
                    optionLabel="label"
                    optionValue="value"
                    [ngModel]="null"
                    placeholder="Elegir…"
                    (ngModelChange)="decidirTodas($event)"
                    ariaLabel="Decisión para todas"
                  />
                }
              </div>
              <p class="ig-nota mt-1! mb-3">
                Son cosas que la app mandó y después dejó de tener, por ejemplo una marca de prueba que se borró de la app.
                «Traer a la app» la vuelve a crear acá como marca a mano.
              </p>
              <div class="overflow-x-auto">
                <table class="ig-tabla">
                  <thead>
                    <tr>
                      <th>Qué</th>
                      <th>Persona</th>
                      <th>Cuándo</th>
                      <th>Detalle</th>
                      <th>En el ERP</th>
                      <th class="w-52">Decisión</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of sobrantesVisibles(); track s.tipo + s.nombre) {
                      <tr>
                        <td class="whitespace-nowrap">{{ etiquetaTipo[s.tipo] }}</td>
                        <td>{{ s.persona }}</td>
                        <td class="whitespace-nowrap">{{ s.cuando }}</td>
                        <td class="text-gx-muted">{{ s.detalle }}</td>
                        <td class="text-gx-muted font-mono text-xs">{{ s.nombre }}</td>
                        <td>
                          @if (x.aplicado.length) {
                            {{ etiquetaDecision[decision(s)] }}
                          } @else {
                            <p-select
                              appendTo="body"
                              styleClass="w-full"
                              [options]="opciones(s.tipo)"
                              optionLabel="label"
                              optionValue="value"
                              [ngModel]="decision(s)"
                              (ngModelChange)="decidir(s, $event)"
                              [ariaLabel]="'Decisión para ' + s.nombre"
                            />
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (sobrantes().length > sobrantesVisibles().length) {
                <p class="ig-nota">Y {{ num(sobrantes().length - sobrantesVisibles().length) }} más: toman la decisión de «Para todas».</p>
              }
              @if (ajenas()) {
                <p class="ig-nota">Además hay {{ num(ajenas()) }} marcas en el ERP que no creó la app: no se tocan.</p>
              }
            </section>
          }

          <!-- Días distintos -->
          @if (x.dias.distintosLista.length) {
            <section>
              <div class="flex flex-wrap items-center gap-3">
                <h3 class="ig-sub mb-0! flex-1">Días que están en los dos con distinto contenido ({{ num(x.dias.distintosLista.length) }})</h3>
                @if (!x.aplicado.length) {
                  <p-button label="Todos: lo del ERP" size="small" severity="secondary" [text]="true" (onClick)="tomarTodos(false)" />
                  <p-button label="Todos: lo de la app" size="small" severity="secondary" [text]="true" (onClick)="tomarTodos(true)" />
                }
              </div>
              <p class="ig-nota mt-1! mb-3">
                Puede venir de que esta app tenga otro horario o una marca distinta de cuando se mandó. Mira la diferencia antes de
                tomar lo de la app: el día del ERP se anula y se manda de nuevo.
              </p>
              <div class="overflow-x-auto">
                <table class="ig-tabla">
                  <thead>
                    <tr>
                      <th>Persona</th>
                      <th>Día</th>
                      <th>En el ERP</th>
                      <th>En la app</th>
                      <th class="w-52">Tomar</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of x.dias.distintosLista; track d.clave) {
                      <tr>
                        <td>{{ d.persona }}</td>
                        <td class="whitespace-nowrap">{{ d.fecha }}</td>
                        <td>{{ dia(d.erp) }}</td>
                        <td>{{ dia(d.app) }}</td>
                        <td>
                          @if (x.aplicado.length) {
                            {{ diasApp().has(d.clave) ? 'Lo de la app' : 'Lo del ERP' }}
                          } @else {
                            <p-select
                              appendTo="body"
                              styleClass="w-full"
                              [options]="opcionesDia"
                              optionLabel="label"
                              optionValue="value"
                              [ngModel]="diasApp().has(d.clave)"
                              (ngModelChange)="tomarDia(d.clave, $event)"
                              [ariaLabel]="'Qué tomar el ' + d.fecha"
                            />
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }

          <!-- Días con licencia en el ERP -->
          @if (x.dias.conLicenciaEnElErp.length) {
            <section>
              <h3 class="ig-sub">Días con una licencia del ERP que la app no conoce ({{ num(x.dias.conLicenciaEnElErp.length) }})</h3>
              <p class="text-gx-muted text-sm">
                No se tocan: la app no manda falta ni presente encima de esa licencia. Si el permiso es real, regístralo en la app.
              </p>
              <p class="ig-nota">
                @for (d of x.dias.conLicenciaEnElErp.slice(0, 30); track d.persona + d.fecha; let ultimo = $last) {
                  {{ d.persona }} el {{ d.fecha }}{{ d.licencia ? ' (' + d.licencia + ')' : '' }}{{ ultimo ? '' : ' · ' }}
                }
                @if (x.dias.conLicenciaEnElErp.length > 30) {
                  … y {{ num(x.dias.conLicenciaEnElErp.length - 30) }} más
                }
              </p>
            </section>
          }

          <!-- Fichas que no van al ERP -->
          @if (fichasSinErp().fichas) {
            <section>
              <h3 class="ig-sub">Fichas con marcas que no van al ERP ({{ num(fichasSinErp().fichas) }})</h3>
              <p class="text-gx-muted text-sm">
                {{ num(fichasSinErp().marcas) }} marcas de fichas que no están emparejadas con nadie del ERP. Las de gente que está en
                el ERP se vinculan y sus marcas se mandan; las de prueba se marcan «No va».
              </p>
              <p-button class="mt-2 inline-block" label="Verlas en Personas" icon="pi pi-arrow-right" severity="secondary" [outlined]="true" (onClick)="verFichas.emit()" />
            </section>
          }

          <!-- Resultado de lo decidido -->
          @if (x.aplicado.length) {
            <section>
              <h3 class="ig-sub">Lo que se hizo con lo decidido</h3>
              <p class="text-sm">
                {{ num(x.decidido.marcas.borradas) }} marcas borradas del ERP · {{ num(x.decidido.marcas.traidas) }} traídas a la app ·
                {{ num(x.decidido.licencias.anuladas) }} licencias y {{ num(x.decidido.saldos.anuladas) }} asignaciones anuladas en el ERP
              </p>
              @for (s of saltadas(); track s.nombre) {
                <p class="ig-pausa mt-1!">{{ s.nombre }}: {{ s.motivo }}</p>
              }
            </section>
          }
        </div>
      }
    </app-apartado-integracion>
  `,
})
export class DiferenciasErp {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  /** Las fichas con marcas y sin persona del ERP, que ya leyó la pantalla de Personas. */
  readonly fichasSinErp = input<{ fichas: number; marcas: number }>({ fichas: 0, marcas: 0 });
  /** Ir a Personas con ese filtro. */
  readonly verFichas = output<void>();

  readonly r = signal<Realineacion | null>(null);
  readonly buscando = signal(false);
  readonly aplicando = signal(false);
  /** Decisión por fila de lo que sobra; lo que no está, se deja. */
  readonly decisiones = signal<ReadonlyMap<string, Decision>>(new Map());
  /** Los días distintos que toman lo de la app ('persona|fecha'). */
  readonly diasApp = signal<ReadonlySet<string>>(new Set());

  readonly como = [
    'Buscar lee la app y el ERP y no cambia nada. Empareja por persona y fecha, no por el nombre del documento.',
    'Al aplicar, la app corrige lo que tiene anotado y manda lo que falta: marcas, días, licencias y saldos.',
    'Lo que el ERP tiene y la app no se deja, salvo que elijas borrarlo o traerlo. Solo se toca lo que creó la cuenta de la app.',
    'Un día con contenido distinto queda como en el ERP, salvo que elijas lo de la app.',
    'Sirve después de restaurar o copiar el ERP, o cuando el control de cada noche encuentra diferencias.',
  ];
  readonly etiquetaTipo: Record<TipoSobrante, string> = { marca: 'Marca', licencia: 'Licencia', saldo: 'Asignación de vacación' };
  readonly etiquetaDecision: Record<Decision, string> = { dejar: 'Dejar en el ERP', borrar: 'Borrar del ERP', traer: 'Traer a la app' };
  readonly opcionesDia = [
    { label: 'Lo del ERP', value: false },
    { label: 'Lo de la app', value: true },
  ];

  readonly sobrantes = computed<Sobrante[]>(() => {
    const x = this.r();
    if (!x) return [];
    return [
      ...x.marcas.sobrantes
        .filter((m) => m.deLaApp)
        .map((m) => ({
          tipo: 'marca' as const,
          nombre: m.nombre,
          persona: `${m.personaNombre ?? ''} ${m.persona}`.trim(),
          cuando: m.hora.slice(0, 16),
          detalle: m.equipo ?? '',
        })),
      ...x.licencias.sobrantes.map((l) => ({
        tipo: 'licencia' as const,
        nombre: l.nombre,
        persona: l.persona,
        cuando: l.desde === l.hasta ? l.desde : `${l.desde} al ${l.hasta}`,
        detalle: `${l.tipo}${l.medioDia ? ', medio día' : ''}`,
      })),
      ...x.saldos.sobrantes.map((a) => ({
        tipo: 'saldo' as const,
        nombre: a.nombre,
        persona: a.persona,
        cuando: `desde ${a.desde}`,
        detalle: `${this.num(a.dias)} días`,
      })),
    ];
  });
  readonly sobrantesVisibles = computed(() => this.sobrantes().slice(0, FILAS_VISIBLES));
  readonly ajenas = computed(() => this.r()?.marcas.sobrantes.filter((m) => !m.deLaApp).length ?? 0);
  readonly referenciasViejas = computed(() => {
    const x = this.r();
    return x ? x.marcas.apuntabanAOtroDocumento + x.dias.apuntabanAOtroDocumento + x.licencias.apuntabanAOtroDocumento + x.saldos.apuntabanAOtroDocumento : 0;
  });
  readonly hayDiferencias = computed(() => {
    const x = this.r();
    if (!x) return false;
    return (
      this.referenciasViejas() > 0 ||
      x.marcas.porMandar > 0 ||
      x.dias.plan.porMandar + x.dias.plan.porAnular > 0 ||
      x.licencias.plan.porMandar + x.licencias.plan.porCambiar + x.licencias.plan.porAnular > 0 ||
      x.saldos.plan.porMandar + x.saldos.plan.porCambiar + x.saldos.plan.porAnular > 0 ||
      this.sobrantes().length > 0 ||
      x.dias.distintosLista.length > 0
    );
  });
  /** Hay algo que aplicar: lo que la app corrige sola, o alguna decisión distinta de dejar. */
  readonly hayQueAplicar = computed(() => {
    const x = this.r();
    if (!x) return false;
    const decidido = [...this.decisiones().values()].some((d) => d !== 'dejar') || this.diasApp().size > 0;
    return decidido || this.referenciasViejas() > 0 || x.marcas.porMandar > 0 || x.dias.plan.porMandar + x.dias.plan.porAnular > 0
      || x.licencias.plan.porMandar + x.licencias.plan.porCambiar + x.licencias.plan.porAnular > 0
      || x.saldos.plan.porMandar + x.saldos.plan.porCambiar + x.saldos.plan.porAnular > 0;
  });
  readonly saltadas = computed(() => {
    const d = this.r()?.decidido;
    return d ? [...d.marcas.saltadas, ...d.licencias.saltadas, ...d.saldos.saltadas] : [];
  });

  readonly opcionesTodas = computed(() => {
    const tipos = new Set(this.sobrantes().map((s) => s.tipo));
    return [
      { label: 'Dejar en el ERP', value: 'dejar' },
      { label: 'Borrar o anular en el ERP', value: 'borrar' },
      ...(tipos.has('marca') ? [{ label: 'Traer las marcas a la app', value: 'traer' }] : []),
    ];
  });

  opciones(tipo: TipoSobrante) {
    return tipo === 'marca'
      ? [
          { label: 'Dejar en el ERP', value: 'dejar' },
          { label: 'Borrar del ERP', value: 'borrar' },
          { label: 'Traer a la app', value: 'traer' },
        ]
      : [
          { label: 'Dejar en el ERP', value: 'dejar' },
          { label: 'Anular en el ERP', value: 'borrar' },
        ];
  }

  private clave(s: Sobrante): string {
    return `${s.tipo}:${s.nombre}`;
  }

  decision(s: Sobrante): Decision {
    return this.decisiones().get(this.clave(s)) ?? 'dejar';
  }

  decidir(s: Sobrante, d: Decision): void {
    const m = new Map(this.decisiones());
    m.set(this.clave(s), d);
    this.decisiones.set(m);
  }

  decidirTodas(d: Decision | null): void {
    if (!d) return;
    const m = new Map<string, Decision>();
    // «Traer» solo vale para las marcas: las licencias y asignaciones quedan como estaban.
    for (const s of this.sobrantes()) m.set(this.clave(s), d === 'traer' && s.tipo !== 'marca' ? this.decision(s) : d);
    this.decisiones.set(m);
  }

  tomarDia(clave: string, app: boolean): void {
    const s = new Set(this.diasApp());
    if (app) s.add(clave);
    else s.delete(clave);
    this.diasApp.set(s);
  }

  tomarTodos(app: boolean): void {
    this.diasApp.set(app ? new Set(this.r()?.dias.distintosLista.map((d) => d.clave) ?? []) : new Set());
  }

  async buscar(): Promise<void> {
    this.buscando.set(true);
    try {
      this.r.set(await this.api.post<Realineacion>('/integraciones/erpnext/realinear', { aplicar: false }));
      this.decisiones.set(new Map());
      this.diasApp.set(new Set());
    } catch (e) {
      this.error(e, 'No se pudo comparar con el ERP');
    } finally {
      this.buscando.set(false);
    }
  }

  confirmarAplicar(): void {
    const x = this.r();
    if (!x) return;
    const elegidas = (tipo: TipoSobrante, d: Decision) => this.sobrantes().filter((s) => s.tipo === tipo && this.decision(s) === d).map((s) => s.nombre);
    const borrar = elegidas('marca', 'borrar');
    const traer = elegidas('marca', 'traer');
    const licencias = elegidas('licencia', 'borrar');
    const saldos = elegidas('saldo', 'borrar');
    const partes = [
      x.marcas.porMandar ? `se mandan ${this.num(x.marcas.porMandar)} ${x.marcas.porMandar === 1 ? 'marca' : 'marcas'}` : '',
      x.dias.plan.porMandar ? `se mandan ${this.num(x.dias.plan.porMandar)} días` : '',
      x.dias.plan.porAnular ? `se anulan ${this.num(x.dias.plan.porAnular)} días que la app ya no tiene` : '',
      this.diasApp().size ? `${this.num(this.diasApp().size)} días toman lo de la app` : '',
      x.licencias.plan.porMandar + x.licencias.plan.porCambiar ? `van ${this.num(x.licencias.plan.porMandar + x.licencias.plan.porCambiar)} licencias` : '',
      x.saldos.plan.porMandar + x.saldos.plan.porCambiar + x.saldos.plan.porAnular
        ? `se corrigen ${this.num(x.saldos.plan.porMandar + x.saldos.plan.porCambiar + x.saldos.plan.porAnular)} saldos`
        : '',
      borrar.length ? (borrar.length === 1 ? 'se borra 1 marca del ERP' : `se borran ${this.num(borrar.length)} marcas del ERP`) : '',
      traer.length ? (traer.length === 1 ? 'se trae 1 marca a la app' : `se traen ${this.num(traer.length)} marcas a la app`) : '',
      licencias.length ? (licencias.length === 1 ? 'se anula 1 licencia en el ERP' : `se anulan ${this.num(licencias.length)} licencias en el ERP`) : '',
      saldos.length ? (saldos.length === 1 ? 'se anula 1 asignación en el ERP' : `se anulan ${this.num(saldos.length)} asignaciones en el ERP`) : '',
    ].filter(Boolean);
    this.confirmar.confirm({
      header: 'Aplicar las diferencias con el ERP',
      message: `${partes.length ? partes.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Solo se corrige lo que la app tiene anotado'}. Lo que se borra o se anula en el ERP no vuelve.`,
      acceptLabel: 'Aplicar',
      rejectLabel: 'Volver',
      rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => void this.aplicar({ borrar, traer, licencias, saldos }),
    });
  }

  private async aplicar(d: { borrar: string[]; traer: string[]; licencias: string[]; saldos: string[] }): Promise<void> {
    this.aplicando.set(true);
    try {
      const r = await this.api.post<Realineacion>('/integraciones/erpnext/realinear', {
        aplicar: true,
        reemplazarDias: [...this.diasApp()],
        decisiones: { marcas: { borrar: d.borrar, traer: d.traer }, licencias: { anular: d.licencias }, saldos: { anular: d.saldos } },
      });
      this.r.set(r);
      this.toast.add({ severity: 'success', summary: 'Diferencias aplicadas', detail: 'Lo que faltaba mandar sale en las próximas vueltas' });
    } catch (e) {
      this.error(e, 'No se pudo aplicar');
    } finally {
      this.aplicando.set(false);
    }
  }

  dia(a: Asistencia | null): string {
    if (!a) return '—';
    if (a.status === 'Absent') return 'Ausente';
    return `${a.in_time.slice(11, 16)} a ${a.out_time ? a.out_time.slice(11, 16) : '—'} · ${String(a.working_hours).replace('.', ',')} h${a.late_entry ? ' · atraso' : ''}${a.early_exit ? ' · sale antes' : ''}`;
  }

  num(n: number): string {
    return n.toLocaleString('es-BO');
  }

  private error(e: unknown, titulo: string): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}
