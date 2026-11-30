import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService, type HojaFirmaDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { hoyIso, mesDe, mesTexto, rangoDe } from '../timesheet/timesheet-datos';

/**
 * Para firmar (ADR-133): las hojas de asistencia que imprime quien entra para que cada
 * persona la firme. El responsable de una sucursal imprime a toda su sucursal; en LPZ,
 * cada jefe directo a su gente; RR.HH. ve todas. Cada persona esta en una sola hoja.
 */
@Component({
  selector: 'app-firmas',
  templateUrl: './firmas.html',
  styleUrl: './firmas.css',
})
export class Firmas implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly hojas = signal<HojaFirmaDto[]>([]);
  readonly cargando = signal(true);
  readonly hoy = hoyIso();
  /** De fabrica el mes que se cerro: la hoja se firma cuando el mes termino. */
  readonly mes = signal(mesDe(new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth() - 1, 1))));
  readonly mesTexto = computed(() => mesTexto(this.mes()));
  readonly esMesActual = computed(() => this.mes() === this.hoy.slice(0, 7));
  readonly esRrhh = computed(() => this.auth.tiene('reportes.ver'));
  readonly enCurso = computed(() => this.esMesActual());

  async ngOnInit(): Promise<void> {
    try {
      this.hojas.set((await this.api.get<{ hojas: HojaFirmaDto[] }>('/reportes/firmas')).hojas);
    } finally {
      this.cargando.set(false);
    }
  }

  cambiarMes(delta: number): void {
    const [a = 2026, m = 1] = this.mes().split('-').map(Number);
    this.mes.set(mesDe(new Date(Date.UTC(a, m - 1 + delta, 1))));
  }

  /** La hoja resumen: una fila y una firma por persona, en oficio apaisado. */
  resumen(h: HojaFirmaDto): void {
    window.open(this.router.serializeUrl(this.router.createUrlTree(['/timesheet/imprimir'], { queryParams: { hoja: h.clave, mes: this.mes() } })), '_blank');
  }

  /** La hoja completa de cada persona, con sus marcas dia por dia. */
  personas(h: HojaFirmaDto): void {
    const [desde, hasta] = rangoDe(this.mes(), this.hoy);
    window.open(this.router.serializeUrl(this.router.createUrlTree(['/reportes/imprimir'], { queryParams: { hoja: h.clave, desde, hasta } })), '_blank');
  }

  quien(h: HojaFirmaDto): string {
    return h.responsable ? `${h.responsable.nombre} · ${h.firmaComo.toLowerCase()}` : 'RR.HH.';
  }
}
