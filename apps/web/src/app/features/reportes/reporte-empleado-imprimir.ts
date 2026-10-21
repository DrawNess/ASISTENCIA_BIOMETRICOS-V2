import { Component, OnInit, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService, type EmpleadoReporteDto } from '../../core/api.service';
import { FichaEmpleado } from './ficha-empleado';
import { bonito } from '../empleados/persona-modelo';

/**
 * La hoja de asistencia para imprimir (2026-10-21, ADR-081): la ficha de siempre (la misma
 * tabla de V1) con membrete y firmas, en tamaño oficio. En pantalla se usa la ficha nueva.
 */
@Component({
  selector: 'app-reporte-empleado-imprimir',
  imports: [ButtonModule, FichaEmpleado],
  template: `
    @if (cargando()) {
      <div class="gx-card text-gx-muted py-12 text-center">Cargando…</div>
    } @else if (!emp()) {
      <div class="gx-card text-gx-muted py-12 text-center">No se encontró a la persona en el período.</div>
    } @else {
      @let e = emp()!;
      <div class="no-print mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3">
        <p-button label="Volver" icon="pi pi-arrow-left" [text]="true" (onClick)="volver()" />
        <p-button label="Imprimir / PDF" icon="pi pi-print" (onClick)="imprimir()" />
      </div>
      <div class="fi-hoja">
        <header class="fi-membrete">
          <img src="/logo-gemmatex.png" alt="Gemmatex" />
          <div>
            <div class="fi-razon">GEMMATEX TEXBOL S.R.L.</div>
            <div class="fi-depto">DEPARTAMENTO DE RECURSOS HUMANOS</div>
            <div class="fi-titulo">FICHA DE ASISTENCIA Y PUNTUALIDAD</div>
          </div>
          <div class="fi-fecha">Impreso el {{ impreso }}<br />Período {{ fecha(desde()) }} al {{ fecha(hasta()) }}</div>
        </header>
        <app-ficha-empleado [emp]="e" [desde]="desde()" [hasta]="hasta()" [editable]="false" [puedeEditarDatos]="false" />
        <footer class="fi-firmas">
          <div class="fi-firma"><b>Trabajador</b>{{ nombre(e.nombre) }}</div>
          <div class="fi-firma"><b>Jefe de área</b>Firma y sello</div>
          <div class="fi-firma"><b>Recursos Humanos</b>Firma y sello</div>
        </footer>
      </div>
    }
  `,
})
export class ReporteEmpleadoImprimir implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly emp = signal<EmpleadoReporteDto | null>(null);
  readonly cargando = signal(true);
  readonly desde = signal('');
  readonly hasta = signal('');
  readonly impreso = new Date().toLocaleDateString('es-BO');

  async ngOnInit(): Promise<void> {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    const qp = this.route.snapshot.queryParamMap;
    const d = new Date();
    const hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    this.desde.set(qp.get('desde') ?? `${hoy.slice(0, 7)}-01`);
    this.hasta.set(qp.get('hasta') ?? hoy);
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde: this.desde(), hasta: this.hasta(), empleadoId: id });
      this.emp.set(r.empleados[0] ?? null);
    } finally {
      this.cargando.set(false);
    }
  }

  nombre(n: string): string {
    return bonito(n);
  }

  fecha(iso: string): string {
    return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
  }

  volver(): void {
    if (window.history.length > 1) this.location.back();
    else void this.router.navigate(['/reportes']);
  }

  imprimir(): void {
    window.print();
  }
}
