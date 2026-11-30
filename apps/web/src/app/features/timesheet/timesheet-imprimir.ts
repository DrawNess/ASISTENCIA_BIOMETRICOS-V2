import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService, type EmpleadoReporteDto, type HojaFirmaDto, type SucursalDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { agrupar, grupoDe, diasDelMes, feriadosDe, filaDe, horasTexto, hoyIso, mesDe, mesTexto, rangoDe, type DiaCab, type Grupo } from './timesheet-datos';

/**
 * El Timesheet mensual para imprimir (ADR-089): una hoja oficio apaisada por area, con
 * membrete, cada persona en su fila con los dias del mes, el resumen y la columna para
 * su firma, y al pie la firma del jefe de area y de RR.HH. Mismos calculos que la pantalla.
 */
@Component({
  selector: 'app-timesheet-imprimir',
  imports: [ButtonModule],
  templateUrl: './timesheet-imprimir.html',
  styleUrl: './timesheet-imprimir.css',
})
export class TimesheetImprimir implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly cargando = signal(true);
  readonly mes = signal(mesDe(new Date()));
  readonly sucursalId = signal<number | null>(null);
  readonly areaFiltro = signal<string | null>(null);
  readonly hoy = hoyIso();
  readonly impreso = new Date().toLocaleDateString('es-BO');
  /** La hoja para firmar que se imprime (ADR-133); null = el Timesheet por area de siempre. */
  readonly hoja = signal<Omit<HojaFirmaDto, 'personas'> | null>(null);

  /**
   * RR.HH. imprime con minutos y resumen; el jefe de area, solo las celdas con "R" (ADR-086).
   * La hoja para firmar va completa: cada persona sabe lo que firma (ADR-133).
   */
  readonly esEmpresa = computed(() => this.hoja() !== null || this.auth.tiene('reportes.ver'));
  readonly mesTexto = computed(() => mesTexto(this.mes()));
  readonly diasCab = computed<DiaCab[]>(() => diasDelMes(this.mes(), this.hoy, feriadosDe(this.empleados())));
  readonly sucursalTexto = computed(() => {
    if (this.hoja()) return '';
    const s = this.sucursales().find((x) => x.id === this.sucursalId());
    return s ? `${s.codigo} · ${s.nombre}` : 'Todas las sucursales';
  });
  /** El periodo que cubre la hoja: el mes entero, o hasta hoy si esta en curso. */
  readonly periodo = computed(() => {
    const [desde, hasta] = rangoDe(this.mes(), this.hoy);
    return `${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
  });

  readonly grupos = computed<Grupo[]>(() => {
    const suc = this.sucursales().find((s) => s.id === this.sucursalId())?.codigo ?? null;
    const dias = this.diasCab();
    const hoja = this.hoja();
    if (hoja) return [grupoDe(hoja.titulo, null, this.empleados().map((e) => filaDe(e, dias, this.hoy, true)))];
    const filas = this.empleados()
      .filter((e) => !suc || e.sucursal === suc)
      .filter((e) => !this.areaFiltro() || (e.area ?? 'Sin área') === this.areaFiltro())
      .map((e) => filaDe(e, dias, this.hoy, this.esEmpresa()));
    return agrupar(filas);
  });

  readonly horas = horasTexto;

  async ngOnInit(): Promise<void> {
    const qp = this.route.snapshot.queryParamMap;
    const mes = qp.get('mes');
    if (mes && /^\d{4}-\d{2}$/.test(mes)) this.mes.set(mes);
    const suc = Number(qp.get('sucursalId'));
    if (suc) this.sucursalId.set(suc);
    this.areaFiltro.set(qp.get('area') || null);
    const [desde, hasta] = rangoDe(this.mes(), this.hoy);
    const clave = qp.get('hoja');
    if (clave) {
      try {
        const r = await this.api.get<{ hoja: Omit<HojaFirmaDto, 'personas'>; empleados: EmpleadoReporteDto[] }>(
          `/reportes/firmas/${encodeURIComponent(clave)}`,
          { desde, hasta },
        );
        this.hoja.set(r.hoja);
        this.empleados.set(r.empleados);
      } finally {
        this.cargando.set(false);
      }
      return;
    }
    try {
      const [sucursales, r] = await Promise.all([
        this.api.get<SucursalDto[]>('/sucursales').catch(() => [] as SucursalDto[]),
        this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde, hasta }),
      ]);
      this.sucursales.set(sucursales);
      this.empleados.set(r.empleados);
    } finally {
      this.cargando.set(false);
    }
  }

  imprimir(): void {
    window.print();
  }

  volver(): void {
    if (window.history.length > 1) this.location.back();
    else void this.router.navigate([this.hoja() ? '/firmas' : '/timesheet']);
  }
}

/** "1 de octubre de 2026" */
function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${d} de ${meses[(m ?? 1) - 1]} de ${a}`;
}
