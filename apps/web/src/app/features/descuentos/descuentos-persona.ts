import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { mesLargo } from '../permisos/permiso-vista';
import { horasTexto } from '../permisos/hora-extra-vista';
import {
  TIPO_DIA,
  boletaNoCoincide,
  bs,
  claseEnvioPunto,
  diasTexto,
  enviosDe,
  etiquetaEnvio,
  fechaCorta,
  mandable,
  mesActual,
  rangosSinGoce,
  type Mes,
  type Persona,
} from './descuentos-modelo';

/**
 * La pestaña "Descuentos" de la página de una persona (2026-10-20, ADR-079): su mes en detalle
 * (lo que se descuenta, atrasos, inasistencias, horas extra), cada día con sanción, los anticipos
 * y préstamos, los días sin goce y qué llegó a su boleta del ERP; mes por mes, y desde aquí RR.HH.
 * ajusta la sanción con motivo. Lo de todos a la vez sigue en Descuentos.
 */
@Component({
  selector: 'app-descuentos-persona',
  imports: [FormsModule, RouterLink, ButtonModule, DialogModule, InputNumberModule, InputTextModule],
  template: `
    <div class="ep-cuerpo">
      <section class="pf-card pf-seccion">
        <header class="pf-seccion-cab">
          <div class="pf-cab-btns">
            <button type="button" class="pf-btn" aria-label="Mes anterior" (click)="moverMes(-1)"><i class="pi pi-chevron-left"></i></button>
            <h2 class="pf-h2">{{ titulo() }}</h2>
            <button type="button" class="pf-btn" aria-label="Mes siguiente" [disabled]="esMesActual()" (click)="moverMes(1)"><i class="pi pi-chevron-right"></i></button>
          </div>
          <div class="pf-cab-btns">
            <a class="pf-btn" [routerLink]="['/descuentos']" [queryParams]="{ mes: mes() }"><i class="pi pi-users"></i> El mes de todos</a>
            @if (persona(); as p) {
              <button type="button" class="pf-btn pf-btn-primario" (click)="abrirAjuste(p)"><i class="pi pi-pencil"></i> Ajustar la sanción</button>
            }
          </div>
        </header>

        @if (datos(); as d) {
          <p class="pf-nota" style="margin: 0 0 14px">
            Del {{ fechaCorta(d.desde) }} al {{ fechaCorta(d.hasta) }}{{ d.completo ? '' : ': el mes está en curso, se cuenta hasta ayer' }}.
            Atrasos e inasistencias según el artículo 45 (ADR-061); lo aprobado va a la planilla del ERP con "Mandar a la planilla" desde Descuentos.
          </p>
          @if (persona(); as p) {
            @let s = p.sancion;
            <div class="pf-tiles">
              <div class="pf-tile pf-tile-fuerte">
                <span>Se descuenta</span>
                <b>{{ dias(seDescuenta(p)) }} {{ seDescuenta(p) === 1 ? 'día' : 'días' }}</b>
                <small>{{ p.atrasos.ajuste !== null || p.inasistencias.ajuste !== null ? 'ajustado por RR.HH.' : 'de sueldo, calculado' }}@if (conMontos && p.montos; as m) { · {{ bs(m.atrasos + m.inasistencias) }}}</small>
              </div>
              <div class="pf-tile">
                <span>Atrasos</span>
                <b>{{ s.minutosAtraso ? s.minutosAtraso + ' min' : '—' }}</b>
                <small>{{ s.minutosAtraso ? s.diasConAtraso + (s.diasConAtraso === 1 ? ' día' : ' días') + ' · ' + dias(p.atrasos.calculados) + ' de sanción' : 'sin atrasos' }}</small>
              </div>
              <div class="pf-tile">
                <span>Inasistencias</span>
                <b>{{ inasistenciasTexto(p) }}</b>
                <small>{{ s.inasistenciasDia || s.inasistenciasMedioDia ? dias(p.inasistencias.calculados) + ' de sanción' : 'sin faltas' }}</small>
              </div>
              <div class="pf-tile">
                <span>Horas extra</span>
                <b>{{ p.horasExtra.aprobadas ? horasTexto(p.horasExtra.aprobadas) : '—' }}</b>
                <small>{{ p.horasExtra.aprobadas ? p.horasExtra.dias + (p.horasExtra.dias === 1 ? ' día' : ' días') + (p.horasExtra.ponderadas !== p.horasExtra.aprobadas ? ' · ' + horasTexto(p.horasExtra.ponderadas) + ' al doble' : '') : 'ninguna aprobada' }}</small>
              </div>
            </div>

            @if (p.sinMarcas) {
              <p class="pf-aviso-suave">Sin marcas en todo el mes: no se sanciona solo. Revisa si marcó en otro equipo o si hay que cargar sus marcas.</p>
            }
            @if (s.paraRevisar) {
              <p class="pf-aviso-suave">{{ s.paraRevisar }} {{ s.paraRevisar === 1 ? 'día' : 'días' }} para revisar: marcas incompletas o nadie de la sucursal marcó ese día. No se descuentan hasta que RR.HH. decida.</p>
            }
            @if (boletaNoCoincide(p)) {
              <p class="pf-aviso-suave">La boleta del ERP resta {{ dias(p.boleta!.diasSinGoce!) }} días sin goce y aquí van {{ dias(p.diasSinGoce) }}: revisa los permisos.</p>
            }
            @if (p.motivoAjuste) {
              <p class="pf-nota" style="margin: 0"><b>Ajuste de RR.HH.:</b> {{ p.motivoAjuste }} ({{ dias(p.atrasos.final) }} por atrasos y {{ dias(p.inasistencias.final) }} por inasistencias).</p>
            }
          } @else {
            <p class="pf-nota" style="margin: 0">Nada que descontar ni sumar este mes: sin atrasos, inasistencias, adelantos ni horas extra.</p>
          }
        } @else if (cargando()) {
          <p class="pf-nota" style="margin: 0">Calculando el mes…</p>
        } @else {
          <p class="pf-nota" style="margin: 0">No se pudo cargar el mes.</p>
        }
      </section>

      @if (persona(); as p) {
        @let s = p.sancion;
        <!-- Día por día: cada registro de atraso o falta -->
        <section class="pf-card pf-seccion">
          <header class="pf-seccion-cab"><h2 class="pf-h2">Día por día</h2></header>
          @if (s.dias.length) {
            <div class="pf-scroll">
              <table class="pf-tabla">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Qué pasó</th>
                    <th class="pf-der">Minutos tarde</th>
                  </tr>
                </thead>
                <tbody>
                  @for (x of s.dias; track x.fecha) {
                    <tr>
                      <td class="pf-fecha pf-fuerte">{{ fechaCorta(x.fecha) }}</td>
                      <td [class.pf-malo]="x.tipo === 'revisar' || x.tipo === 'sin_datos'">{{ tipoDia[x.tipo] }}</td>
                      <td class="pf-der">{{ x.minutos ? x.minutos + ' min' : '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="pf-nota" style="margin: 0">Ningún día con sanción este mes.</p>
          }
        </section>

        <!-- Anticipos y préstamos -->
        @if (p.adelantos.length) {
          <section class="pf-card pf-seccion">
            <header class="pf-seccion-cab"><h2 class="pf-h2">Anticipos y préstamos</h2><b>{{ bs(totalAdelantos(p)) }}</b></header>
            <ul class="pf-lista">
              @for (a of p.adelantos; track a.id) {
                <li>
                  <span><b>{{ bs(a.pendiente) }}</b> · {{ a.cuotas > 1 ? 'préstamo, cuota ' + a.numero + ' de ' + a.cuotas : 'anticipo' }} <span class="pf-gris">· {{ a.documentoErp }}</span></span>
                  <a class="pf-lnk" [routerLink]="['/permisos', 'adelantos', a.id]">Ver</a>
                </li>
              }
            </ul>
          </section>
        }

        <!-- Horas extra -->
        @if (p.horasExtra.aprobadas || p.horasExtra.pendientes) {
          <section class="pf-card pf-seccion">
            <header class="pf-seccion-cab">
              <h2 class="pf-h2">Horas extra</h2>
              @if (p.horasExtra.pendientes && apruebaHoras) {
                <a class="pf-lnk" [routerLink]="['/descuentos']" [queryParams]="{ mes: mes() }">Revisar {{ p.horasExtra.pendientes }} por aprobar <i class="pi pi-arrow-right"></i></a>
              }
            </header>
            <p class="pf-nota" style="margin: 0">
              @if (p.horasExtra.aprobadas) {
                {{ horasTexto(p.horasExtra.aprobadas) }} aprobadas en {{ p.horasExtra.dias }} {{ p.horasExtra.dias === 1 ? 'día' : 'días' }}@if (p.horasExtra.ponderadas !== p.horasExtra.aprobadas) {, {{ horasTexto(p.horasExtra.ponderadas) }} ponderadas}: van a "Horas extras" de la boleta, al doble.
              }
              @if (p.horasExtra.pendientes) {
                <span class="pf-malo">{{ p.horasExtra.pendientes }} {{ p.horasExtra.pendientes === 1 ? 'pedido espera' : 'pedidos esperan' }} a RR.HH.: lo no aprobado no viaja.</span>
              }
            </p>
          </section>
        }

        <!-- Días sin goce -->
        @if (p.sinGoce.length) {
          <section class="pf-card pf-seccion">
            <header class="pf-seccion-cab"><h2 class="pf-h2">Días sin goce</h2><b>{{ dias(p.diasSinGoce) }} {{ p.diasSinGoce === 1 ? 'día' : 'días' }}</b></header>
            <p class="pf-nota" style="margin: 0">{{ rangosSinGoce(p) }}. La planilla del ERP los resta sola: van {{ dias(p.diasPagados) }} días pagados.</p>
          </section>
        }

        <!-- En la planilla del ERP -->
        <section class="pf-card pf-seccion">
          <header class="pf-seccion-cab"><h2 class="pf-h2">En la planilla del ERP</h2></header>
          @if (envios(); as lista) {
            @if (lista.length) {
              <div class="dc-envios" style="margin-bottom: 10px">
                @for (e of lista; track $index) {
                  <div class="dc-envio {{ claseEnvioPunto(e.envio) }}" [title]="e.envio.error ?? ''"><i aria-hidden="true"></i><b>{{ e.concepto }}</b><span>· {{ etiquetaEnvio(e.envio) }}</span>@if (e.detalle) {<small>· {{ e.detalle }}</small>}</div>
                }
              </div>
            }
          }
          <p class="pf-nota" style="margin: 0">
            @if (!datos()?.conErp) {
              Sin la integración con el ERP prendida: los descuentos se ven aquí y se cargan a mano en la planilla.
            } @else if (!mandable(p)) {
              Nada que mandar este mes.
            } @else if (!p.erpEmpleado) {
              Sin emparejar con el ERP: no se le puede mandar nada. Se empareja desde Configuración → Integraciones.
            } @else if (p.boleta; as b) {
              {{ b.confirmada ? 'Boleta confirmada en el ERP: ya no cambia.' : 'Boleta en borrador: recibe lo que se mande.' }} <span class="pf-gris">({{ b.nombre }})</span>
            } @else {
              Sin boleta todavía: contabilidad arma la planilla en el ERP.
            }
          </p>
        </section>
      }
    </div>

    <!-- Ajustar: una ausencia en el puesto, una justificación -->
    <p-dialog
      header="Ajustar la sanción"
      styleClass="vc-dialogo"
      [visible]="ajustando() !== null"
      (visibleChange)="!$event && ajustando.set(null)"
      [modal]="true"
      [style]="{ width: '30rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      @if (ajustando(); as p) {
        <p class="m-0 mb-3 text-sm">
          Calculado: {{ dias(p.atrasos.calculados) }} por atrasos y {{ dias(p.inasistencias.calculados) }} por inasistencias.
        </p>
        <div class="grid grid-cols-2 gap-3">
          <label class="vc-campo">
            <span>Días por atrasos</span>
            <p-inputnumber [ngModel]="diasAtrasos()" (ngModelChange)="diasAtrasos.set($event)" [min]="0" [max]="31" [step]="0.5" [minFractionDigits]="0" [maxFractionDigits]="1" locale="es-BO" [showButtons]="true" class="w-full" styleClass="w-full" inputStyleClass="w-full" />
          </label>
          <label class="vc-campo">
            <span>Días por inasistencias</span>
            <p-inputnumber [ngModel]="diasInasistencias()" (ngModelChange)="diasInasistencias.set($event)" [min]="0" [max]="31" [step]="0.5" [minFractionDigits]="0" [maxFractionDigits]="1" locale="es-BO" [showButtons]="true" class="w-full" styleClass="w-full" inputStyleClass="w-full" />
          </label>
        </div>
        <label class="vc-campo mt-3">
          <span>Motivo (obligatorio, queda en la auditoría)</span>
          <input pInputText [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" placeholder="Ej: ausencia en el puesto el 14/10, memorándum 032" />
        </label>
      }
      <ng-template #footer>
        <p-button label="Volver a lo calculado" severity="secondary" [text]="true" (onClick)="guardarAjuste(true)" />
        <p-button label="Guardar" icon="pi pi-check" [loading]="trabajando()" (onClick)="guardarAjuste()" />
      </ng-template>
    </p-dialog>
  `,
})
export class DescuentosPersona implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);

  /** El :id de la ruta padre (/empleados/:id/descuentos). */
  readonly empleadoId = Number(this.ruta.snapshot.paramMap.get('id'));
  /** El admin ve también los montos (salen del sueldo). */
  readonly conMontos = this.auth.tiene('sueldos.ver');
  readonly apruebaHoras = this.auth.tiene('permisos.gestionar');

  readonly mes = signal(/^\d{4}-\d{2}$/.test(this.ruta.snapshot.queryParamMap.get('mes') ?? '') ? this.ruta.snapshot.queryParamMap.get('mes')! : mesActual());
  readonly datos = signal<Mes | null>(null);
  readonly cargando = signal(true);
  readonly persona = computed(() => this.datos()?.personas.find((p) => p.empleadoId === this.empleadoId) ?? null);
  readonly envios = computed(() => {
    const p = this.persona();
    return p ? enviosDe(p, this.mes()) : [];
  });
  readonly titulo = computed(() => {
    const [a, m] = this.mes().split('-').map(Number);
    return mesLargo(a!, m! - 1);
  });
  readonly esMesActual = computed(() => this.mes() >= mesActual());

  // ---- ajuste ----
  readonly ajustando = signal<Persona | null>(null);
  readonly diasAtrasos = signal(0);
  readonly diasInasistencias = signal(0);
  readonly motivo = signal('');
  readonly trabajando = signal(false);

  readonly tipoDia = TIPO_DIA;
  readonly dias = diasTexto;
  readonly bs = bs;
  readonly fechaCorta = fechaCorta;
  readonly horasTexto = horasTexto;
  readonly mandable = mandable;
  readonly boletaNoCoincide = boletaNoCoincide;
  readonly rangosSinGoce = rangosSinGoce;
  readonly etiquetaEnvio = etiquetaEnvio;
  readonly claseEnvioPunto = claseEnvioPunto;

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.datos.set(await this.api.get<Mes>(`/descuentos/${this.mes()}`));
    } catch {
      this.datos.set(null);
    } finally {
      this.cargando.set(false);
    }
  }

  moverMes(delta: number): void {
    const [y, m] = this.mes().split('-').map(Number);
    const d = new Date(y!, m! - 1 + delta, 1);
    this.mes.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    void this.cargar();
  }

  seDescuenta(p: Persona): number {
    return p.atrasos.final + p.inasistencias.final;
  }

  totalAdelantos(p: Persona): number {
    return Math.round(p.adelantos.reduce((s, a) => s + a.pendiente, 0) * 100) / 100;
  }

  /** "2 días + 1 medio", "1 medio" o "—". */
  inasistenciasTexto(p: Persona): string {
    const s = p.sancion;
    if (!s.inasistenciasDia && !s.inasistenciasMedioDia) return '—';
    const partes = [];
    if (s.inasistenciasDia) partes.push(`${s.inasistenciasDia} ${s.inasistenciasDia === 1 ? 'día' : 'días'}`);
    if (s.inasistenciasMedioDia) partes.push(`${s.inasistenciasMedioDia} medio${s.inasistenciasMedioDia === 1 ? '' : 's'}`);
    return partes.join(' + ');
  }

  abrirAjuste(p: Persona): void {
    this.diasAtrasos.set(p.atrasos.final);
    this.diasInasistencias.set(p.inasistencias.final);
    this.motivo.set(p.motivoAjuste ?? '');
    this.ajustando.set(p);
  }

  async guardarAjuste(volverAlCalculo = false): Promise<void> {
    const p = this.ajustando();
    if (!p) return;
    if (this.motivo().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Escribe por qué cambia' });
      return;
    }
    this.trabajando.set(true);
    try {
      await this.api.put(`/descuentos/${this.mes()}/${p.empleadoId}`, {
        diasAtrasos: volverAlCalculo ? null : this.diasAtrasos(),
        diasInasistencias: volverAlCalculo ? null : this.diasInasistencias(),
        motivo: this.motivo().trim(),
      });
      this.ajustando.set(null);
      this.toast.add({ severity: 'success', summary: volverAlCalculo ? 'Vuelve a lo calculado' : 'Ajuste guardado' });
      await this.cargar();
    } catch (e) {
      const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: detalle });
    } finally {
      this.trabajando.set(false);
    }
  }
}
