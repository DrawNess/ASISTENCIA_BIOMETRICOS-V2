import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ApiService } from '../../core/api.service';
import { bs, descargarDocx, mesActual, num, type ActaHorasExtraDto } from './actas-modelo';

/**
 * El acta - informe para el pago de horas extras de una persona (2026-10-20): el mismo formato
 * del documento de RR.HH., con lo aprobado del período, minuto a minuto. Se imprime (o se guarda
 * como PDF) desde el navegador y se baja en Word.
 */
@Component({
  selector: 'app-acta-horas-extra',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="acta-pagina">
      <div class="acta-barra no-print">
        <a class="acta-volver" [routerLink]="['/empleados', empleadoId, 'descuentos']" [queryParams]="{ mes: desde() }"><i class="pi pi-arrow-left"></i> Descuentos de la persona</a>
        <label class="acta-mes">Desde <input type="month" [ngModel]="desde()" (ngModelChange)="desde.set($event); cambiarMeses()" /></label>
        <label class="acta-mes">Hasta <input type="month" [ngModel]="hasta()" (ngModelChange)="hasta.set($event); cambiarMeses()" /></label>
        <span class="acta-espacio"></span>
        <button type="button" class="acta-btn" [disabled]="!acta() || bajando() || !elegidas().length" (click)="word()"><i class="pi pi-file-word"></i> Word</button>
        <button type="button" class="acta-btn acta-btn-primario" [disabled]="!acta()" (click)="imprimir()"><i class="pi pi-print"></i> Imprimir / PDF</button>
      </div>

      @if (acta(); as a) {
        @let c = a.calculo;
        <!-- Las horas extra que se están solicitando en el período: se elige cuáles entran al acta (2026-10-20) -->
        <section class="acta-elegir no-print">
          <div class="acta-elegir-cab">
            <h2>Horas extra del período</h2>
            <span>{{ elegidas().length }} de {{ aprobadasDe(a).length }} aprobadas en el acta</span>
          </div>
          @if (a.solicitudes.length) {
            <ul class="acta-lista">
              @for (s of a.solicitudes; track s.id) {
                <li [class.acta-pendiente]="!s.aprobada">
                  <label>
                    <input type="checkbox" [checked]="s.incluida" [disabled]="!s.aprobada" (change)="alternar(s.id, $any($event.target).checked)" />
                    <b>{{ s.diaTexto }}</b>
                    <span class="acta-horas">{{ s.horasTexto }}</span>
                    <span class="acta-motivo">“{{ s.motivo }}”</span>
                    <span class="acta-estado">{{ s.aprobada ? 'Aprobada' : s.estadoTexto }}</span>
                  </label>
                </li>
              }
            </ul>
            @if (pendientesDe(a).length) {
              <p class="acta-aviso">{{ pendientesDe(a).length }} {{ pendientesDe(a).length === 1 ? 'pedido todavía no está aprobado: entra al acta cuando RR.HH. lo apruebe' : 'pedidos todavía no están aprobados: entran al acta cuando RR.HH. los apruebe' }}.</p>
            }
          } @else {
            <p class="acta-aviso">Nadie pidió horas extra en este período. Cambia los meses arriba.</p>
          }
        </section>
        <article class="acta">
          <h1>{{ a.titulo }}</h1>
          <p>Lugar y fecha: {{ a.lugarFecha }}</p>
          <p>Mes Regularizado: {{ a.mesRegularizado }}</p>

          <h2>1. DATOS DEL TRABAJADOR</h2>
          <p>Nombre completo: <b>{{ a.trabajador.nombre }}</b></p>
          <p>Documento de identidad: {{ a.trabajador.ci || '____________' }}</p>
          <p>Cargo: {{ a.trabajador.cargo || '____________' }}</p>
          <p>Área/Departamento: {{ a.trabajador.areaDepto }}</p>
          <p>Haber Básico: {{ a.trabajador.haberBasico !== null ? bs(a.trabajador.haberBasico) : '____________' }}</p>
          <p>Período reportado: {{ a.periodo }}</p>

          <h2>2. ANTECEDENTES</h2>
          <p>Por medio del presente documento, Recursos Humanos informa y deja constancia de la revisión realizada al control de asistencia del colaborador correspondiente al período de {{ a.mesRegularizado }}.</p>
          <p>Como resultado de dicha revisión, se identificaron horas extraordinarias trabajadas, solicitadas por el colaborador, autorizadas por su jefe de área y aprobadas por Recursos Humanos, que generan remuneración.</p>

          <h2>3. DETALLE DE HORAS EXTRAS REPORTADAS MEDIANTE FORMULARIO</h2>
          <table class="acta-tabla">
            <colgroup><col style="width: 16%" /><col style="width: 18%" /><col style="width: 16%" /><col style="width: 15%" /><col style="width: 18%" /><col style="width: 17%" /></colgroup>
            <thead>
              <tr><th>FECHA</th><th>HORARIO REGULAR</th><th>HORARIO TRABAJADO</th><th>HORAS EXTRAS</th><th>MOTIVO</th><th>DOCUMENTO DE RESPALDO</th></tr>
            </thead>
            <tbody>
              @for (f of a.filas; track f.fecha) {
                <tr><td>{{ f.diaTexto }}</td><td>{{ f.horarioRegular }}</td><td>{{ f.horarioTrabajado }}</td><td>{{ f.horasTexto }}</td><td>{{ f.motivo }}</td><td>{{ f.documento }}</td></tr>
              } @empty {
                <tr><td colspan="6" class="acta-centro">Sin horas extra aprobadas en el período.</td></tr>
              }
            </tbody>
          </table>
          <p>Total horas extraordinarias en días laborables: <b>{{ a.totales.laborables.texto }}</b> ({{ num(a.totales.laborables.horas) }} h, sin redondear).</p>
          <p>Total horas extraordinarias en domingos, días libres y feriados: <b>{{ a.totales.festivos.texto }}</b> ({{ num(a.totales.festivos.horas) }} h, sin redondear).</p>

          <h2>4. CÁLCULO DEL VALOR POR HORA</h2>
          <p>Fórmula para calcular el valor hora en Bolivia:</p>
          <p>Salario mensual ÷ {{ c.diasMes }} días ÷ {{ c.horasDia }} horas</p>
          <ul>
            <li>El Haber Básico del trabajador es {{ c.sueldo !== null ? bs(c.sueldo) : '____________' }} (gestión {{ a.mesRegularizado.slice(-4) }}).</li>
          </ul>
          <p>{{ c.sueldo !== null ? num(c.sueldo) : '____' }} ÷ {{ c.diasMes }} ÷ {{ c.horasDia }} = <b>{{ bs(c.valorHora) }}</b> por hora ordinaria</p>

          <h2>5. CÁLCULO DE HORAS EXTRAS</h2>
          <ul>
            <li>Valor hora ordinaria: {{ bs(c.valorHora) }}</li>
            <li>Hora extra ({{ recargo(c.factorLaborable) }} % de recargo): {{ bs(c.valorExtra) }} × {{ num(a.totales.laborables.horas) }} h = <b>{{ bs(c.montoLaborables) }}</b></li>
          </ul>
          <p>TOTAL A PAGAR POR HORAS EXTRAS: <b>{{ bs(c.montoLaborables) }}</b></p>

          <h2>6. CÁLCULO DE HORAS EXTRAS EN DOMINGO, DÍA LIBRE O FERIADO</h2>
          <ul>
            <li>Valor hora ordinaria × {{ num(c.factorFestivo) }} = {{ bs(c.valorFestivo) }} la hora</li>
            <li>{{ bs(c.valorFestivo) }} × {{ num(a.totales.festivos.horas) }} h = <b>{{ bs(c.montoFestivos) }}</b></li>
          </ul>
          <p>TOTAL A PAGAR POR HORAS EXTRAS EN DOMINGO: <b>{{ bs(c.montoFestivos) }}</b></p>
          <p class="acta-total">SUMATORIA TOTAL A PAGAR = <b>{{ bs(c.total) }}</b></p>

          <h2>7. AUTORIZACIÓN DE PAGO EN CUENTA BANCARIA</h2>
          <p>El Trabajador AUTORIZA Y CONFIRMA DE FORMA EXPRESA Y ESCRITA a través del presente documento la siguiente cuenta bancaria como la habilitada para el pago en dinero que la Empresa realiza por concepto de Horas Extras, Bono de Antigüedad conjuntamente con su sueldo, con lo cual la obligación post depósito del monto debido la deuda quedará extinguida (Art. 351-1 del código civil) fruto de la presente Autorización:</p>
          <p class="acta-linea">BANCO: {{ a.cuenta.banco || '____________________' }}</p>
          <p class="acta-linea">NÚMERO DE CUENTA: {{ a.cuenta.numero || '____________________' }}</p>
          <p class="acta-linea">NOMBRE DEL TITULAR: {{ a.cuenta.titular }}</p>
          <p class="acta-linea">TIPO: {{ a.cuenta.tipo }}</p>

          <h2>8. DECLARACIÓN DEL TRABAJADOR</h2>
          <p>Yo, <b>{{ a.trabajador.nombre }}</b>, declaro que las horas extraordinarias consignadas en el presente informe fueron efectivamente trabajadas en el período señalado y que el cálculo de las mismas es correcto.</p>
          <p>Fecha: ____ / ____ / ______</p>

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
export class ActaHorasExtra implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);

  readonly empleadoId = Number(this.route.snapshot.paramMap.get('id'));
  readonly desde = signal(this.route.snapshot.queryParamMap.get('desde') ?? mesActual());
  readonly hasta = signal(this.route.snapshot.queryParamMap.get('hasta') ?? this.route.snapshot.queryParamMap.get('desde') ?? mesActual());
  readonly acta = signal<ActaHorasExtraDto | null>(null);
  readonly error = signal<string | null>(null);
  readonly bajando = signal(false);
  /** Las solicitudes elegidas para el acta; null = todas las aprobadas del período. */
  readonly ids = signal<number[] | null>(this.route.snapshot.queryParamMap.get('ids')?.split(',').map(Number).filter((n) => n > 0) ?? null);
  readonly elegidas = () => this.acta()?.solicitudes.filter((s) => s.incluida) ?? [];
  readonly aprobadasDe = (a: ActaHorasExtraDto) => a.solicitudes.filter((s) => s.aprobada);
  readonly pendientesDe = (a: ActaHorasExtraDto) => a.solicitudes.filter((s) => !s.aprobada && s.estado !== 'rechazada');
  readonly bs = bs;
  readonly num = num;

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    if (!/^\d{4}-\d{2}$/.test(this.desde()) || !/^\d{4}-\d{2}$/.test(this.hasta())) return;
    if (this.hasta() < this.desde()) this.hasta.set(this.desde());
    this.error.set(null);
    try {
      const ids = this.ids();
      this.acta.set(await this.api.get<ActaHorasExtraDto>(`/actas/horas-extra/${this.empleadoId}`, { desde: this.desde(), hasta: this.hasta(), ...(ids ? { ids: ids.join(',') } : {}) }));
      void this.router.navigate([], { relativeTo: this.route, queryParams: { desde: this.desde(), hasta: this.hasta(), ids: ids ? ids.join(',') : null }, replaceUrl: true });
    } catch {
      this.acta.set(null);
      this.error.set('No se pudo armar el acta.');
    }
  }

  /** Marca o desmarca una solicitud aprobada: el acta se rearma con las elegidas. */
  alternar(id: number, entra: boolean): void {
    const a = this.acta();
    if (!a) return;
    const actuales = new Set((this.ids() ?? this.aprobadasDe(a).map((s) => s.id)).filter((x) => a.solicitudes.some((s) => s.id === x && s.aprobada)));
    if (entra) actuales.add(id);
    else actuales.delete(id);
    this.ids.set([...actuales]);
    void this.cargar();
  }

  /** Al cambiar de meses se vuelve a todas las aprobadas del período. */
  cambiarMeses(): void {
    this.ids.set(null);
    void this.cargar();
  }

  recargo(factor: number): string {
    return num(Math.round((factor - 1) * 100));
  }

  imprimir(): void {
    window.print();
  }

  async word(): Promise<void> {
    this.bajando.set(true);
    try {
      const ids = this.ids();
      await descargarDocx(`/api/v1/actas/horas-extra/${this.empleadoId}?desde=${this.desde()}&hasta=${this.hasta()}${ids ? `&ids=${ids.join(',')}` : ''}&formato=docx`, `Acta horas extras ${this.desde()}.docx`);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo bajar el Word', detail: e instanceof Error ? e.message : undefined });
    } finally {
      this.bajando.set(false);
    }
  }
}
