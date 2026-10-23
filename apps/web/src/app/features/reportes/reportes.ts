import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { ApiService, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';
import { Avatar } from '../../core/avatar';
import { horasTexto, hoyIso, pct, resumir, type ResumenFila } from '../timesheet/timesheet-datos';

interface EquipoOpcion {
  id: number;
  nombre: string;
}

/** Columnas por las que se ordena la tabla de personas. */
type OrdenCol = 'nombre' | 'puntualidad' | 'faltas' | 'dias' | 'retraso' | 'saleAntes' | 'horas';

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

/** Como le fue a un grupo de dias laborables: la barra apilada de cada area. */
interface Distribucion {
  puntual: number;
  retraso: number;
  falta: number;
  revisar: number;
  permiso: number;
}

/** Una persona con su resumen del periodo (los mismos numeros que el Timesheet). */
interface FilaRep {
  emp: EmpleadoReporteDto;
  r: ResumenFila;
  puntualidad: number;
}

/** Una tarjeta de la columna de areas: el area con su gente y sus numeros. */
interface TarjetaArea {
  nombre: string;
  color: string | null;
  filas: FilaRep[];
  totales: Totales;
  /** Porcentaje de dias laborables con marca. */
  asistencia: number;
  /** Porcentaje de dias laborables puntuales (semaforo del grafico 1). */
  puntualidad: number;
  distribucion: Distribucion;
}

interface PuntoTendencia {
  dia: number;
  pct: number;
}

/**
 * Reporte de asistencia (ADR-090): a toda la pantalla, con el estilo del Timesheet. Arriba
 * tres graficos para leer el desempeno de un vistazo (puntualidad por area con semaforo, la
 * tendencia del periodo contra el mes pasado, y quien destaca y quien preocupa). Abajo, las
 * areas como columna a la izquierda (de peor a mejor asistencia; tocar una filtra) y a la
 * derecha toda la gente, agrupada por area, con foto, cargo y sus numeros. Cada persona lleva
 * a su ficha. Imprimir por area y el Excel siguen igual.
 */
@Component({
  selector: 'app-reportes',
  imports: [FormsModule, ButtonModule, SelectModule, DatePickerModule, InputTextModule, CheckboxModule, DialogModule, Avatar],
  // Los estilos (reportes.css) cuelgan de .rp-v2 y se cargan desde styles.css (presupuesto por componente).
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
  /** El mismo periodo un mes atras, para la tendencia (grafico 2). */
  readonly empleadosPrev = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly generado = signal(false);
  readonly descargando = signal(false);
  readonly hoy = hoyIso();

  // ---- Filtros: se aplican solos al cambiar, sin boton "Aplicar" ----
  readonly rango = signal<Date[]>([primerDiaDelMes(), new Date()]);
  readonly sucursalId = signal<number | null>(null);
  readonly dispositivoId = signal<number | null>(null);
  readonly busqueda = signal('');
  private timerBusqueda: ReturnType<typeof setTimeout> | null = null;

  /** El area elegida en la columna: la tabla se queda solo con ella. */
  readonly areaAbierta = signal<string | null>(null);
  readonly orden = signal<OrdenCol>('faltas');
  readonly ordenDesc = signal(true);

  readonly totalEmpleados = computed(() => this.empleados().length);
  readonly buscando = computed(() => this.busqueda().trim().length > 0);
  readonly horas = horasTexto;

  /** Cada persona con su resumen del periodo, calculado con los mismos dias que el Timesheet. */
  private readonly filas = computed<FilaRep[]>(() =>
    this.empleados().map((emp) => {
      const r = resumir(emp.dias, this.hoy);
      return { emp, r, puntualidad: pct(r.puntual, r.laborables) };
    }),
  );

  /** Las areas, de peor a mejor asistencia. */
  readonly tarjetas = computed<TarjetaArea[]>(() => {
    const mapa = new Map<string, FilaRep[]>();
    const colores = new Map<string, string | null>();
    for (const f of this.filas()) {
      const nombre = f.emp.area ?? 'Sin área';
      if (!mapa.has(nombre)) {
        mapa.set(nombre, []);
        colores.set(nombre, f.emp.areaColor);
      }
      mapa.get(nombre)!.push(f);
    }
    const lista: TarjetaArea[] = [...mapa.entries()].map(([nombre, filas]) => {
      const totales = sumar(filas.map((f) => f.emp));
      const puntual = filas.reduce((s, f) => s + f.r.puntual, 0);
      const lab = filas.reduce((s, f) => s + f.r.laborables, 0);
      return {
        nombre,
        color: colores.get(nombre) ?? null,
        filas,
        totales,
        asistencia: totales.diasLaborables ? Math.round((100 * totales.diasConMarca) / totales.diasLaborables) : 100,
        puntualidad: pct(puntual, lab),
        distribucion: distribuir(filas.map((f) => f.emp)),
      };
    });
    // Lo que esta peor, primero: menor asistencia y, a igual asistencia, mas faltas.
    return lista.sort((a, b) => a.asistencia - b.asistencia || b.totales.faltas - a.totales.faltas);
  });

  readonly areaActiva = computed(() => this.tarjetas().find((t) => t.nombre === this.areaAbierta()) ?? null);

  /** La tabla: todas las areas (o la elegida), cada una con su gente ordenada por la columna activa. */
  readonly grupos = computed(() => {
    const col = this.orden();
    const signo = this.ordenDesc() ? -1 : 1;
    return this.tarjetas()
      .filter((t) => !this.areaAbierta() || t.nombre === this.areaAbierta())
      .map((t) => ({
        ...t,
        filas: [...t.filas].sort((a, b) => {
          const va = valor(a, col);
          const vb = valor(b, col);
          return signo * (va > vb ? 1 : va < vb ? -1 : 0);
        }),
      }));
  });

  readonly totalesVisibles = computed(() => sumar(this.grupos().flatMap((g) => g.filas.map((f) => f.emp))));
  readonly personasVisibles = computed(() => this.grupos().reduce((n, g) => n + g.filas.length, 0));
  readonly diasHabiles = computed(() => Math.max(0, ...this.filas().map((f) => f.r.laborables)));
  readonly puntualidadGeneral = computed(() => {
    const filas = this.filas();
    return pct(
      filas.reduce((s, f) => s + f.r.puntual, 0),
      filas.reduce((s, f) => s + f.r.laborables, 0),
    );
  });

  // ---- Grafico 1: puntualidad por area, con semaforo, de mejor a peor ----
  readonly puntualidadAreas = computed(() => [...this.tarjetas()].sort((a, b) => b.puntualidad - a.puntualidad));

  tono(p: number): string {
    return p >= 70 ? 'bien' : p >= 50 ? 'atencion' : 'mal';
  }

  // ---- Grafico 2: la puntualidad de cada dia, contra el mismo periodo del mes pasado ----
  readonly tendencia = computed(() => {
    const actual = serieDiaria(this.empleados(), this.hoy);
    const anterior = serieDiaria(this.empleadosPrev(), this.hoy);
    const ultimo = actual[actual.length - 1] ?? null;
    return { actual, anterior, pathActual: trazo(actual), pathAnterior: trazo(anterior), ultimo, puntoY: ultimo ? yDe(ultimo.pct) : 0, puntoX: ultimo ? xDe(ultimo.dia) : 0 };
  });

  /** "Octubre" y "Septiembre" para la leyenda del grafico 2. */
  readonly mesesTendencia = computed(() => {
    const [d] = this.rango();
    if (!d) return { actual: '', anterior: '' };
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    return { actual: nombreMes(d), anterior: nombreMes(prev) };
  });

  // ---- Grafico 3: quien destaca y quien preocupa ----
  readonly mejores = computed(() =>
    this.filas()
      .filter((f) => f.r.laborables >= 3)
      .sort((a, b) => b.puntualidad - a.puntualidad || a.r.retrasoMin - b.r.retrasoMin || a.emp.nombre.localeCompare(b.emp.nombre, 'es'))
      .slice(0, 5),
  );
  readonly preocupan = computed(() =>
    this.filas()
      .filter((f) => f.r.faltas > 0 || f.r.retrasoMin > 0)
      .sort((a, b) => b.r.faltas - a.r.faltas || b.r.retrasoMin - a.r.retrasoMin)
      .slice(0, 5)
      .map((f) => ({ ...f, motivo: f.r.faltas > 0 ? `${f.r.faltas} ${f.r.faltas === 1 ? 'falta' : 'faltas'}` : `${f.r.retrasoMin} min`, tono: f.r.faltas > 0 ? 'mal' : 'atencion' })),
  );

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
  }

  /**
   * Escribe filtros y area elegida en la URL sin sumar entradas al historial:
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
    this.rango.set([new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1), new Date(hoy.getFullYear(), hoy.getMonth(), 0)]);
    void this.generar();
  }

  /** Cual de los atajos coincide con el rango elegido, para marcarlo. */
  readonly atajo = computed<'mes' | 'anterior' | null>(() => {
    const [d, h] = this.rango();
    if (!d || !h) return null;
    const hoy = new Date();
    if (mismoDia(d, primerDiaDelMes()) && mismoDia(h, hoy)) return 'mes';
    if (mismoDia(d, new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)) && mismoDia(h, new Date(hoy.getFullYear(), hoy.getMonth(), 0))) return 'anterior';
    return null;
  });

  /** "1 – 23 oct 2026" */
  readonly periodoTexto = computed(() => {
    const [d, h] = this.rango();
    if (!d || !h) return '';
    const mesCorto = (x: Date) => nombreMes(x).slice(0, 3).toLowerCase();
    return d.getMonth() === h.getMonth() && d.getFullYear() === h.getFullYear()
      ? `${d.getDate()} – ${h.getDate()} ${mesCorto(h)} ${h.getFullYear()}`
      : `${d.getDate()} ${mesCorto(d)} – ${h.getDate()} ${mesCorto(h)} ${h.getFullYear()}`;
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

  // ---- Areas y tabla ----

  alternarArea(nombre: string): void {
    this.areaAbierta.set(this.areaAbierta() === nombre ? null : nombre);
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

  /** Ancho (%) de cada tramo de la barra apilada de una tarjeta. */
  tramo(d: Distribucion, clave: keyof Distribucion): number {
    const total = d.puntual + d.retraso + d.falta + d.revisar + d.permiso;
    return total ? (100 * d[clave]) / total : 0;
  }

  /** "Asesora Comercial · LPZ" debajo del nombre (el area ya es el grupo). */
  detalle(e: EmpleadoReporteDto): string {
    return [e.cargo?.trim(), e.sucursal].filter((x): x is string => !!x).join(' · ');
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
      .reduce((n, t) => n + t.filas.length, 0);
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
      params.set('areaIds', sel.map((a) => (a === 'Sin área' ? 'none' : a)).join(','));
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
      const filtros = this.filtros();
      const [r, prev] = await Promise.all([
        this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', filtros),
        // El mismo periodo un mes atras, para la tendencia; si falla, el grafico va sin la linea gris.
        this.api
          .get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { ...filtros, desde: iso(unMesAtras(desde)), hasta: iso(unMesAtras(hasta)) })
          .catch(() => ({ empleados: [] as EmpleadoReporteDto[] })),
      ]);
      this.empleados.set(r.empleados);
      this.empleadosPrev.set(prev.empleados);
      this.generado.set(true);
      // Si el area elegida ya no esta en el resultado, se suelta sola.
      if (this.areaAbierta() && !r.empleados.some((e) => (e.area ?? 'Sin área') === this.areaAbierta())) {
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
      const res = await fetch(`/api/v1/reportes/excel?${params.toString()}`, { credentials: 'include' });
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

function valor(f: FilaRep, col: OrdenCol): string | number {
  switch (col) {
    case 'puntualidad':
      return f.puntualidad;
    case 'faltas':
      return f.r.faltas;
    case 'dias':
      return f.emp.resumen.diasConMarca;
    case 'retraso':
      return f.r.retrasoMin;
    case 'saleAntes':
      return f.emp.resumen.salidaTempranoMinutos;
    case 'horas':
      return f.r.horas;
    default:
      return f.emp.nombre.toLowerCase();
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
    { empleados: 0, faltas: 0, retrasoMin: 0, saleAntesMin: 0, horas: 0, revisar: 0, diasLaborables: 0, diasConMarca: 0 },
  );
}

/** Clasifica cada dia laborable (o con permiso): el mismo criterio que pinta las celdas del Timesheet. */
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

/** La puntualidad de cada dia del periodo (puntuales entre los que debian trabajar), hasta hoy. */
function serieDiaria(lista: EmpleadoReporteDto[], hoy: string): PuntoTendencia[] {
  const porDia = new Map<string, { puntual: number; total: number }>();
  for (const e of lista) {
    for (const d of e.dias) {
      if (d.fecha > hoy || !d.laborable || d.permiso || d.feriadoNombre) continue;
      const acc = porDia.get(d.fecha) ?? { puntual: 0, total: 0 };
      acc.total++;
      if (!d.revisar && d.nMarcas > 0 && d.retrasoMin === 0) acc.puntual++;
      porDia.set(d.fecha, acc);
    }
  }
  return [...porDia.entries()]
    .filter(([, v]) => v.total > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, v]) => ({ dia: Number(fecha.slice(8, 10)), pct: pct(v.puntual, v.total) }));
}

// El grafico 2 se dibuja en un SVG de 600 x 150: el dia del mes en x, el porcentaje en y.
function xDe(dia: number): number {
  return 12 + ((dia - 1) * 576) / 30;
}
function yDe(p: number): number {
  return 12 + ((100 - p) * 126) / 100;
}
function trazo(serie: PuntoTendencia[]): string {
  return serie.map((p, i) => `${i === 0 ? 'M' : 'L'}${xDe(p.dia).toFixed(1)},${yDe(p.pct).toFixed(1)}`).join(' ');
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

/** El mismo dia un mes atras; si ese mes es mas corto, el ultimo dia. */
function unMesAtras(d: Date): Date {
  const ultimo = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() - 1, Math.min(d.getDate(), ultimo));
}

function nombreMes(d: Date): string {
  const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  return meses[d.getMonth()] ?? '';
}

function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}
