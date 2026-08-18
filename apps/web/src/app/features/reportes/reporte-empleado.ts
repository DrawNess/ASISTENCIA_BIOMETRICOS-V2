import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { EditarMarcas } from './editar-marcas';

/** Un mes del periodo, con sus dias (el reporte de V1 va mes por mes). */
interface MesReporte {
  label: string;
  dias: DiaReporteDto[];
}

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/**
 * Perfil de asistencia de un empleado: cabecera con los totales del periodo
 * (incluye observaciones) y el detalle dia por dia, mes por mes. Estilo V1.
 */
@Component({
  selector: 'app-reporte-empleado',
  imports: [DatePipe, DecimalPipe, ButtonModule, TagModule, EditarMarcas],
  templateUrl: './reporte-empleado.html',
})
export class ReporteEmpleado implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly emp = signal<EmpleadoReporteDto | null>(null);
  readonly cargando = signal(true);
  readonly desde = signal('');
  readonly hasta = signal('');

  /** Dias agrupados por mes, saltando los que no aportan nada. */
  readonly meses = computed<MesReporte[]>(() => {
    const e = this.emp();
    if (!e) return [];
    const mapa = new Map<string, MesReporte>();
    for (const d of e.dias) {
      if (!d.laborable && d.nMarcas === 0 && !d.feriadoNombre && !d.permiso) continue;
      const clave = d.fecha.slice(0, 7);
      let m = mapa.get(clave);
      if (!m) {
        const [anio = '', mes = ''] = clave.split('-');
        m = { label: `${MESES[Number(mes) - 1] ?? clave} ${anio}`, dias: [] };
        mapa.set(clave, m);
      }
      m.dias.push(d);
    }
    return [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, m]) => m);
  });

  readonly puedeEditar = computed(() => {
    const u = this.auth.usuario();
    return u?.rol === 'admin' || (u?.rol === 'rrhh' && u.canEditMarks);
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

  volver(): void {
    void this.router.navigate(['/reportes']);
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

  asignacion(dia: DiaReporteDto, rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? '';
  }

  esperado(dia: DiaReporteDto, rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.esperado?.slice(0, 5) ?? '';
  }

  /** 0=domingo .. 6=sabado, para pintar la fila como en V1. */
  diaSemana(fecha: string): number {
    return new Date(`${fecha}T12:00:00`).getDay();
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
