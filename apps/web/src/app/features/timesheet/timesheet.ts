import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';
import { agrupar, detalleDe, diasDelMes, feriadosDe, filaDe, horasTexto, hoyIso, mesDe, mesTexto, pct, rangoDe, type DiaCab, type Fila, type Grupo } from './timesheet-datos';

/**
 * Timesheet mensual (ADR-087): toda la gente que quien mira puede ver (la empresa
 * con reportes.ver, su equipo con reportes.equipo, ADR-086), agrupada por area,
 * con su foto, cargo y sucursal, un dia por columna y el resumen del mes al final
 * de la fila. Usa toda la pantalla. Los filtros son de pantalla: la API ya acoto.
 * "Imprimir" abre la hoja por area en oficio apaisado (ADR-089).
 */
@Component({
  selector: 'app-timesheet',
  imports: [FormsModule, SelectModule, InputTextModule, Avatar],
  templateUrl: './timesheet.html',
  styleUrl: './timesheet.css',
})
export class Timesheet implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly mes = signal(mesDe(new Date()));
  readonly hoy = hoyIso();

  // ---- filtros de pantalla ----
  readonly sucursalId = signal<number | null>(null);
  readonly area = signal<string | null>(null);
  readonly busqueda = signal('');
  readonly soloNovedades = signal(false);

  /**
   * RR.HH. y el admin ven toda la empresa; el jefe, su equipo (ADR-086). Al jefe no se le
   * muestran los minutos de retraso ni el resumen del mes (eso es de RR.HH., que descuenta):
   * en la celda ve "R", llego tarde, y nada mas.
   */
  readonly esEmpresa = computed(() => this.auth.tiene('reportes.ver'));

  readonly mesTexto = computed(() => mesTexto(this.mes()));
  readonly esMesActual = computed(() => this.mes() >= this.hoy.slice(0, 7));

  /** Del 1 al ultimo dia del mes, con la letra del dia de la semana y si es libre, hoy o futuro. */
  readonly diasCab = computed<DiaCab[]>(() => diasDelMes(this.mes(), this.hoy, feriadosDe(this.empleados())));

  /** Las areas que aparecen, para el filtro de RR.HH. */
  readonly areas = computed(() =>
    [...new Set(this.empleados().map((e) => e.area ?? 'Sin área'))].sort((x, y) => x.localeCompare(y, 'es')).map((a) => ({ label: a, value: a })),
  );

  private readonly filas = computed<Fila[]>(() => {
    const q = this.busqueda().trim().toLocaleLowerCase('es');
    const suc = this.sucursales().find((s) => s.id === this.sucursalId())?.codigo ?? null;
    const dias = this.diasCab();
    return this.empleados()
      .filter((e) => !suc || e.sucursal === suc)
      .filter((e) => !this.area() || (e.area ?? 'Sin área') === this.area())
      .filter((e) => !q || e.nombre.toLocaleLowerCase('es').includes(q))
      .map((emp) => filaDe(emp, dias, this.hoy, this.esEmpresa()))
      .filter((f) => !this.soloNovedades() || f.resumen.novedades);
  });

  /** Por area, en orden alfabetico, con los subtotales del grupo. */
  readonly grupos = computed<Grupo[]>(() => agrupar(this.filas()));

  readonly totales = computed(() => {
    const filas = this.filas();
    const puntual = filas.reduce((s, f) => s + f.resumen.puntual, 0);
    const lab = filas.reduce((s, f) => s + f.resumen.laborables, 0);
    return {
      personas: filas.length,
      laborables: Math.max(0, ...filas.map((f) => f.resumen.laborables)),
      puntualidad: pct(puntual, lab),
      porRevisar: filas.reduce((s, f) => s + f.resumen.porRevisar, 0),
    };
  });

  readonly subtitulo = computed(() =>
    this.esEmpresa()
      ? 'Toda la empresa, día por día. Toca un día o el nombre para ir a su ficha de asistencia.'
      : 'Tu gente, por área. Toca el nombre para ver sus vacaciones y permisos.',
  );

  /** El Excel del mes con el mismo alcance (la API acota) y la sucursal elegida. */
  readonly excelUrl = computed(() => {
    const [desde, hasta] = rangoDe(this.mes(), this.hoy);
    const suc = this.sucursalId();
    return `/api/v1/reportes/excel?desde=${desde}&hasta=${hasta}${suc ? `&sucursalId=${suc}` : ''}`;
  });

  async ngOnInit(): Promise<void> {
    this.api
      .get<SucursalDto[]>('/sucursales')
      .then((s) => this.sucursales.set(s))
      .catch(() => undefined);
    await this.cargar();
  }

  async cambiarMes(delta: number): Promise<void> {
    if (delta > 0 && this.esMesActual()) return;
    const [a = 2026, m = 1] = this.mes().split('-').map(Number);
    this.mes.set(mesDe(new Date(Date.UTC(a, m - 1 + delta, 1))));
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    const [desde, hasta] = rangoDe(this.mes(), this.hoy);
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde, hasta });
      this.empleados.set(r.empleados);
    } finally {
      this.cargando.set(false);
    }
  }

  readonly detalleDe = detalleDe;
  readonly horas = horasTexto;
  readonly pct = pct;

  /** La ficha de la persona en el mes que se esta mirando; el jefe va directo a vacaciones y permisos. */
  abrir(e: EmpleadoReporteDto): void {
    const [desde, hasta] = rangoDe(this.mes(), this.hoy);
    void this.router.navigate(['/reportes/empleado', e.empleadoId], {
      queryParams: { desde, hasta, ...(this.esEmpresa() ? {} : { vista: 'vacaciones' }) },
    });
  }

  /** La hoja por area para imprimir (ADR-089), con los mismos filtros de sucursal y area. */
  imprimir(): void {
    void this.router.navigate(['/timesheet/imprimir'], {
      queryParams: { mes: this.mes(), sucursalId: this.sucursalId() ?? undefined, area: this.area() ?? undefined },
    });
  }
}
