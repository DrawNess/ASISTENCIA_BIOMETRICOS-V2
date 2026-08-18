import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { ApiService, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';

interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
}

interface EquipoOpcion {
  id: number;
  nombre: string;
}

/** Columnas por las que se puede ordenar la lista. */
type OrdenCol = 'nombre' | 'faltas' | 'retraso' | 'saleAntes' | 'horas';

interface Totales {
  empleados: number;
  faltas: number;
  retrasoMin: number;
  saleAntesMin: number;
  horas: number;
  revisar: number;
}

/** Un bloque de la lista: un area con su gente (como el reporte de V1). */
interface GrupoArea {
  nombre: string;
  color: string | null;
  empleados: EmpleadoReporteDto[];
}

/**
 * Lista resumen del periodo, agrupada por area (estilo V1).
 * El detalle dia por dia vive en el perfil de cada empleado, para no
 * arrastrar un scroll infinito cuando hay muchos empleados.
 */
@Component({
  selector: 'app-reportes',
  imports: [
    FormsModule,
    DecimalPipe,
    ButtonModule,
    SelectModule,
    DatePickerModule,
    InputTextModule,
    CheckboxModule,
    DialogModule,
  ],
  templateUrl: './reportes.html',
})
export class Reportes implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly areas = signal<AreaDto[]>([]);
  readonly equipos = signal<EquipoOpcion[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly generado = signal(false);
  readonly descargando = signal(false);
  readonly orden = signal<OrdenCol>('nombre');
  readonly ordenDesc = signal(false);

  rango: Date[] = [primerDiaDelMes(), new Date()];
  sucursalId: number | null = null;
  areaId: number | null = null;
  dispositivoId: number | null = null;
  busqueda = '';
  soloRetrasos = false;

  /** Empleados agrupados por area, con el orden de columna elegido. */
  readonly grupos = computed<GrupoArea[]>(() => {
    const mapa = new Map<string, GrupoArea>();
    for (const e of this.empleados()) {
      const nombre = e.area ?? 'Sin area';
      let g = mapa.get(nombre);
      if (!g) {
        g = { nombre, color: e.areaColor, empleados: [] };
        mapa.set(nombre, g);
      }
      g.empleados.push(e);
    }
    const col = this.orden();
    const signo = this.ordenDesc() ? -1 : 1;
    for (const g of mapa.values()) {
      g.empleados.sort((a, b) => signo * (valor(a, col) > valor(b, col) ? 1 : valor(a, col) < valor(b, col) ? -1 : 0));
    }
    return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  readonly totalEmpleados = computed(() => this.empleados().length);

  /** Totales del periodo (cabecera) y por area (pie de cada tabla). */
  readonly totales = computed(() => sumar(this.empleados()));

  totalesDe(lista: EmpleadoReporteDto[]): Totales {
    return sumar(lista);
  }

  // ---- Imprimir todos (PDF) por areas, como en V1 ----

  readonly modalImprimir = signal(false);
  /** Areas tildadas en el modal (por nombre; 'none' = sin area). */
  readonly areasElegidas = signal<Set<string>>(new Set());

  /** Areas presentes en el resultado actual, para elegir cuales imprimir. */
  readonly areasDisponibles = computed(() => this.grupos().map((g) => g.nombre));

  abrirImprimir(): void {
    // Por defecto, todas las que se estan viendo.
    this.areasElegidas.set(new Set(this.areasDisponibles()));
    this.modalImprimir.set(true);
  }

  alternarArea(nombre: string): void {
    this.areasElegidas.update((s) => {
      const n = new Set(s);
      if (n.has(nombre)) n.delete(nombre);
      else n.add(nombre);
      return n;
    });
  }

  todasLasAreas(marcar: boolean): void {
    this.areasElegidas.set(marcar ? new Set(this.areasDisponibles()) : new Set());
  }

  empleadosElegidos(): number {
    const sel = this.areasElegidas();
    return this.grupos()
      .filter((g) => sel.has(g.nombre))
      .reduce((n, g) => n + g.empleados.length, 0);
  }

  /** Abre la vista de impresion en otra pestania (V1 usaba target=_blank). */
  generarPdf(): void {
    const sel = [...this.areasElegidas()];
    if (sel.length === 0) return;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(this.filtros())) {
      if (v !== undefined) params.set(k, String(v));
    }
    // Si estan todas, no hace falta filtrar por area en la vista.
    if (sel.length < this.areasDisponibles().length) {
      params.set('areaIds', sel.map((a) => (a === 'Sin area' ? 'none' : a)).join(','));
    }
    this.modalImprimir.set(false);
    window.open(`/reportes/imprimir?${params.toString()}`, '_blank');
  }

  ordenarPor(col: OrdenCol): void {
    if (this.orden() === col) this.ordenDesc.update((v) => !v);
    else {
      this.orden.set(col);
      // Los numericos arrancan de mayor a menor: lo que importa esta arriba.
      this.ordenDesc.set(col !== 'nombre');
    }
  }

  flecha(col: OrdenCol): string {
    if (this.orden() !== col) return '';
    return this.ordenDesc() ? '▼' : '▲';
  }

  async ngOnInit(): Promise<void> {
    const [sucursales, areas, equipos] = await Promise.all([
      this.api.get<SucursalDto[]>('/sucursales'),
      this.api.get<AreaDto[]>('/areas'),
      this.api.get<EquipoOpcion[]>('/dispositivos/catalogo'),
    ]);
    this.sucursales.set(sucursales);
    this.areas.set(areas);
    this.equipos.set(equipos);
    // Si venimos del dashboard (click en una sucursal), prefiltrar por su codigo
    const codigo = this.route.snapshot.queryParamMap.get('sucursal');
    if (codigo) {
      const s = sucursales.find((x) => x.codigo === codigo);
      if (s) this.sucursalId = s.id;
    }
    await this.generar();
  }

  private filtros(): Record<string, string | number | undefined> {
    const [desde, hasta] = this.rango;
    return {
      desde: desde ? iso(desde) : undefined,
      hasta: hasta ? iso(hasta) : undefined,
      sucursalId: this.sucursalId ?? undefined,
      areaId: this.areaId ?? undefined,
      dispositivoId: this.dispositivoId ?? undefined,
      q: this.busqueda.trim() || undefined,
      soloRetrasos: this.soloRetrasos ? '1' : undefined,
    };
  }

  async generar(): Promise<void> {
    const [desde, hasta] = this.rango;
    if (!desde || !hasta) return;
    this.cargando.set(true);
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', this.filtros());
      this.empleados.set(r.empleados);
      this.generado.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Abre el perfil del empleado conservando el periodo elegido. */
  abrirPerfil(emp: EmpleadoReporteDto): void {
    const [desde, hasta] = this.rango;
    void this.router.navigate(['/reportes/empleado', emp.empleadoId], {
      queryParams: { desde: desde ? iso(desde) : undefined, hasta: hasta ? iso(hasta) : undefined },
    });
  }

  async descargarExcel(): Promise<void> {
    const [desde, hasta] = this.rango;
    if (!desde || !hasta || this.descargando()) return;
    this.descargando.set(true);
    try {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(this.filtros())) {
        if (v !== undefined) params.set(k, String(v));
      }
      const res = await fetch(`/api/v1/reportes/excel?${params.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('descarga');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `asistencia_${iso(desde)}_${iso(hasta)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo generar el Excel' });
    } finally {
      this.descargando.set(false);
    }
  }
}

function valor(e: EmpleadoReporteDto, col: OrdenCol): string | number {
  switch (col) {
    case 'faltas':
      return e.resumen.faltas;
    case 'retraso':
      return e.resumen.retrasoMinutos;
    case 'saleAntes':
      return e.resumen.salidaTempranoMinutos;
    case 'horas':
      return e.resumen.horasTrabajadas;
    default:
      return e.nombre.toLowerCase();
  }
}

function sumar(lista: EmpleadoReporteDto[]): Totales {
  return lista.reduce<Totales>(
    (t, e) => ({
      empleados: t.empleados + 1,
      faltas: t.faltas + e.resumen.faltas,
      retrasoMin: t.retrasoMin + e.resumen.retrasoMinutos,
      saleAntesMin: t.saleAntesMin + e.resumen.salidaTempranoMinutos,
      horas: t.horas + e.resumen.horasTrabajadas,
      revisar: t.revisar + e.resumen.diasRevisar,
    }),
    { empleados: 0, faltas: 0, retrasoMin: 0, saleAntesMin: 0, horas: 0, revisar: 0 },
  );
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}
