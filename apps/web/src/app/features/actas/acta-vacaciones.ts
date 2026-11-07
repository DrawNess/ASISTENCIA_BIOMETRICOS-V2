import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import { descargarDocx, type ActaVacacionesDto } from './actas-modelo';

/**
 * El acta de regularización y actualización del kardex histórico individual de vacaciones
 * (2026-10-20): el mismo formato del documento de RR.HH., con el kardex de la app. Se imprime
 * (o se guarda como PDF) y se baja en Word.
 */
@Component({
  selector: 'app-acta-vacaciones',
  imports: [RouterLink],
  template: `
    <div class="acta-pagina">
      <div class="acta-barra no-print">
        <a class="acta-volver" [routerLink]="['/empleados', empleadoId, 'vacaciones']"><i class="pi pi-arrow-left"></i> Vacaciones de la persona</a>
        <span class="acta-espacio"></span>
        <button type="button" class="acta-btn" [disabled]="!acta() || bajando()" (click)="word()"><i class="pi pi-file-word"></i> Word</button>
        <button type="button" class="acta-btn acta-btn-primario" [disabled]="!acta()" (click)="imprimir()"><i class="pi pi-print"></i> Imprimir / PDF</button>
      </div>

      @if (acta(); as a) {
        @let c = a.colaborador;
        <article class="acta">
          <h1>{{ a.titulo }}</h1>
          <p>Código del documento: {{ a.codigo }}</p>
          <p>Gestión de actualización: {{ a.gestion }}</p>
          <p>Fecha de Elaboración: {{ a.fechaElaboracion }}</p>

          <h2>1. DATOS DEL COLABORADOR</h2>
          <p>Nombre Completo: <b>{{ c.nombre }}</b></p>
          <p>Cédula de Identidad: {{ c.ci || '____________' }}</p>
          <p>Cargo: {{ c.cargo || '____________' }}</p>
          <p>Área: {{ c.area }}</p>
          <p>Sucursal: {{ c.sucursal }}</p>
          <p>Fecha de ingreso a la empresa: {{ c.ingreso }}</p>
          <p>Antigüedad actual: {{ c.antiguedad }}</p>
          <p>Tipo de contrato: {{ c.contrato || '____________' }}</p>
          <p>Estado laboral: {{ c.estado }}</p>

          <h2>2. ANTECEDENTES</h2>
          <p>Por medio del presente documento, Recursos Humanos deja constancia de la regularización de vacaciones gozadas por el trabajador, correspondientes al período comprendido del {{ a.antecedentes.desde }} al {{ a.antecedentes.hasta }}.</p>
          <p>La presente acta tiene por finalidad respaldar documentalmente el uso de vacaciones y actualizar el kardex correspondiente.</p>

          <h2>3. RESUMEN HISTÓRICO POR GESTIÓN DE VACACIONES</h2>
          <table class="acta-tabla">
            <colgroup><col style="width: 6%" /><col style="width: 24%" /><col style="width: 13%" /><col style="width: 11%" /><col style="width: 11%" /><col style="width: 12%" /><col style="width: 11%" /><col style="width: 12%" /></colgroup>
            <thead>
              <tr><th>N°</th><th>Período laboral que genera el derecho</th><th>Antigüedad correspondiente</th><th>Días generados</th><th>Saldo anterior</th><th>Total disponible</th><th>Días gozados</th><th>Saldo actual</th></tr>
            </thead>
            <tbody>
              @for (f of a.resumen; track f.n) {
                <tr><td>{{ f.n }}.</td><td>{{ f.periodo }}</td><td>{{ f.antiguedad }}</td><td>{{ f.generados }}</td><td>{{ f.saldoAnterior }}</td><td>{{ f.total }}</td><td>{{ f.gozados }}</td><td>{{ f.saldo }}</td></tr>
              }
            </tbody>
          </table>
          <p>Total de días generados: {{ a.totales.generados }}</p>
          <p>Total de días gozados a la fecha de corte: {{ a.totales.gozados }}</p>
          <p>Total de días de vacación pendientes: <b>{{ a.totales.pendientes }}</b></p>
          <p>Fecha de corte del cálculo: {{ a.totales.corte }}</p>

          <h2>4. DETALLE Y ACTUALIZACIÓN DE KARDEX DE VACACIONES GOZADAS</h2>
          <table class="acta-tabla">
            <colgroup><col style="width: 5%" /><col style="width: 23%" /><col style="width: 12%" /><col style="width: 12%" /><col style="width: 13%" /><col style="width: 11%" /><col style="width: 24%" /></colgroup>
            <thead>
              <tr><th>N°</th><th>Gestión o período afectado</th><th>Fecha de inicio</th><th>Fecha de finalización</th><th>Fecha de reincorporación</th><th>Días hábiles utilizados</th><th>Documento de autorización</th></tr>
            </thead>
            <tbody>
              @for (f of a.detalle; track f.n) {
                <tr><td>{{ f.n }}</td><td>{{ f.gestion }}</td><td>{{ f.inicio }}</td><td>{{ f.fin }}</td><td>{{ f.reincorporacion }}</td><td>{{ f.dias }}</td><td>{{ f.documento }}</td></tr>
              } @empty {
                <tr><td colspan="7" class="acta-centro">Sin vacaciones registradas.</td></tr>
              }
            </tbody>
          </table>

          <h2>5. REGISTRO DE REGULARIZACIÓN DE VACACIONES YA GOZADAS Y SALDO ACUMULADO</h2>
          <p>Luego de la revisión del presente Kardex Histórico de Vacaciones, se establece que el colaborador cuenta con un saldo pendiente de <b>{{ a.saldo }}</b> de vacación acumulada al {{ a.totales.corte }}: Total días de gestiones cumplidas, <b>{{ a.desglose.total }}</b>@if (a.desglose.prestados) {; menos prestados o anticipo, <b>{{ a.desglose.prestados }}</b>, que se descuentan al activarse la siguiente gestión}; y duodécimas de la gestión en curso, que todavía no están activas, <b>{{ a.desglose.duodecimas }}</b>.</p>
          <p>El colaborador reconoce el saldo especificado como el correcto.</p>

          <h2>6. DOCUMENTOS DE RESPALDO ARCHIVADOS</h2>
          <ul>
            @for (d of a.documentos; track d) {
              <li>{{ d }}</li>
            }
          </ul>

          <h2>7. CONFORMIDAD Y CONSTANCIA</h2>
          <p>La presente ACTA DE REGULARIZACIÓN Y ACTUALIZACIÓN DE KARDEX HISTÓRICO INDIVIDUAL DE VACACIONES se elabora con base en la información registrada por Recursos Humanos, solicitudes de vacaciones, controles de asistencia y demás documentación interna disponible.</p>
          <p>El trabajador declara conocer y aceptar que los días señalados serán descontados de su saldo de vacaciones, quedando el presente documento como respaldo para Recursos Humanos y para la actualización del kardex correspondiente.</p>
          <p>Asimismo, Recursos Humanos deja constancia de que esta regularización será archivada en el file personal del trabajador.</p>
          <p>El colaborador toma conocimiento del saldo informado y de la necesidad de regularizar el goce efectivo de sus vacaciones pendientes.</p>

          <div class="acta-firmas">
            <div class="acta-firma"><div class="acta-raya"></div><b>TRABAJADOR</b><span>NOMBRE: {{ a.firmas.trabajador }}</span><span>CI: ____________________</span></div>
            <div class="acta-firma"><div class="acta-raya"></div><b>{{ a.firmas.gerente || '______________________' }}</b><span>{{ a.firmas.gerenteCargo }}</span></div>
          </div>
        </article>
      } @else if (error()) {
        <p class="acta-nota">{{ error() }}</p>
      } @else {
        <p class="acta-nota">Armando el acta…</p>
      }
    </div>
  `,
})
export class ActaVacaciones implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(MessageService);

  readonly empleadoId = Number(this.route.snapshot.paramMap.get('id'));
  readonly acta = signal<ActaVacacionesDto | null>(null);
  readonly error = signal<string | null>(null);
  readonly bajando = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.acta.set(await this.api.get<ActaVacacionesDto>(`/actas/vacaciones/${this.empleadoId}`));
    } catch {
      this.error.set('No se pudo armar el acta.');
    }
  }

  imprimir(): void {
    window.print();
  }

  async word(): Promise<void> {
    this.bajando.set(true);
    try {
      await descargarDocx(`/api/v1/actas/vacaciones/${this.empleadoId}?formato=docx`, 'Acta kardex de vacaciones.docx');
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo bajar el Word', detail: e instanceof Error ? e.message : undefined });
    } finally {
      this.bajando.set(false);
    }
  }
}
