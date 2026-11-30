import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService, type EmpleadoReporteDto, type HojaFirmaDto } from '../../core/api.service';
import { FichaEmpleado } from './ficha-empleado';
import { bonito } from '../empleados/persona-modelo';

/**
 * Impresion masiva (ADR-091): la ficha de cada persona de las areas elegidas, apilada para
 * imprimir o guardar como PDF (equivalente a /reporte/imprimir de V1). Cada ficha va como la
 * hoja de una persona: oficio, membrete de RR.HH. y las firmas del trabajador, del jefe de
 * area y de Recursos Humanos.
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
  readonly impreso = new Date().toLocaleDateString('es-BO');
  /** La hoja para firmar que se imprime (ADR-133); null = las areas elegidas en Reportes. */
  readonly hoja = signal<Omit<HojaFirmaDto, 'personas'> | null>(null);

  async ngOnInit(): Promise<void> {
    const qp = this.route.snapshot.queryParamMap;
    this.desde.set(qp.get('desde') ?? '');
    this.hasta.set(qp.get('hasta') ?? '');

    // areaIds vacio = todas las areas; 'none' = los que no tienen area.
    const areaIds = (qp.get('areaIds') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const clave = qp.get('hoja');
    if (clave) {
      try {
        const r = await this.api.get<{ hoja: Omit<HojaFirmaDto, 'personas'>; empleados: EmpleadoReporteDto[] }>(
          `/reportes/firmas/${encodeURIComponent(clave)}`,
          { desde: this.desde(), hasta: this.hasta() },
        );
        this.hoja.set(r.hoja);
        this.empleados.set([...r.empleados].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
      } finally {
        this.cargando.set(false);
      }
      return;
    }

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

  nombre(n: string): string {
    return bonito(n);
  }

  fecha(iso: string): string {
    return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
  }

  imprimir(): void {
    window.print();
  }
}
