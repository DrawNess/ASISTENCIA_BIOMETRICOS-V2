import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FichaTrabajador } from './ficha-trabajador';
import { CelularPersona } from '../marcas-fuera/celular-persona';
import { FichaAsistencia } from '../reportes/ficha-asistencia';

/**
 * Mi perfil (ADR-079, y desde el 2026-10-21 con el estilo de la ficha de Reportes, ADR-081): la
 * misma pantalla limpia que ve RR.HH. de cada persona, pero de uno mismo y con lo que la API deja
 * ver (ADR-076): a la izquierda quién soy y los resúmenes; a la derecha los apartados Datos (la
 * ficha de siempre, con "Editar"), Asistencia (el mes, las cuatro marcas, el informe rápido) y
 * Vacaciones (el calendario del año y, con `vacaciones.saldo`, el saldo). Sin `asistencia.historial`
 * solo se ve el mes en curso. Una cuenta sin empleado ve solo la ficha.
 */
@Component({
  selector: 'app-mi-perfil',
  imports: [FichaTrabajador, CelularPersona, FichaAsistencia],
  template: `
    @if (!empleadoId) {
      <div class="perfil-v2">
        <div class="pf-titulo">
          <h1>Mi perfil</h1>
          <p>Tus datos personales, de contacto y laborales.</p>
        </div>
        <app-ficha-trabajador />
      </div>
    } @else if (emp(); as e) {
      <div class="fa-pagina">
      <app-ficha-asistencia
        modo="propio"
        [conDatos]="true"
        [emp]="e"
        [desde]="desde()"
        [hasta]="hasta()"
        [desdeMinimo]="desdeMinimo"
        [cargo]="cargo()"
        [reportaA]="reportaA()"
        (rango)="cambiarRango($event)"
      >
        <div class="perfil-v2">
          <app-ficha-trabajador [sinCabecera]="true" (guardada)="cargarFicha()">
            <!-- Si marca desde el celular: desde cuál y si hay un cambio pedido (ADR-066) -->
            <app-celular-persona despuesDeCabecera [empleadoId]="empleadoId" modo="propio" />
          </app-ficha-trabajador>
        </div>
      </app-ficha-asistencia>
      </div>
    } @else if (cargando()) {
      <div class="gx-card text-gx-muted py-12 text-center">Cargando…</div>
    } @else {
      <div class="perfil-v2">
        <app-ficha-trabajador />
      </div>
    }
  `,
})
export class MiPerfil implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly empleadoId = this.auth.usuario()?.empleadoId ?? null;
  /** Los meses anteriores los ve RR.HH. (ADR-076): sin `asistencia.historial`, solo el mes en curso. */
  readonly desdeMinimo = this.auth.tiene('asistencia.historial') ? null : primerDiaDelMes();

  readonly emp = signal<EmpleadoReporteDto | null>(null);
  readonly cargando = signal(true);
  readonly desde = signal(primerDiaDelMes());
  readonly hasta = signal(hoy());
  private readonly ficha = signal<{ cargo: string | null; jefe: string | null } | null>(null);
  readonly cargo = computed(() => this.ficha()?.cargo ?? null);
  readonly reportaA = computed(() => this.ficha()?.jefe ?? null);

  async ngOnInit(): Promise<void> {
    if (!this.empleadoId) return;
    const qp = this.route.snapshot.queryParamMap;
    const desde = qp.get('desde');
    const hasta = qp.get('hasta');
    if (desde && hasta && (!this.desdeMinimo || desde >= this.desdeMinimo)) {
      this.desde.set(desde);
      this.hasta.set(hasta);
    }
    void this.cargarFicha();
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const r = await this.api.get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', { desde: this.desde(), hasta: this.hasta() });
      this.emp.set(r.empleado);
    } catch {
      this.emp.set(null);
    } finally {
      this.cargando.set(false);
    }
  }

  /** El cargo y a quién reporta, para la tarjeta de la izquierda. */
  async cargarFicha(): Promise<void> {
    try {
      const r = await this.api.get<{ ficha: { cargo?: string | null } | null; jefeDirecto: { nombres: string } | null }>('/mi-ficha');
      this.ficha.set({ cargo: r.ficha?.cargo ?? null, jefe: r.jefeDirecto?.nombres ?? null });
    } catch {
      this.ficha.set(null);
    }
  }

  async cambiarRango(r: { desde: string; hasta: string }): Promise<void> {
    this.desde.set(r.desde);
    this.hasta.set(r.hasta);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { desde: r.desde, hasta: r.hasta }, queryParamsHandling: 'merge', replaceUrl: true });
    await this.cargar();
  }
}

function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function primerDiaDelMes(): string {
  return `${hoy().slice(0, 7)}-01`;
}
