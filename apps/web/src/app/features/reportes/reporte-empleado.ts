import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { CelularPersona } from '../marcas-fuera/celular-persona';
import { EditarMarcas } from './editar-marcas';
import { FichaAsistencia } from './ficha-asistencia';

/** Perfil de asistencia de un empleado (2026-10-21, ADR-081): la ficha nueva en pantalla; la de V1 se imprime aparte. */
@Component({
  selector: 'app-reporte-empleado',
  imports: [ButtonModule, CelularPersona, EditarMarcas, FichaAsistencia],
  templateUrl: './reporte-empleado.html',
})
export class ReporteEmpleado implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly emp = signal<EmpleadoReporteDto | null>(null);
  readonly cargando = signal(true);
  readonly desde = signal('');
  readonly hasta = signal('');

  readonly puedeEditar = computed(() => this.auth.tiene('marcas.editar'));
  /** Editar datos del empleado (observaciones). */
  readonly puedeEditarDatos = computed(() => this.auth.tiene('empleados.gestionar'));
  /** Registrar vacaciones y ver el kardex desde el apartado Vacaciones. */
  readonly gestionaVacaciones = computed(() => this.auth.tiene('vacaciones.gestionar'));
  /** El dia por dia con marcas y minutos es de RR.HH.; un jefe de area solo ve vacaciones y permisos de su gente (ADR-086). */
  readonly verAsistencia = computed(() => this.auth.tiene('reportes.ver'));
  /** El apartado abierto en la ficha (asistencia o vacaciones): las marcas de hoy solo van con asistencia. */
  readonly vista = signal<'datos' | 'asistencia' | 'vacaciones'>(
    this.route.snapshot.queryParamMap.get('vista') === 'vacaciones' || !this.auth.tiene('reportes.ver') ? 'vacaciones' : 'asistencia',
  );
  readonly editarVisible = signal(false);
  readonly editFecha = signal('');
  readonly editEsperados = signal<Array<{ rol: string; esperado: string }>>([]);
  /** El día abierto en el editor, tal como lo calcula el reporte (se actualiza al recargar). */
  readonly diaEditado = computed(() => this.emp()?.dias.find((d) => d.fecha === this.editFecha()) ?? null);

  async ngOnInit(): Promise<void> {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    const qp = this.route.snapshot.queryParamMap;
    this.desde.set(qp.get('desde') ?? primerDiaDelMes());
    this.hasta.set(qp.get('hasta') ?? hoy());
    if (id) await this.cargar(id);
  }

  async cargar(empleadoId: number): Promise<void> {
    this.cargando.set(true);
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', {
        desde: this.desde(),
        hasta: this.hasta(),
        empleadoId,
      });
      this.emp.set(r.empleados[0] ?? null);
    } finally {
      this.cargando.set(false);
    }
  }

  /**
   * Vuelve a la pantalla anterior tal como estaba (filtros, area abierta,
   * busqueda): es un "atras" real, no una navegacion nueva a /reportes.
   * Si la ficha se abrio directo por URL no hay adonde volver: va a la lista.
   */
  volver(): void {
    if (window.history.length > 1) this.location.back();
    else void this.router.navigate(['/reportes']);
  }

  recargar(): void {
    const e = this.emp();
    if (e) void this.cargar(e.empleadoId);
  }

  abrirEditar(dia: DiaReporteDto): void {
    this.editFecha.set(dia.fecha);
    this.editEsperados.set(dia.asignaciones.map((a) => ({ rol: a.rol, esperado: a.esperado })));
    this.editarVisible.set(true);
  }

  /** La hoja para imprimir, en su propia página (la ficha de V1 con membrete y firmas). */
  imprimir(): void {
    const e = this.emp();
    if (!e) return;
    void this.router.navigate(['/reportes/empleado', e.empleadoId, 'imprimir'], { queryParams: { desde: this.desde(), hasta: this.hasta() } });
  }

  /** Las flechas del mes: se vuelve a cargar y la URL recuerda el período. */
  async cambiarRango(r: { desde: string; hasta: string }): Promise<void> {
    this.desde.set(r.desde);
    this.hasta.set(r.hasta);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { desde: r.desde, hasta: r.hasta }, queryParamsHandling: 'merge', replaceUrl: true });
    const e = this.emp();
    if (e) await this.cargar(e.empleadoId);
  }
}

/** La fecha local, no la UTC (de noche cambiaría de día antes de tiempo). */
function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function primerDiaDelMes(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
