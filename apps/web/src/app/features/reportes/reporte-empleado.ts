import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { EditarMarcas } from './editar-marcas';
import { FichaEmpleado } from './ficha-empleado';

/** Perfil de asistencia de un empleado: su ficha del periodo (estilo V1). */
@Component({
  selector: 'app-reporte-empleado',
  imports: [ButtonModule, EditarMarcas, FichaEmpleado],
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

  readonly puedeEditar = computed(() => {
    const u = this.auth.usuario();
    return u?.rol === 'admin' || (u?.rol === 'rrhh' && u.canEditMarks);
  });
  /** Editar datos del empleado (observaciones): rrhh y admin. */
  readonly puedeEditarDatos = computed(() => {
    const rol = this.auth.usuario()?.rol;
    return rol === 'admin' || rol === 'rrhh';
  });
  readonly editarVisible = signal(false);
  readonly editFecha = signal('');
  readonly editEsperados = signal<Array<{ rol: string; esperado: string }>>([]);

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

  imprimir(): void {
    window.print();
  }
}

function hoy(): string {
  return new Date().toISOString().slice(0, 10);
}

function primerDiaDelMes(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
