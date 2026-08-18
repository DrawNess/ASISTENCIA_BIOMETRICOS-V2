import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService, type EmpleadoReporteDto } from '../../core/api.service';
import { FichaEmpleado } from './ficha-empleado';

/**
 * Impresion masiva: la ficha de cada empleado de las areas elegidas, apilada
 * para imprimir o guardar como PDF (equivalente a /reporte/imprimir de V1).
 */
@Component({
  selector: 'app-reporte-imprimir',
  imports: [ButtonModule, FichaEmpleado],
  templateUrl: './reporte-imprimir.html',
})
export class ReporteImprimir implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(true);
  readonly desde = signal('');
  readonly hasta = signal('');

  async ngOnInit(): Promise<void> {
    const qp = this.route.snapshot.queryParamMap;
    this.desde.set(qp.get('desde') ?? '');
    this.hasta.set(qp.get('hasta') ?? '');

    // areaIds vacio = todas las areas; 'none' = los que no tienen area.
    const areaIds = (qp.get('areaIds') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const base: Record<string, string | number | undefined> = {
      desde: this.desde(),
      hasta: this.hasta(),
      sucursalId: qp.get('sucursalId') ?? undefined,
      dispositivoId: qp.get('dispositivoId') ?? undefined,
      q: qp.get('q') ?? undefined,
      soloRetrasos: qp.get('soloRetrasos') ?? undefined,
    };

    try {
      // Una sola consulta y filtrado local: el backend filtra por un area a la vez.
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', base);
      const seleccion = new Set(areaIds);
      const lista = seleccion.size
        ? r.empleados.filter((e) => seleccion.has(e.area ?? 'none'))
        : r.empleados;
      this.empleados.set(lista);
    } finally {
      this.cargando.set(false);
    }
  }

  imprimir(): void {
    window.print();
  }
}
