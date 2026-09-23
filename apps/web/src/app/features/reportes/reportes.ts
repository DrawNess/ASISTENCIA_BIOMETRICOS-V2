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
import { ChartModule } from 'primeng/chart';
import { ApiService, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';

interface EquipoOpcion {
  id: number;
  nombre: string;
}

/** Columnas por las que se ordena la tabla de personas. */
type OrdenCol = 'nombre' | 'faltas' | 'dias' | 'retraso' | 'saleAntes' | 'horas';

interface Totales {
  empleados: number;
  faltas: number;
  retrasoMin: number;
  saleAntesMin: number;
  horas: number;
  revisar: number;
  diasLaborables: number;
  diasConMarca: number;
}

/** Como le fue a un grupo de dias laborables: lo que pinta el donut y las barras. */
interface Distribucion {
  puntual: number;
  retraso: number;
  falta: number;
  revisar: number;
  permiso: number;
}

/** Una tarjeta del tablero: un area con su gente y sus numeros. */
interface TarjetaArea {
  nombre: string;
  color: string | null;
  empleados: EmpleadoReporteDto[];
  totales: Totales;
  /** Porcentaje de dias laborables con marca. */
  asistencia: number;
  distribucion: Distribucion;
}

/**
 * Tablero por area. Se lee de arriba hacia abajo: el periodo, dos graficos
 * que responden "como fue el mes" y las areas como tarjetas ordenadas de
 * peor a mejor. La tabla de personas aparece al abrir una tarjeta, una a la
 * vez. La ficha diaria de cada persona sigue siendo la misma de siempre.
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
    ChartModule,
  ],
  templateUrl: './reportes.html',
})
export class Reportes implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly equipos = signal<EquipoOpcion[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly generado = signal(false);
  readonly descargando = signal(false);

  // ---- Filtros: se aplican solos al cambiar, sin boton "Aplicar" ----
  readonly rango = signal<Date[]>([primerDiaDelMes(), new Date()]);
  readonly sucursalId = signal<number | null>(null);
  readonly dispositivoId = signal<number | null>(null);
  readonly busqueda = signal('');
  private timerBusqueda: ReturnType<typeof setTimeout> | null = null;

  /** El area cuya tabla de personas esta abierta (una a la vez). */
  readonly areaAbierta = signal<string | null>(null);
  readonly orden = signal<OrdenCol>('faltas');
  readonly ordenDesc = signal(true);

  readonly totalEmpleados = computed(() => this.empleados().length);
  readonly totales = computed(() => sumar(this.empleados()));

  /** Con texto en el buscador se muestra la lista plana, no las tarjetas. */
  readonly buscando = computed(() => this.busqueda().trim().length > 0);

  /** Como fue el periodo, en dias laborables: lo que pinta el donut. */
  readonly distribucion = computed(() => distribuir(this.empleados()));
  readonly totalDias = computed(() => {
    const d = this.distribucion();
    return d.puntual + d.retraso + d.falta + d.revisar + d.permiso;
  });

  readonly datosDonut = computed(() => {
    const d = this.distribucion();
    return {
      labels: ['Puntual', 'Con retraso', 'Falta', 'A revisar', 'Con permiso'],
      datasets: [
        {
          data: [d.puntual, d.retraso, d.falta, d.revisar, d.permiso],
          backgroundColor: [this.color(3), this.color(5), this.color(8), this.color(4), this.color(2)],
          borderWidth: 0,
        },
      ],
    };
  });

  /** Faltas por dia del periodo; los sabados van en un rojo mas oscuro. */
  readonly faltasPorDia = computed(() => {
    const porFecha = new Map<string, number>();
    for (const e of this.empleados()) {
      for (const dia of e.dias) {
        if (!dia.laborable) continue;
        if (!porFecha.has(dia.fecha)) porFecha.set(dia.fecha, 0);
        if (dia.nMarcas === 0 && !dia.permiso) porFecha.set(dia.fecha, porFecha.get(dia.fecha)! + 1);
      }
    }
    return [...porFecha.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([fecha, faltas]) => ({
        fecha,
        dia: Number(fecha.slice(8, 10)),
        faltas,
        sabado: new Date(`${fecha}T00:00:00`).getDay() === 6,
      }));
  });

  readonly datosBarras = computed(() => {
    const dias = this.faltasPorDia();
    return {
      labels: dias.map((d) => String(d.dia)),
      datasets: [
        {
          label: 'Faltas',
          data: dias.map((d) => d.faltas),
          backgroundColor: dias.map((d) => (d.sabado ? '#b34343' : this.color(8))),
          borderRadius: 3,
          maxBarThickness: 22,
        },
      ],
    };
  });

  readonly opcionesDonut = {
    plugins: { legend: { display: false } },
    cutout: '68%',
    aspectRatio: 1,
  };
  readonly opcionesBarras = {
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: (items: Array<{ dataIndex: number }>) => {
            const d = this.faltasPorDia()[items[0]?.dataIndex ?? 0];
            return d ? etiquetaFecha(d.fecha) : '';
          },
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 10 } } },
      y: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } }, grid: { color: '#eef1f5' } },
    },
    maintainAspectRatio: false,
  };

  /** Las areas como tarjetas, de peor a mejor asistencia. */
  readonly tarjetas = computed<TarjetaArea[]>(() => {
    const mapa = new Map<string, EmpleadoReporteDto[]>();
    const colores = new Map<string, string | null>();
    for (const e of this.empleados()) {
      const nombre = e.area ?? 'Sin area';
      if (!mapa.has(nombre)) {
        mapa.set(nombre, []);
        colores.set(nombre, e.areaColor);
      }
      mapa.get(nombre)!.push(e);
    }
    const lista: TarjetaArea[] = [...mapa.entries()].map(([nombre, empleados]) => {
      const totales = sumar(empleados);
      return {
        nombre,
        color: colores.get(nombre) ?? null,
        empleados,
        totales,
        asistencia: totales.diasLaborables
          ? Math.round((100 * totales.diasConMarca) / totales.diasLaborables)
          : 100,
        distribucion: distribuir(empleados),
      };
    });
    // Lo que esta peor, primero: menor asistencia y, a igual asistencia, mas faltas.
    return lista.sort(
      (a, b) => a.asistencia - b.asistencia || b.totales.faltas - a.totales.faltas,
    );
  });

  readonly areaActiva = computed(
    () => this.tarjetas().find((t) => t.nombre === this.areaAbierta()) ?? null,
  );

  /** Personas de la tabla visible (area abierta o resultado de busqueda), ordenadas. */
  readonly personas = computed(() => {
    const base = this.buscando() ? this.empleados() : (this.areaActiva()?.empleados ?? []);
    const col = this.orden();
    const signo = this.ordenDesc() ? -1 : 1;
    return [...base].sort((a, b) => {
      const va = valor(a, col);
      const vb = valor(b, col);
      return signo * (va > vb ? 1 : va < vb ? -1 : 0);
    });
  });

  readonly totalesVisibles = computed(() => sumar(this.personas()));

  // ---- Imprimir por area (el modal de V1, tal cual) ----

  readonly modalImprimir = signal(false);
  readonly areasElegidas = signal<Set<string>>(new Set());
  readonly areasDisponibles = computed(() => this.tarjetas().map((t) => t.nombre));

  async ngOnInit(): Promise<void> {
    const [sucursales, equipos] = await Promise.all([
      this.api.get<SucursalDto[]>('/sucursales'),
      this.api.get<EquipoOpcion[]>('/dispositivos/catalogo'),
    ]);
    this.sucursales.set(sucursales);
    this.equipos.set(equipos);

    // Todo lo que se eligio vive en la URL: al volver de una ficha (o con el
    // boton atras del navegador) la pantalla se arma igual que se dejo.
    const qp = this.route.snapshot.queryParamMap;
    const desde = fechaLocal(qp.get('desde'));
    const hasta = fechaLocal(qp.get('hasta'));
    if (desde && hasta) this.rango.set([desde, hasta]);
    const sucursalId = Number(qp.get('sucursalId'));
    if (sucursalId) this.sucursalId.set(sucursalId);
    const dispositivoId = Number(qp.get('dispositivoId'));
    if (dispositivoId) this.dispositivoId.set(dispositivoId);
    this.busqueda.set(qp.get('q') ?? '');
    const area = qp.get('area');
    if (area) this.areaAbierta.set(area);
    // Si venimos del dashboard (click en una sucursal), prefiltrar por su codigo
    const codigo = qp.get('sucursal');
    if (codigo) {
      const s = sucursales.find((x) => x.codigo === codigo);
      if (s) this.sucursalId.set(s.id);
    }

    await this.generar();
    // Al volver a un area abierta, la tabla queda a la vista, no arriba del todo.
    if (this.areaAbierta()) {
      requestAnimationFrame(() =>
        document.getElementById('panel-personas')?.scrollIntoView({ block: 'start' }),
      );
    }
  }

  /**
   * Escribe filtros y area abierta en la URL sin sumar entradas al historial:
   * la pagina de reportes es una sola entrada, siempre con su ultimo estado.
   */
  private sincronizarUrl(): void {
    const f = this.filtros();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        desde: f['desde'] ?? null,
        hasta: f['hasta'] ?? null,
        sucursalId: f['sucursalId'] ?? null,
        dispositivoId: f['dispositivoId'] ?? null,
        q: f['q'] ?? null,
        area: this.areaAbierta() ?? null,
        // el codigo del dashboard ya se tradujo a sucursalId
        sucursal: null,
      },
      replaceUrl: true,
    });
  }

  // ---- Periodo ----

  esteMes(): void {
    this.rango.set([primerDiaDelMes(), new Date()]);
    void this.generar();
  }

  mesPasado(): void {
    const hoy = new Date();
    const primero = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    const ultimo = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
    this.rango.set([primero, ultimo]);
    void this.generar();
  }

  /** Cual de los atajos coincide con el rango elegido, para marcarlo. */
  readonly atajo = computed<'mes' | 'anterior' | null>(() => {
    const [d, h] = this.rango();
    if (!d || !h) return null;
    const hoy = new Date();
    if (mismoDia(d, primerDiaDelMes()) && mismoDia(h, hoy)) return 'mes';
    const primero = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    const ultimo = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
    if (mismoDia(d, primero) && mismoDia(h, ultimo)) return 'anterior';
    return null;
  });

  cambiarRango(r: Date[] | null): void {
    this.rango.set(r ?? []);
    // El picker emite con el segundo extremo en null mientras se elige.
    if (r?.[0] && r?.[1]) void this.generar();
  }

  elegirSucursal(id: number | null): void {
    this.sucursalId.set(id);
    void this.generar();
  }

  cambiarEquipo(id: number | null): void {
    this.dispositivoId.set(id);
    void this.generar();
  }

  /** Busca al dejar de escribir; Enter busca al toque. */
  escribirBusqueda(texto: string): void {
    this.busqueda.set(texto);
    if (this.timerBusqueda) clearTimeout(this.timerBusqueda);
    this.timerBusqueda = setTimeout(() => void this.generar(), 350);
  }

  buscarAhora(): void {
    if (this.timerBusqueda) clearTimeout(this.timerBusqueda);
    void this.generar();
  }

  limpiarBusqueda(): void {
    this.busqueda.set('');
    void this.generar();
  }

  // ---- Tarjetas y tabla ----

  alternarArea(nombre: string): void {
    this.areaAbierta.set(this.areaAbierta() === nombre ? null : nombre);
    this.sincronizarUrl();
  }

  cerrarArea(): void {
    this.areaAbierta.set(null);
    this.sincronizarUrl();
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

  iniciales(nombre: string): string {
    const partes = nombre.split(/[\s.]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  /** Ancho (%) de cada tramo de la barra apilada de una tarjeta. */
  tramo(d: Distribucion, clave: keyof Distribucion): number {
    const total = d.puntual + d.retraso + d.falta + d.revisar + d.permiso;
    return total ? (100 * d[clave]) / total : 0;
  }

  porcentaje(parte: number): number {
    const total = this.totalDias();
    return total ? Math.round((100 * parte) / total) : 0;
  }

  /** Abre el perfil del empleado conservando el periodo elegido. */
  abrirPerfil(emp: EmpleadoReporteDto): void {
    const [desde, hasta] = this.rango();
    void this.router.navigate(['/reportes/empleado', emp.empleadoId], {
      queryParams: { desde: desde ? iso(desde) : undefined, hasta: hasta ? iso(hasta) : undefined },
    });
  }

  // ---- Imprimir ----

  abrirImprimir(): void {
    this.areasElegidas.set(new Set(this.areasDisponibles()));
    this.modalImprimir.set(true);
  }

  alternarAreaImpresion(nombre: string): void {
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
    return this.tarjetas()
      .filter((t) => sel.has(t.nombre))
      .reduce((n, t) => n + t.empleados.length, 0);
  }

  /** Las fichas de una sola area, desde el panel abierto. */
  imprimirArea(nombre: string): void {
    this.areasElegidas.set(new Set([nombre]));
    this.generarPdf();
  }

  /** Abre la vista de impresion en otra pestania (V1 usaba target=_blank). */
  generarPdf(): void {
    const sel = [...this.areasElegidas()];
    if (sel.length === 0) return;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(this.filtros())) {
      if (v !== undefined) params.set(k, String(v));
    }
    if (sel.length < this.areasDisponibles().length) {
      params.set('areaIds', sel.map((a) => (a === 'Sin area' ? 'none' : a)).join(','));
    }
    this.modalImprimir.set(false);
    window.open(`/reportes/imprimir?${params.toString()}`, '_blank');
  }

  private filtros(): Record<string, string | number | undefined> {
    const [desde, hasta] = this.rango();
    return {
      desde: desde ? iso(desde) : undefined,
      hasta: hasta ? iso(hasta) : undefined,
      sucursalId: this.sucursalId() ?? undefined,
      dispositivoId: this.dispositivoId() ?? undefined,
      q: this.busqueda().trim() || undefined,
    };
  }

  async generar(): Promise<void> {
    const [desde, hasta] = this.rango();
    if (!desde || !hasta) return;
    this.cargando.set(true);
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', this.filtros());
      this.empleados.set(r.empleados);
      this.generado.set(true);
      // Si el area abierta ya no esta en el resultado, se cierra sola.
      if (this.areaAbierta() && !r.empleados.some((e) => (e.area ?? 'Sin area') === this.areaAbierta())) {
        this.areaAbierta.set(null);
      }
      this.sincronizarUrl();
    } finally {
      this.cargando.set(false);
    }
  }

  async descargarExcel(): Promise<void> {
    const [desde, hasta] = this.rango();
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

  /** Color de la paleta chart (docs/05 § 1), leido del tema para que Chart.js lo use. */
  private color(n: number): string {
    const v = getComputedStyle(document.documentElement).getPropertyValue(`--color-chart-${n}`);
    return v.trim() || '#004ab1';
  }
}

function valor(e: EmpleadoReporteDto, col: OrdenCol): string | number {
  switch (col) {
    case 'faltas':
      return e.resumen.faltas;
    case 'dias':
      return e.resumen.diasConMarca;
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
      diasLaborables: t.diasLaborables + e.resumen.diasLaborables,
      diasConMarca: t.diasConMarca + e.resumen.diasConMarca,
    }),
    {
      empleados: 0,
      faltas: 0,
      retrasoMin: 0,
      saleAntesMin: 0,
      horas: 0,
      revisar: 0,
      diasLaborables: 0,
      diasConMarca: 0,
    },
  );
}

/**
 * Clasifica cada dia laborable (o con permiso) de la lista. El mismo criterio
 * que usa el timesheet para pintar sus celdas, para que los dos cuenten igual.
 */
function distribuir(lista: EmpleadoReporteDto[]): Distribucion {
  const d: Distribucion = { puntual: 0, retraso: 0, falta: 0, revisar: 0, permiso: 0 };
  for (const e of lista) {
    for (const dia of e.dias) {
      if (dia.permiso) d.permiso++;
      else if (!dia.laborable) continue;
      else if (dia.revisar) d.revisar++;
      else if (dia.nMarcas === 0) d.falta++;
      else if (dia.retrasoMin > 0) d.retraso++;
      else d.puntual++;
    }
  }
  return d;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "2026-09-01" -> Date local, sin el corrimiento de un dia que da new Date(iso). */
function fechaLocal(iso: string | null): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a!, m! - 1, d!);
}

function mismoDia(a: Date, b: Date): boolean {
  return iso(a) === iso(b);
}

function etiquetaFecha(fecha: string): string {
  const dias = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];
  const d = new Date(`${fecha}T00:00:00`);
  return `${dias[d.getDay()]} ${d.getDate()}`;
}

function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}
