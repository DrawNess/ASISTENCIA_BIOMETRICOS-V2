import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AjusteVacacion } from './ajuste-vacacion';
import {
  anios,
  dias,
  fechaCorta,
  filasKardex,
  textoAlerta,
  type AjusteDto,
  type DetalleVacacionDto,
} from './vacaciones-modelo';

/**
 * La pestaña "Vacaciones" de la página de una persona (2026-10-20, ADR-079), como su kardex: el
 * saldo con duodécimas, lo que puede pedir, lo gozado y la gestión en curso, las alertas, la tabla
 * gestión por gestión y el detalle de cada vacación con su documento. Desde aquí RR.HH. registra
 * una vacación con fechas (el flujo completo de "Registrar vacación" de Solicitudes, con la persona
 * ya elegida y volviendo aquí) o días sin fecha, deshace un registro equivocado e imprime el kardex
 * para firmar. La fecha de ingreso se corrige en la pestaña Ficha (Datos laborales).
 */
@Component({
  selector: 'app-vacaciones-persona',
  imports: [RouterLink, ConfirmDialogModule, AjusteVacacion],
  providers: [ConfirmationService],
  template: `
    <section class="pf-card pf-seccion">
      <header class="pf-seccion-cab">
        <h2 class="pf-h2">Vacaciones</h2>
        <div class="pf-cab-btns">
          <a class="pf-btn" [routerLink]="['/empleados', empleadoId, 'actas', 'vacaciones']"><i class="pi pi-file"></i> Acta de kardex (PDF / Word)</a>
          @if (datos()?.resumen?.fechaIngreso) {
            <button type="button" class="pf-btn" (click)="ajuste()?.abrir(null)"><i class="pi pi-pencil"></i> Registrar sin fechas</button>
            @if (registraPermisos) {
              <!-- El registro con fechas es el flujo completo de Solicitudes (persona, calendario, documento, resumen), con la persona ya elegida; vuelve aquí -->
              <a class="pf-btn pf-btn-primario" [routerLink]="['/permisos/nuevo']" [queryParams]="{ tipo: 'vacacion', empleadoId: empleadoId, registro: 1, volver: '/empleados/' + empleadoId + '/vacaciones' }">
                <i class="pi pi-plus"></i> Registrar vacación
              </a>
            }
          }
        </div>
      </header>

      @if (datos(); as v) {
        @let r = v.resumen;
        @if (!r.fechaIngreso) {
          <p class="pf-aviso-suave">Falta la fecha de ingreso: sin ella no se cuentan las gestiones ni el saldo. Cárgala en "Datos laborales", aquí abajo.</p>
        } @else {
          <div class="pf-tiles">
            <div class="pf-tile pf-tile-fuerte">
              <span>Saldo hoy</span>
              <b>{{ dias(r.diasActivos) }} {{ r.diasActivos === 1 ? 'día activo' : 'días activos' }}</b>
              <small>de gestiones cumplidas</small>
            </div>
            <div class="pf-tile">
              <span>Duodécimas del año en curso</span>
              <b>{{ dias(r.proporcionalEnCurso) }}</b>
              <small>no activas, al {{ fechaCorta(v.libro.corte) }}</small>
            </div>
            <div class="pf-tile">
              <span>Gozados</span>
              <b>{{ dias(r.tomados + r.tomadosPrevios) }}</b>
              <small [class.pf-malo]="r.adelanto > 0">{{ r.adelanto > 0 ? dias(r.adelanto) + ' prestados o anticipo' : r.tomadosPrevios ? dias(r.tomadosPrevios) + ' sin fecha' : 'días hábiles' }}</small>
            </div>
            <div class="pf-tile">
              <span>Gestión en curso</span>
              @if (r.enCurso; as g) {
                <b>{{ g.numero }}.ª · {{ fechaCorta(g.desde, false) }} al {{ fechaCorta(g.ultimoDia) }}</b>
                <small>al cumplirla suma {{ g.ganados }} días</small>
              } @else {
                <b>—</b>
                <small>sin gestión abierta</small>
              }
            </div>
          </div>
          @for (a of alertas(); track a) {
            <p class="pf-aviso-suave">{{ textoAlerta(a, r) }}</p>
          }

          <div class="pf-grid" style="margin-bottom: 18px">
            <div class="pf-dato">
              <span class="pf-k">Ingreso</span>
              <span class="pf-v">{{ fechaCorta(r.fechaIngreso) }}</span>
            </div>
            <div class="pf-dato">
              <span class="pf-k">Antigüedad</span>
              <span class="pf-v">{{ antiguedad(r.antiguedad) }}</span>
            </div>
            <div class="pf-dato">
              <span class="pf-k">Gestiones cumplidas</span>
              <span class="pf-v">{{ r.gestiones.length }} · {{ dias(cumplidas()) }} días ganados</span>
            </div>
            <div class="pf-dato">
              <span class="pf-k">Vacaciones con fechas</span>
              <span class="pf-v" [class.pf-v-vacio]="!v.consumos.length">{{ v.consumos.length ? v.consumos.length + (v.consumos.length === 1 ? ' registrada' : ' registradas') : 'Ninguna todavía' }}</span>
            </div>
          </div>

          <!-- Gestión por gestión, como el papel de RR.HH. -->
          <h3 class="pf-h3">Gestión por gestión</h3>
          <div class="pf-scroll">
            <table class="pf-tabla">
              <thead>
                <tr>
                  <th class="pf-n">Nº</th>
                  <th>Gestión</th>
                  <th>Antigüedad</th>
                  <th class="pf-der">Saldo anterior</th>
                  <th class="pf-der">Generados</th>
                  @if (conAjustes()) {
                    <th class="pf-der">Ajustes</th>
                  }
                  <th class="pf-der">Disponible</th>
                  <th class="pf-der">Gozados</th>
                  <th class="pf-der">Saldo</th>
                </tr>
              </thead>
              <tbody>
                @for (f of v.libro.filas; track f.numero) {
                  <tr [class.pf-en-curso]="f.enCurso">
                    <td class="pf-n">{{ f.numero }}</td>
                    <td class="pf-fecha">
                      {{ fechaCorta(f.desde) }} al {{ fechaCorta(f.hasta) }}
                      @if (f.enCurso) {
                        <span class="pf-nota-fila">En curso, al {{ fechaCorta(v.libro.corte) }}</span>
                      }
                    </td>
                    <td>{{ anios(f.antiguedad) }}</td>
                    <td class="pf-der">{{ f.saldoAnterior ? dias(f.saldoAnterior) : '—' }}</td>
                    <td class="pf-der">
                      {{ dias(f.generados) }}
                      @if (f.enCurso) {
                        <span class="pf-nota-fila">duodécimas</span>
                      }
                    </td>
                    @if (conAjustes()) {
                      <td class="pf-der" [class.pf-malo]="f.ajustes < 0">{{ f.ajustes ? (f.ajustes > 0 ? '+' : '') + dias(f.ajustes) : '—' }}</td>
                    }
                    <td class="pf-der">{{ dias(f.totalDisponible) }}</td>
                    <td class="pf-der">{{ f.gozados ? dias(f.gozados) : '0' }}</td>
                    <td class="pf-der pf-fuerte" [class.pf-malo]="f.saldo < 0">{{ dias(f.saldo) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Cada vacación con sus fechas y su documento; lo sin fecha también -->
          <h3 class="pf-h3" style="margin-top: 18px">Detalle de vacaciones</h3>
          @if (kardex().length) {
            <div class="pf-scroll">
              <table class="pf-tabla">
                <thead>
                  <tr>
                    <th class="pf-n">Nº</th>
                    <th>Gestión</th>
                    <th>Inicio</th>
                    <th>Finalización</th>
                    <th>Reincorporación</th>
                    <th class="pf-der">Días hábiles</th>
                    <th>Documento de autorización</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (k of kardex(); track k.clave; let i = $index) {
                    <tr>
                      <td class="pf-n">{{ i + 1 }}</td>
                      <td class="pf-fecha">
                        @if (k.gestion; as g) {
                          {{ fechaCorta(g.desde) }} al {{ fechaCorta(g.hasta) }}
                        } @else {
                          —
                        }
                      </td>
                      <td class="pf-fecha">{{ k.desde ? fechaCorta(k.desde) : '—' }}</td>
                      <td class="pf-fecha">{{ k.hasta ? fechaCorta(k.hasta) : '—' }}</td>
                      <td class="pf-fecha">
                        {{ k.reincorporacion ? fechaCorta(k.reincorporacion) : '—' }}
                        @if (k.medioDia) {
                          <span class="pf-nota-fila">medio día: vuelve por la tarde</span>
                        }
                      </td>
                      <td class="pf-der pf-fuerte" [class.pf-verde]="k.dias > 0">{{ k.dias > 0 ? '+' + dias(k.dias) : dias(-k.dias) }}</td>
                      <td>
                        {{ k.documento }}
                        @if (k.detalle) {
                          <span class="pf-nota-fila">{{ k.detalle }}</span>
                        }
                      </td>
                      <td class="pf-der">
                        @if (k.permisoId) {
                          <a class="pf-lnk" [routerLink]="['/permisos', k.permisoId]">Ver</a>
                        } @else if (k.ajuste) {
                          <button type="button" class="pf-lnk pf-lnk-rojo" (click)="deshacer(k.ajuste)">Deshacer</button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="pf-nota" style="margin: 0">Todavía no hay vacaciones registradas. Con "Registrar vacación" anotas una con fechas; con "Registrar sin fechas", lo de la crónica laboral.</p>
          }
        }

        <app-ajuste-vacacion [empleadoId]="empleadoId" [datos]="v" (guardado)="recargar()" />
      } @else if (cargando()) {
        <p class="pf-nota" style="margin: 0">Calculando el saldo…</p>
      } @else {
        <p class="pf-nota" style="margin: 0">No se pudo cargar el saldo.</p>
      }
    </section>
    <p-confirmdialog [style]="{ width: '28rem' }" />
  `,
})
export class VacacionesPersona implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  /** El :id de la ruta padre (/empleados/:id/vacaciones). */
  readonly empleadoId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  readonly datos = signal<DetalleVacacionDto | null>(null);
  readonly cargando = signal(true);
  protected readonly ajuste = viewChild(AjusteVacacion);
  /** Registrar una vacación con fechas a otra persona crea un permiso aprobado: pide gestionar permisos. */
  readonly registraPermisos = inject(AuthService).tiene('permisos.gestionar');

  readonly dias = dias;
  readonly anios = anios;
  readonly fechaCorta = fechaCorta;
  readonly textoAlerta = textoAlerta;
  /** "Primer año en curso" no es un problema: no se avisa. */
  readonly alertas = computed(() => (this.datos()?.resumen.alertas ?? []).filter((a) => a !== 'primer_anio'));
  readonly kardex = computed(() => (this.datos() ? filasKardex(this.datos()!) : []));
  readonly conAjustes = computed(() => this.datos()?.libro.filas.some((f) => f.ajustes !== 0) ?? false);
  readonly cumplidas = computed(() => (this.datos()?.resumen.gestiones ?? []).reduce((s, g) => s + g.ganados, 0));

  async ngOnInit(): Promise<void> {
    await this.recargar();
  }

  async recargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.datos.set(await this.api.get<DetalleVacacionDto>(`/vacaciones/${this.empleadoId}`));
    } catch {
      this.datos.set(null);
    } finally {
      this.cargando.set(false);
    }
  }

  /** "1 año y 10 meses", "8 meses". */
  antiguedad(a: { anios: number; meses: number } | null): string {
    if (!a) return '—';
    const partes = [];
    if (a.anios) partes.push(`${a.anios} ${a.anios === 1 ? 'año' : 'años'}`);
    if (a.meses || !a.anios) partes.push(`${a.meses} ${a.meses === 1 ? 'mes' : 'meses'}`);
    return partes.join(' y ');
  }

  /** Deshace un registro sin fecha equivocado; queda en auditoría igual. */
  deshacer(a: AjusteDto): void {
    this.confirmar.confirm({
      header: 'Deshacer este registro',
      message: `Se quita "${a.motivo}" (${a.dias > 0 ? '+' : ''}${dias(a.dias)} días). El saldo se recalcula solo.`,
      icon: 'pi pi-undo',
      acceptLabel: 'Deshacer',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () => void this.eliminar(a.id),
    });
  }

  private async eliminar(id: number): Promise<void> {
    try {
      await this.api.del(`/vacaciones/ajustes/${id}`);
      this.toast.add({ severity: 'success', summary: 'Registro deshecho' });
      await this.recargar();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo deshacer' });
    }
  }
}
