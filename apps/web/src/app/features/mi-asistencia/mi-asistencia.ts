import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ApiService, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ESTILO, MESES, detalleCelda, horasCortas, posicion, tramo, tramosTrabajados, vistaDia, type DiaVista, type Estado } from './estado-dia';
import { PanelDia } from './panel-dia';

type Filtro = 'todos' | 'retraso' | 'faltas' | 'incompletos' | 'permisos' | 'completos';

const FILTROS: Array<{ valor: Filtro; etiqueta: string }> = [
  { valor: 'todos', etiqueta: 'Todos' },
  { valor: 'retraso', etiqueta: 'Con retraso' },
  { valor: 'faltas', etiqueta: 'Faltas' },
  { valor: 'incompletos', etiqueta: 'Incompletos' },
  { valor: 'permisos', etiqueta: 'Permisos' },
];

/** Colores de la barra apilada de dias laborables (maqueta). */
const COLOR_COMPLETOS = '#0b4db5';
const COLOR_INCOMPLETOS = '#5c8fe6';
const COLOR_FALTAS = '#d9661a';

/** Linea de tiempo chica del "Detalle del dia": de 07 a 22 h. */
const DESDE = 7;
const HASTA = 22;

/**
 * Mi asistencia v2 (maqueta-asistencia.html): resumen del mes en tres columnas,
 * calendario con el estado de cada dia, lo que requiere atencion, el detalle
 * del dia elegido y la tabla del mes con filtros. El detalle completo de un dia
 * se abre en un panel lateral (PanelDia). Todo sale de /mi-asistencia: los
 * estados se calculan aca, los retrasos y las horas son los del motor. ADR-040.
 */
@Component({
  selector: 'app-mi-asistencia',
  imports: [RouterLink, NgTemplateOutlet, PanelDia],
  templateUrl: './mi-asistencia.html',
})
export class MiAsistencia implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly tabla = viewChild<ElementRef<HTMLElement>>('tabla');

  /** Los meses anteriores los ve RR.HH. (ADR-076): sin `asistencia.historial`, solo el mes en curso. */
  readonly veHistorial = this.auth.tiene('asistencia.historial');
  readonly puedeIrAtras = computed(() => this.veHistorial || this.mes() > mesActual());

  readonly reporte = signal<EmpleadoReporteDto | null>(null);
  /** El mes anterior, solo para la variacion del porcentaje. */
  readonly previo = signal<EmpleadoReporteDto | null>(null);
  readonly error = signal<string | null>(null);
  readonly cargando = signal(true);
  readonly mes = signal(mesActual());
  readonly filtro = signal<Filtro>('todos');
  readonly seleccion = signal<string | null>(null);
  readonly panelFecha = signal<string | null>(null);

  readonly hoy = isoLocal(new Date());
  readonly filtros = FILTROS;
  readonly estilo = ESTILO;
  readonly horasLinea = [7, 10, 13, 16, 19, 22];
  readonly detalleCelda = detalleCelda;

  /** Leyenda del calendario con cuantos dias hay de cada uno (hasta hoy). */
  readonly leyenda = computed(() => {
    const dias = this.dias().filter((d) => d.estado !== 'futuro');
    const n = (...e: Estado[]) => dias.filter((d) => e.includes(d.estado)).length;
    const lista: Array<{ estado: Estado; texto: string; n: number }> = [
      { estado: 'asistio', texto: 'Asistió', n: n('asistio') },
      { estado: 'retraso', texto: 'Retraso', n: n('retraso') },
      { estado: 'sin_salida', texto: 'Sin salida', n: n('sin_salida', 'revisar', 'en_curso') },
      { estado: 'falta', texto: 'Falta', n: n('falta') },
      { estado: 'permiso', texto: 'Permiso', n: n('permiso') },
      { estado: 'asueto', texto: 'Asueto', n: n('asueto') },
      { estado: 'descanso', texto: 'Descanso', n: n('descanso', 'feriado') },
    ];
    return lista.filter((l) => l.n > 0);
  });

  readonly nombreMes = computed(() => MESES[Number(this.mes().slice(5, 7)) - 1]!);
  readonly tituloMes = computed(() => `${mayuscula(this.nombreMes())} ${this.mes().slice(0, 4)}`);

  readonly dias = computed<DiaVista[]>(() => (this.reporte()?.dias ?? []).map((d) => vistaDia(d, this.hoy)));
  /** Si este mes marcaste desde el celular: la tabla lleva la leyenda de los colores (ADR-066). */
  readonly hayCelular = computed(() => this.dias().some((v) => v.dto.delCelular?.length));

  /** Resumen del mes hasta hoy (los dias que vienen no son faltas todavia). */
  readonly resumen = computed(() => calcularResumen(this.dias()));
  readonly resumenPrevio = computed(() => {
    const p = this.previo();
    return p ? calcularResumen(p.dias.map((d) => vistaDia(d, this.hoy))) : null;
  });
  /** "18 pts vs agosto": solo si los dos meses tienen dias para comparar. */
  readonly variacion = computed(() => {
    const r = this.resumen();
    const p = this.resumenPrevio();
    if (!p || p.evaluados === 0 || r.evaluados === 0) return null;
    const pts = r.porcentaje - p.porcentaje;
    const mesPrevio = MESES[(Number(this.mes().slice(5, 7)) + 10) % 12]!;
    return { pts: Math.abs(pts), sube: pts > 0, igual: pts === 0, mes: mesPrevio };
  });

  /** Tramos de la barra apilada (solo los que tienen dias). */
  readonly tramos = computed(() => {
    const r = this.resumen();
    return [
      { clave: 'completos' as Filtro, n: r.completos, color: COLOR_COMPLETOS, texto: 'Completos' },
      { clave: 'incompletos' as Filtro, n: r.incompletos, color: COLOR_INCOMPLETOS, texto: 'Sin marca de entrada o de salida' },
      { clave: 'faltas' as Filtro, n: r.faltas, color: COLOR_FALTAS, texto: 'Faltas' },
    ].filter((t) => t.n > 0);
  });

  readonly permisos = computed(() => {
    const dias = this.dias().filter((d) => d.dto.permiso);
    return { dias: dias.length, rangos: rangos(dias.map((d) => d.fecha)) };
  });

  readonly horas = computed(() => {
    const total = this.dias().reduce((n, d) => n + d.dto.horasTrabajadas, 0);
    const esperadas = this.dias()
      .filter((d) => evaluable(d))
      .reduce((n, d) => n + d.horasEsperadas, 0);
    return { total, texto: horasCortas(total), esperadasTexto: esperadas > 0 ? horasCortas(esperadas, 0) : null };
  });

  /** Horas por semana (lunes a domingo); el valor se escribe solo en la mas alta. */
  readonly semanas = computed(() => {
    const grupos: Array<{ desde: DiaVista; hasta: DiaVista; horas: number }> = [];
    for (const d of this.dias()) {
      const ultima = grupos[grupos.length - 1];
      if (!ultima || d.corto === 'Lun') grupos.push({ desde: d, hasta: d, horas: d.dto.horasTrabajadas });
      else {
        ultima.hasta = d;
        ultima.horas += d.dto.horasTrabajadas;
      }
    }
    const max = Math.max(0, ...grupos.map((g) => g.horas));
    const mes = this.nombreMes().slice(0, 3);
    return grupos.map((g, i) => ({
      etiqueta: `S${i + 1}`,
      alto: max > 0 ? (g.horas / max) * 100 : 0,
      valor: horasCortas(g.horas),
      esMax: max > 0 && g.horas === max,
      titulo: `Semana ${g.desde.dia}–${g.hasta.dia} ${mes}: ${horasCortas(g.horas)}`,
    }));
  });

  /** Calendario Lun-Dom: los dias del mes y los de los meses vecinos para completar las semanas. */
  readonly calendario = computed(() => {
    const dias = this.dias();
    if (dias.length === 0) return [];
    const [a, m] = this.mes().split('-').map(Number);
    const antes = (new Date(a!, m! - 1, 1).getDay() + 6) % 7;
    const celdas: Array<{ vecino: number } | DiaVista> = [];
    for (let i = antes; i > 0; i--) celdas.push({ vecino: new Date(a!, m! - 1, 1 - i).getDate() });
    celdas.push(...dias);
    let sig = 1;
    while (celdas.length % 7 !== 0) celdas.push({ vecino: sig++ });
    return celdas;
  });

  readonly atencion = computed(() => {
    const ev = this.dias().filter((d) => evaluable(d));
    const sinSalida = ev.filter((d) => d.estado === 'sin_salida');
    const sinEntrada = ev.filter((d) => d.estado === 'revisar');
    const faltas = ev.filter((d) => d.estado === 'falta');
    return { sinSalida, sinEntrada, faltas, nada: sinSalida.length + sinEntrada.length + faltas.length === 0 };
  });

  /** Las filas de la tabla: hasta hoy, mas los permisos y feriados que vienen. */
  private readonly base = computed(() => this.dias().filter((d) => !d.futuro || d.estado === 'permiso' || d.estado === 'feriado'));
  readonly conteos = computed<Record<Filtro, number>>(() => {
    const b = this.base();
    return {
      todos: b.length,
      retraso: b.filter((d) => d.dto.retrasoMin > 0).length,
      faltas: b.filter((d) => d.estado === 'falta').length,
      incompletos: b.filter((d) => d.estado === 'sin_salida' || d.estado === 'revisar').length,
      permisos: b.filter((d) => d.estado === 'permiso').length,
      completos: b.filter((d) => d.estado === 'asistio' || d.estado === 'retraso').length,
    };
  });
  readonly filas = computed(() => {
    const f = this.filtro();
    return this.base().filter((d) => {
      switch (f) {
        case 'retraso':
          return d.dto.retrasoMin > 0;
        case 'faltas':
          return d.estado === 'falta';
        case 'incompletos':
          return d.estado === 'sin_salida' || d.estado === 'revisar';
        case 'permisos':
          return d.estado === 'permiso';
        case 'completos':
          return d.estado === 'asistio' || d.estado === 'retraso';
        default:
          return true;
      }
    });
  });

  /** El dia del "Detalle del dia": el elegido, o hoy, o el ultimo con algo. */
  readonly elegido = computed<DiaVista | null>(() => {
    const dias = this.dias();
    const f = this.seleccion();
    return (
      (f ? dias.find((d) => d.fecha === f) : undefined) ??
      dias.find((d) => d.hoy && d.estado !== 'futuro') ??
      [...dias].reverse().find((d) => !d.futuro && d.estado !== 'futuro' && d.estado !== 'descanso') ??
      dias[0] ??
      null
    );
  });
  readonly lineaElegido = computed(() => {
    const v = this.elegido();
    if (!v) return null;
    // El retraso: de la hora esperada a la entrada
    const retraso = v.dto.retrasoMin > 0 ? tramo(v.entradaEsperada, v.entrada, DESDE, HASTA) : null;
    return { trabajados: tramosTrabajados(v, DESDE, HASTA), retraso, entrada: posicion(v.entrada, DESDE, HASTA) };
  });

  readonly panelDia = computed(() => {
    const f = this.panelFecha();
    return f ? (this.dias().find((d) => d.fecha === f) ?? null) : null;
  });
  readonly indicePanel = computed(() => this.dias().findIndex((d) => d.fecha === this.panelFecha()));

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cambiarMes(delta: number): Promise<void> {
    if (delta < 0 && !this.puedeIrAtras()) return;
    this.mes.set(mesVecino(this.mes(), delta));
    this.seleccion.set(null);
    this.filtro.set('todos');
    await this.cargar();
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    const mes = this.mes();
    const mesPrevio = mesVecino(mes, -1);
    try {
      const [r, p] = await Promise.all([
        this.api.get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', rangoDe(mes)),
        // El mes anterior (para la variacion) solo si se puede ver (ADR-076).
        this.veHistorial || mesPrevio >= mesActual()
          ? this.api.get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', rangoDe(mesPrevio)).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (this.mes() !== mes) return; // cambio de mes mientras cargaba
      this.reporte.set(r.empleado);
      this.previo.set(p?.empleado ?? null);
      if (!r.vinculado) {
        this.error.set(
          'Tu cuenta no está vinculada a un empleado, así que todavía no hay asistencia para mostrar. Pídele a RR.HH. que la vincule desde Configuración → Usuarios.',
        );
      }
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No se pudo cargar tu asistencia',
      );
    } finally {
      if (this.mes() === mes) this.cargando.set(false);
    }
  }

  // ---------- interaccion ----------

  elegirDia(v: DiaVista): void {
    this.seleccion.set(v.fecha);
  }

  abrirPanel(v: DiaVista): void {
    this.seleccion.set(v.fecha);
    this.panelFecha.set(v.fecha);
  }

  moverPanel(paso: number): void {
    const nuevo = this.dias()[this.indicePanel() + paso];
    if (!nuevo) return;
    this.panelFecha.set(nuevo.fecha);
    this.seleccion.set(nuevo.fecha);
  }

  cerrarPanel(): void {
    this.panelFecha.set(null);
  }

  elegirFiltro(f: Filtro, bajar = false): void {
    this.filtro.set(f);
    if (bajar) setTimeout(() => this.tabla()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  /** Salidas sin entrada: con una sola, su detalle; con varias, la tabla filtrada. */
  revisarSinEntrada(): void {
    const dias = this.atencion().sinEntrada;
    if (dias.length === 1) this.abrirPanel(dias[0]!);
    else this.elegirFiltro('incompletos', true);
  }

  /** Todavia no hay pedido de correccion de marcas para el trabajador. */
  corregir(): void {
    this.toast.add({
      severity: 'info',
      summary: 'Todavía no disponible',
      detail: 'Por ahora, pide la corrección de la marca a RR.HH. o a tu jefe.',
      life: 6000,
    });
  }

  exportar(): void {
    this.toast.add({ severity: 'info', summary: 'Exportar todavía no está disponible', life: 4000 });
  }

  // ---------- textos ----------

  horario(v: DiaVista): string | null {
    if (!v.entrada && !v.salida) return null;
    return `${v.entrada ?? '—'} – ${v.salida ?? '—'}`;
  }

  /** Si esa hora la marcaste desde el celular (ADR-066): por revisar o aceptada. */
  cel(v: DiaVista, rol: string): 'revisar' | 'aceptada' | null {
    const hora = v.dto.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 8);
    const c = hora ? v.dto.delCelular?.find((x) => x.hora === hora) : undefined;
    return c ? (c.estado === 'por_revisar' ? 'revisar' : 'aceptada') : null;
  }

  horasDia(v: DiaVista): string {
    return v.dto.horasTrabajadas > 0 ? horasCortas(v.dto.horasTrabajadas, 2) : '—';
  }

  esDia(c: { vecino: number } | DiaVista): c is DiaVista {
    return 'fecha' in c;
  }

  vecino(c: { vecino: number } | DiaVista): number {
    return 'vecino' in c ? c.vecino : 0;
  }

  /** Horas del dia en el calendario, solo si la jornada esta completa. */
  horasCelda(v: DiaVista): string | null {
    return (v.estado === 'asistio' || v.estado === 'retraso') && v.dto.horasTrabajadas > 0 ? horasCortas(v.dto.horasTrabajadas) : null;
  }

  etiquetaEstado(v: DiaVista): string {
    return v.estado === 'retraso' ? `${v.etiqueta} · ${v.dto.retrasoMin} min` : v.etiqueta;
  }

  /** "Jueves 17" o "3 días" para la tarjeta de atencion. */
  cuales(lista: DiaVista[]): string {
    if (lista.length === 1) return `${lista[0]!.largo} ${lista[0]!.dia}`;
    if (lista.length <= 3) return lista.map((d) => `${d.corto} ${d.dia}`).join(', ');
    return `${lista.length} días del mes`;
  }
}

/** Un dia que ya cuenta para el resumen: laborable y pasado (o de hoy, si ya se completo). */
function evaluable(d: DiaVista): boolean {
  if (!d.laborable || d.estado === 'permiso' || d.estado === 'feriado' || d.estado === 'futuro') return false;
  return !d.hoy || d.estado === 'asistio' || d.estado === 'retraso';
}

function calcularResumen(dias: DiaVista[]) {
  const ev = dias.filter(evaluable);
  // Asistio: marco la entrada (como el motor)
  const asistidos = ev.filter((d) => d.entrada).length;
  const conRetraso = dias.filter((d) => d.dto.retrasoMin > 0 && !d.futuro);
  return {
    evaluados: ev.length,
    asistidos,
    porcentaje: ev.length ? Math.round((asistidos / ev.length) * 100) : 0,
    completos: ev.filter((d) => d.estado === 'asistio' || d.estado === 'retraso').length,
    completosConRetraso: ev.filter((d) => d.estado === 'retraso').length,
    incompletos: ev.filter((d) => d.estado === 'sin_salida' || d.estado === 'revisar').length,
    sinSalida: ev.filter((d) => d.estado === 'sin_salida').length,
    sinEntrada: ev.filter((d) => d.estado === 'revisar').length,
    faltas: ev.filter((d) => d.estado === 'falta').length,
    retrasoMin: conRetraso.reduce((n, d) => n + d.dto.retrasoMin, 0),
    retrasoDias: conRetraso.length,
  };
}

/** Fechas sueltas -> "9 – 18 sep, 27 sep" (hasta dos tramos). */
function rangos(fechas: string[]): string {
  if (fechas.length === 0) return '';
  const tramos: Array<[string, string]> = [];
  for (const f of [...fechas].sort()) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && diaSiguiente(ultimo[1]) === f) ultimo[1] = f;
    else tramos.push([f, f]);
  }
  const mes = (f: string) => MESES[Number(f.slice(5, 7)) - 1]!.slice(0, 3);
  const texto = tramos.map(([a, b]) => (a === b ? `${Number(a.slice(8))} ${mes(a)}` : `${Number(a.slice(8))} – ${Number(b.slice(8))} ${mes(b)}`));
  return texto.length > 2 ? `${texto.length} periodos` : texto.join(', ');
}

function diaSiguiente(f: string): string {
  const [a, m, d] = f.split('-').map(Number);
  return isoLocal(new Date(a!, m! - 1, d! + 1));
}

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mesActual(): string {
  return isoLocal(new Date()).slice(0, 7);
}

function mesVecino(mes: string, paso: number): string {
  const [a, m] = mes.split('-').map(Number);
  return isoLocal(new Date(a!, m! - 1 + paso, 1)).slice(0, 7);
}

function rangoDe(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split('-').map(Number);
  return { desde: `${mes}-01`, hasta: isoLocal(new Date(a!, m!, 0)) };
}

function mayuscula(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}
