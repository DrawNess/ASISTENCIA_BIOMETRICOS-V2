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
}

/** Un dia del grafico 2: la puntualidad y todo lo que paso ese dia, para el detalle al tocarlo. */
interface PuntoTendencia {
  dia: number;
  fecha: string;
  /** L M M J V S D */
  letra: string;
  /** Porcentaje de puntuales entre los que debian trabajar. */
  pct: number;
  puntual: number;
  total: number;
  retrasos: number;
  retrasoMin: number;
  faltas: number;
  revisar: number;
  /** El mismo dia del mes pasado, si lo hay. */
  pctAnterior: number | null;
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
  // Interactivo: pasar por un dia muestra sus numeros; tocarlo abre quienes llegaron tarde y
  // quienes faltaron ese dia. La letra del dia de la semana deja ver los patrones (los lunes...).
  readonly diaHover = signal<PuntoTendencia | null>(null);
  readonly diaElegido = signal<string | null>(null);

  readonly tendencia = computed(() => {
    const anterior = serieDiaria(this.empleadosPrev(), this.hoy);
    const prevPorDia = new Map(anterior.map((p) => [p.dia, p.pct]));
    const actual = serieDiaria(this.empleados(), this.hoy).map((p) => ({ ...p, pctAnterior: prevPorDia.get(p.dia) ?? null }));
    const ultimo = actual[actual.length - 1] ?? null;
    return { actual, anterior, pathActual: trazo(actual), pathAnterior: trazo(anterior), ultimo };
  });

  /** Los dias con numero en el eje: cada 5 y el ultimo. */
  readonly ejeDias = computed(() => this.tendencia().actual.filter((p, i, arr) => p.dia === 1 || p.dia % 5 === 0 || i === arr.length - 1));

  px(dia: number): number {
    return xDe(dia);
  }
  py(pct: number): number {
    return yDe(pct);
  }
  /** El color del punto segun el dia: verde desde 70 %, naranja desde 50 %, rojo abajo. */
  tonoDia(p: PuntoTendencia): string {
    return this.tono(p.pct);
  }
  /** "Martes 13 de octubre" */
  fechaLarga(fecha: string): string {
    const d = new Date(`${fecha}T00:00:00`);
    const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    return `${dias[d.getDay()]} ${d.getDate()} de ${nombreMes(d).toLowerCase()}`;
  }

  elegirDia(p: PuntoTendencia): void {
    this.diaElegido.set(this.diaElegido() === p.fecha ? null : p.fecha);
  }

  /** Quienes llegaron tarde, faltaron o quedaron por revisar el dia elegido, de la gente visible. */
  readonly detalleDia = computed(() => {
    const fecha = this.diaElegido();
    if (!fecha) return null;
    const punto = this.tendencia().actual.find((p) => p.fecha === fecha);
    if (!punto) return null;
    const tarde: Array<{ emp: EmpleadoReporteDto; min: number }> = [];
    const faltas: EmpleadoReporteDto[] = [];
    const revisar: EmpleadoReporteDto[] = [];
    for (const e of this.empleados()) {
      const d = e.dias.find((x) => x.fecha === fecha);
      if (!d || !d.laborable || d.permiso || d.feriadoNombre) continue;
      if (d.revisar) revisar.push(e);
      else if (d.nMarcas === 0) faltas.push(e);
      else if (d.retrasoMin > 0) tarde.push({ emp: e, min: d.retrasoMin });
    }
    tarde.sort((a, b) => b.min - a.min);
    const porNombre = (a: EmpleadoReporteDto, b: EmpleadoReporteDto) => a.nombre.localeCompare(b.nombre, 'es');
    return { punto, tarde, faltas: faltas.sort(porNombre), revisar: revisar.sort(porNombre) };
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

/** Cada dia del periodo (hasta hoy) con lo que paso entre los que debian trabajar. */
function serieDiaria(lista: EmpleadoReporteDto[], hoy: string): PuntoTendencia[] {
  const porDia = new Map<string, { puntual: number; total: number; retrasos: number; retrasoMin: number; faltas: number; revisar: number }>();
  for (const e of lista) {
    for (const d of e.dias) {
      if (d.fecha > hoy || !d.laborable || d.permiso || d.feriadoNombre) continue;
      const acc = porDia.get(d.fecha) ?? { puntual: 0, total: 0, retrasos: 0, retrasoMin: 0, faltas: 0, revisar: 0 };
      acc.total++;
      if (d.revisar) acc.revisar++;
      else if (d.nMarcas === 0) acc.faltas++;
      else if (d.retrasoMin > 0) {
        acc.retrasos++;
        acc.retrasoMin += d.retrasoMin;
      } else acc.puntual++;
      porDia.set(d.fecha, acc);
    }
  }
  const letras = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
  return [...porDia.entries()]
    .filter(([, v]) => v.total > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, v]) => ({
      dia: Number(fecha.slice(8, 10)),
      fecha,
      letra: letras[new Date(`${fecha}T00:00:00`).getDay()] ?? '',
      pct: pct(v.puntual, v.total),
      puntual: v.puntual,
      total: v.total,
      retrasos: v.retrasos,
      retrasoMin: v.retrasoMin,
      faltas: v.faltas,
      revisar: v.revisar,
      pctAnterior: null,
    }));
}

// El grafico 2 se dibuja en un SVG de 600 x 170: el dia del mes en x (1..31), el porcentaje en y
// (100 % arriba, 0 % en 138) y debajo la letra del dia de la semana.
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
