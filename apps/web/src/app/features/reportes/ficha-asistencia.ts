import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ChartModule } from 'primeng/chart';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { Avatar } from '../../core/avatar';
import { TIPO_LABEL } from '../permisos/permiso-modelo';
import { bonito } from '../empleados/persona-modelo';
import { MarcaFueraDialog } from '../marcas-fuera/marca-fuera-dialog';

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_PLURAL = ['los domingos', 'los lunes', 'los martes', 'los miércoles', 'los jueves', 'los viernes', 'los sábados'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Los nombres de las cuatro marcas, como las llama la gente (ADR-081). */
const ROL: Record<string, string> = {
  entrada_jornada: 'Entrada',
  salida_descanso: 'Salida almuerzo',
  entrada_descanso: 'Entrada almuerzo',
  salida_jornada: 'Salida',
};
const AZUL = '#0b4db5';
const NARANJA = '#f29d1f';
const VERDE = '#2e7d32';
const ROJO = '#b3261e';
const GRIS = '#8c8b91';

type TipoFila = 'laborable' | 'libre' | 'feriado' | 'permiso' | 'falta' | 'futuro' | 'revisar';

/** Una marca en una celda de la tabla: la hora, si está mal y si vino del celular. */
interface Celda {
  hora: string;
  mal: boolean;
  celular: boolean;
  /** "12 min tarde", "5 min antes"… para el title. */
  nota: string;
}

/** Un tramo de la jornada dibujado en la línea de tiempo del día, en % del eje. */
interface Tramo {
  ini: number;
  fin: number;
}

interface FilaDia {
  dia: DiaReporteDto;
  numero: string;
  semana: string;
  tipo: TipoFila;
  nota: string;
  turno: string;
  celdas: Record<string, Celda | null>;
  horas: number;
  balance: number | null;
  atraso: number;
  temprano: number;
  almuerzoTarde: number;
  almuerzoAntes: number;
  celular: number;
  extras: number;
  /** La jornada en miniatura: lo esperado como banda y lo trabajado como barra. */
  bandas: Tramo[];
  trabajo: Tramo[];
  ticks: number[];
}

interface MarcaCel {
  id: number;
  hora: string;
  estado: 'por_revisar' | 'aceptada' | 'rechazada';
  foto: string | null;
  fotoBorrada: boolean;
  mapa: string;
  precisionM: number;
  celular: string | null;
}

interface Lectura {
  tono: 'rojo' | 'naranja' | 'amarillo' | 'verde' | 'azul' | 'gris';
  icono: string;
  texto: string;
}

/**
 * La ficha de asistencia de una persona en pantalla (2026-10-21, ADR-081): a todo el ancho, el
 * desempeño del mes en asistencia y puntualidad. Arriba quién es y el mes; las cifras del mes
 * comparadas con el mes anterior; dos gráficas (horas por día y a qué hora llega y sale respecto
 * al horario); el día por día con las cuatro marcas y la jornada en miniatura; y al lado la
 * lectura del mes en palabras, los días con observaciones, las ausencias, dónde marcó y el
 * patrón por día de la semana. Tocar un día abre el detalle con las marcas, las del celular con
 * su foto y el mapa, y "Editar marcas". La hoja para imprimir es la ficha de siempre
 * (`app-ficha-empleado`), en otra página.
 */
@Component({
  selector: 'app-ficha-asistencia',
  imports: [FormsModule, RouterLink, ButtonModule, DialogModule, ChartModule, Avatar, MarcaFueraDialog],
  templateUrl: './ficha-asistencia.html',
})
export class FichaAsistencia {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly emp = input.required<EmpleadoReporteDto>();
  readonly desde = input.required<string>();
  readonly hasta = input.required<string>();
  /** Puede editar las marcas (abre el editor desde el día). */
  readonly editable = input(false);
  /** Puede editar las observaciones del empleado. */
  readonly puedeEditarDatos = input(false);
  readonly editar = output<DiaReporteDto>();
  readonly cambio = output<void>();
  /** Cambio de mes desde las flechas: el padre vuelve a cargar. */
  readonly rango = output<{ desde: string; hasta: string }>();

  readonly hoy = hoyIso();
  readonly Math = Math;
  readonly ROL = ROL;
  readonly ROLES = ['entrada_jornada', 'salida_descanso', 'entrada_descanso', 'salida_jornada'];

  // ---------- el mes ----------

  readonly tituloMes = computed(() => {
    const d = this.desde();
    const h = this.hasta();
    if (d.slice(0, 7) === h.slice(0, 7) && d.endsWith('-01')) return `${capitalizar(MESES[Number(d.slice(5, 7)) - 1]!)} ${d.slice(0, 4)}`;
    return `${fechaCorta(d)} al ${fechaCorta(h)}`;
  });
  readonly esMesActual = computed(() => this.desde().slice(0, 7) >= this.hoy.slice(0, 7));
  /** "septiembre": el mes anterior, para las comparaciones. */
  readonly nombreMesAnterior = computed(() => MESES[Number(mesAnterior(this.desde()).slice(5, 7)) - 1]!);

  mover(delta: number): void {
    const [y, m] = this.desde().split('-').map(Number);
    const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
    this.rango.emit(rangoDeMes(d.toISOString().slice(0, 7), this.hoy));
  }

  irAHoy(): void {
    this.rango.emit(rangoDeMes(this.hoy.slice(0, 7), this.hoy));
  }

  // ---------- el mes anterior (para comparar) ----------

  readonly anterior = signal<EmpleadoReporteDto | null>(null);
  private readonly cargaAnterior = effect(() => {
    const id = this.emp().empleadoId;
    const mes = mesAnterior(this.desde());
    untracked(() => {
      this.anterior.set(null);
      const r = rangoDeMes(mes, '9999-12-31');
      void this.api
        .get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde: r.desde, hasta: r.hasta, empleadoId: id })
        .then((res) => {
          if (this.emp().empleadoId === id && mesAnterior(this.desde()) === mes) this.anterior.set(res.empleados[0] ?? null);
        })
        .catch(() => undefined);
    });
  });

  // ---------- las filas ----------

  /** El eje de la jornada en miniatura (minutos del día): desde una hora antes de la entrada más temprana. */
  readonly eje = computed(() => {
    let ini = 7 * 60;
    let fin = 20 * 60;
    for (const d of this.emp().dias) {
      for (const a of d.asignaciones) {
        const e = minutos(a.esperado);
        const m = a.marca ? minutos(a.marca) : e;
        ini = Math.min(ini, e, m);
        fin = Math.max(fin, e, m);
      }
    }
    return { ini: Math.floor(ini / 60) * 60, fin: Math.ceil(fin / 60) * 60 };
  });

  readonly filas = computed<FilaDia[]>(() => this.emp().dias.map((dia) => this.fila(dia)));

  private fila(dia: DiaReporteDto): FilaDia {
    const futuro = dia.fecha > this.hoy;
    const conMarcas = dia.nMarcas > 0;
    let tipo: TipoFila = 'laborable';
    let nota = '';
    if (futuro && !conMarcas) tipo = 'futuro';
    else if (dia.feriadoNombre && !conMarcas) {
      tipo = 'feriado';
      nota = `Feriado · ${dia.feriadoNombre}`;
    } else if (dia.permiso && !conMarcas) {
      tipo = 'permiso';
      nota = this.etiquetaPermiso(dia);
    } else if (!dia.laborable && !conMarcas) {
      tipo = 'libre';
      nota = 'Libre';
    } else if (dia.laborable && !conMarcas) {
      tipo = 'falta';
      nota = 'Sin marcas';
    } else if (dia.revisar) {
      tipo = 'revisar';
      nota = 'Para revisar';
    } else if (dia.permiso) nota = this.etiquetaPermiso(dia);
    else if (dia.feriadoNombre) nota = `Feriado trabajado · ${dia.feriadoNombre}`;
    else if (!dia.laborable) nota = 'Día libre trabajado';
    else if (dia.horasTrabajadas === 0 && dia.asignaciones.length) nota = 'Marcas incompletas';

    const celdas: Record<string, Celda | null> = {};
    for (const rol of this.ROLES) {
      const a = dia.asignaciones.find((x) => x.rol === rol);
      if (!a?.marca) {
        celdas[rol] = null;
        continue;
      }
      const { minutos: min, tarde } = this.desvio(dia, rol);
      celdas[rol] = {
        hora: hhmm(a.marca),
        mal: min > 0,
        celular: !!dia.delCelular?.some((c) => c.hora === a.marca),
        nota: min > 0 ? `${min} min ${tarde ? 'tarde' : 'antes'}` : 'A tiempo',
      };
    }
    // Sin horario, la primera y la última marca van como entrada y salida
    if (!dia.asignaciones.length && conMarcas) {
      const marcas = [...dia.huerfanas].sort();
      if (marcas[0]) celdas['entrada_jornada'] = { hora: hhmm(marcas[0]), mal: false, celular: false, nota: 'Sin horario' };
      if (marcas.length > 1) celdas['salida_jornada'] = { hora: hhmm(marcas[marcas.length - 1]!), mal: false, celular: false, nota: 'Sin horario' };
    }

    const esperadas = dia.horasEsperadas ?? 0;
    const { bandas, trabajo, ticks } = this.jornada(dia);
    return {
      dia,
      numero: dia.fecha.slice(8, 10),
      semana: DIAS[diaSemana(dia.fecha)]!,
      tipo,
      nota,
      turno: dia.turnoNombre ?? (dia.asignaciones.length ? 'Horario' : ''),
      celdas,
      horas: dia.horasTrabajadas,
      balance: conMarcas && dia.laborable && esperadas > 0 && dia.horasTrabajadas > 0 ? redondear(dia.horasTrabajadas - esperadas) : null,
      atraso: dia.retrasoMin,
      temprano: dia.saleTempranoMin,
      almuerzoTarde: dia.regresoTardeAlmuerzoMin,
      almuerzoAntes: dia.saleTempranoAlmuerzoMin,
      celular: dia.delCelular?.length ?? 0,
      extras: dia.extrasSalidaHoras ?? dia.extrasHoras,
      bandas,
      trabajo,
      ticks,
    };
  }

  /** Cuántos minutos se desvió esa marca del horario y hacia dónde (lo que ya calculó el motor). */
  private desvio(dia: DiaReporteDto, rol: string): { minutos: number; tarde: boolean } {
    if (rol === 'entrada_jornada') return { minutos: dia.retrasoMin, tarde: true };
    if (rol === 'entrada_descanso') return { minutos: dia.regresoTardeAlmuerzoMin, tarde: true };
    if (rol === 'salida_descanso') return { minutos: dia.saleTempranoAlmuerzoMin, tarde: false };
    return { minutos: dia.saleTempranoMin, tarde: false };
  }

  /** La jornada en miniatura: las bandas del horario y los tramos trabajados, en % del eje. */
  private jornada(dia: DiaReporteDto): { bandas: Tramo[]; trabajo: Tramo[]; ticks: number[] } {
    const { ini, fin } = this.eje();
    const pct = (m: number) => Math.max(0, Math.min(100, ((m - ini) / (fin - ini)) * 100));
    const esp = (rol: string) => {
      const a = dia.asignaciones.find((x) => x.rol === rol);
      return a ? minutos(a.esperado) : null;
    };
    const marca = (rol: string) => {
      const a = dia.asignaciones.find((x) => x.rol === rol);
      return a?.marca ? minutos(a.marca) : null;
    };
    const bandas: Tramo[] = [];
    const trabajo: Tramo[] = [];
    const ticks: number[] = [];
    const eE = esp('entrada_jornada');
    const eSD = esp('salida_descanso');
    const eED = esp('entrada_descanso');
    const eS = esp('salida_jornada');
    if (eE !== null && eS !== null) {
      if (eSD !== null && eED !== null) bandas.push({ ini: pct(eE), fin: pct(eSD) }, { ini: pct(eED), fin: pct(eS) });
      else bandas.push({ ini: pct(eE), fin: pct(eS) });
    }
    const mE = marca('entrada_jornada');
    const mSD = marca('salida_descanso');
    const mED = marca('entrada_descanso');
    const mS = marca('salida_jornada');
    if (mE !== null && mSD !== null) trabajo.push({ ini: pct(mE), fin: pct(mSD) });
    if (mED !== null && mS !== null) trabajo.push({ ini: pct(mED), fin: pct(mS) });
    if (mE !== null && mS !== null && mSD === null && mED === null) trabajo.push({ ini: pct(mE), fin: pct(mS) });
    for (const m of [mE, mSD, mED, mS]) if (m !== null) ticks.push(pct(m));
    for (const h of dia.huerfanas) ticks.push(pct(minutos(h)));
    return { bandas, trabajo, ticks };
  }

  /** "Vacacion", "Permiso con goce de haber", "Licencia medica"… y "Permiso · Otro" cuando el tipo no lo dice. */
  etiquetaPermiso(dia: DiaReporteDto): string {
    const t = TIPO_LABEL[dia.permisoTipo ?? ''];
    if (!t) return 'Permiso aprobado';
    return /^(Permiso|Vacacion|Licencia)/.test(t) ? t : `Permiso · ${t}`;
  }

  // ---------- las cifras del mes ----------

  /** Lo que se mide de un período (sirve para este mes y para el anterior). */
  private medir(e: EmpleadoReporteDto, tope: string) {
    const dias = e.dias.filter((d) => d.fecha <= tope);
    const laborables = dias.filter((d) => d.laborable && !d.permiso);
    const conMarca = laborables.filter((d) => d.nMarcas > 0);
    const atrasos = conMarca.filter((d) => d.retrasoMin > 0);
    const esperadas = redondear(laborables.reduce((s, d) => s + (d.horasEsperadas ?? 0), 0));
    const trabajadas = redondear(dias.reduce((s, d) => s + d.horasTrabajadas, 0));
    const perdidos = dias.reduce((s, d) => s + d.retrasoMin + d.saleTempranoMin + d.regresoTardeAlmuerzoMin + d.saleTempranoAlmuerzoMin, 0);
    const entradas = dias.map((d) => this.desvioMarca(d, 'entrada_jornada')).filter((x): x is number => x !== null);
    const salidas = dias.map((d) => this.desvioMarca(d, 'salida_jornada')).filter((x): x is number => x !== null);
    // El horario de siempre es el más repetido (no el promedio: los sábados cortos lo corrían);
    // la hora a la que llega y sale se promedia sobre los días con ese horario
    const espEntrada = moda(dias.map((d) => this.minutosEsperado(d, 'entrada_jornada')).filter((x): x is number => x !== null));
    const espSalida = moda(dias.map((d) => this.minutosEsperado(d, 'salida_jornada')).filter((x): x is number => x !== null));
    const horaEntrada = promedio(dias.filter((d) => this.minutosEsperado(d, 'entrada_jornada') === espEntrada).map((d) => this.minutosMarca(d, 'entrada_jornada')).filter((x): x is number => x !== null));
    const horaSalida = promedio(dias.filter((d) => this.minutosEsperado(d, 'salida_jornada') === espSalida).map((d) => this.minutosMarca(d, 'salida_jornada')).filter((x): x is number => x !== null));
    return {
      puntualidad: conMarca.length ? Math.round(((conMarca.length - atrasos.length) / conMarca.length) * 100) : null,
      aTiempo: conMarca.length - atrasos.length,
      conMarca: conMarca.length,
      faltas: laborables.filter((d) => d.nMarcas === 0).length,
      laborables: laborables.length,
      trabajadas,
      esperadas,
      balance: redondear(trabajadas - esperadas),
      atrasoMin: dias.reduce((s, d) => s + d.retrasoMin, 0),
      atrasoDias: atrasos.length,
      perdidos,
      extras: redondear(dias.reduce((s, d) => s + (d.extrasSalidaHoras ?? d.extrasHoras), 0)),
      entradaDesvio: promedio(entradas),
      salidaDesvio: promedio(salidas),
      horaEntrada,
      horaSalida,
      espEntrada,
      espSalida,
      horasPorDia: conMarca.length ? redondear(conMarca.reduce((s, d) => s + d.horasTrabajadas, 0) / conMarca.length) : null,
    };
  }

  readonly cifras = computed(() => this.medir(this.emp(), this.hoy));
  readonly cifrasAnterior = computed(() => {
    const a = this.anterior();
    return a ? this.medir(a, this.hoy) : null;
  });

  /** Diferencias con el mes anterior, solo cuando los dos meses tienen con qué compararse. */
  readonly contraAnterior = computed(() => {
    const c = this.cifras();
    const a = this.cifrasAnterior();
    if (!a || a.conMarca < 3 || c.conMarca < 3) return null;
    return {
      puntualidad: c.puntualidad !== null && a.puntualidad !== null ? c.puntualidad - a.puntualidad : null,
      horasPorDia: c.horasPorDia !== null && a.horasPorDia !== null ? redondear(c.horasPorDia - a.horasPorDia) : null,
      entrada: c.entradaDesvio !== null && a.entradaDesvio !== null ? Math.round(c.entradaDesvio - a.entradaDesvio) : null,
      perdidosPorDia: c.conMarca && a.conMarca ? Math.round(c.perdidos / c.conMarca - a.perdidos / a.conMarca) : null,
    };
  });

  private minutosMarca(d: DiaReporteDto, rol: string): number | null {
    const a = d.asignaciones.find((x) => x.rol === rol);
    return a?.marca ? minutos(a.marca) : null;
  }
  private minutosEsperado(d: DiaReporteDto, rol: string): number | null {
    const a = d.asignaciones.find((x) => x.rol === rol);
    return a?.marca ? minutos(a.esperado) : null;
  }
  /** Minutos de desvío de la marca respecto al horario (positivo = después). */
  private desvioMarca(d: DiaReporteDto, rol: string): number | null {
    const a = d.asignaciones.find((x) => x.rol === rol);
    return a?.marca ? minutos(a.marca) - minutos(a.esperado) : null;
  }

  // ---------- las gráficas ----------

  readonly opcionesHoras = {
    maintainAspectRatio: false,
    animation: { duration: 300 },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: (items: Array<{ dataIndex: number }>) => this.tituloDia(items[0]?.dataIndex ?? 0),
          label: (item: { dataset: { label: string }; raw: unknown }) => ` ${item.dataset.label}: ${this.horas(Number(item.raw ?? 0))}`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 10 }, color: GRIS, maxRotation: 0, autoSkip: false } },
      y: { beginAtZero: true, grid: { color: '#f0eee9' }, ticks: { font: { size: 10 }, color: GRIS, stepSize: 2, callback: (v: number) => `${v} h` } },
    },
  };

  readonly datosHoras = computed(() => {
    const filas = this.filas();
    return {
      labels: filas.map((f) => f.numero),
      datasets: [
        {
          type: 'bar',
          label: 'Trabajadas',
          data: filas.map((f) => (f.tipo === 'futuro' ? null : redondear(f.horas))),
          backgroundColor: filas.map((f) => (f.tipo === 'revisar' ? NARANJA : f.balance !== null && f.balance < -0.25 ? '#8fb0e6' : AZUL)),
          borderRadius: 3,
          barPercentage: 0.7,
          categoryPercentage: 0.9,
        },
        {
          type: 'line',
          label: 'Esperadas',
          data: filas.map((f) => (f.tipo === 'futuro' ? null : (f.dia.laborable && !f.dia.permiso ? redondear(f.dia.horasEsperadas ?? 0) : 0))),
          borderColor: GRIS,
          borderDash: [4, 3],
          borderWidth: 1.5,
          pointRadius: 0,
          stepped: 'middle',
          fill: false,
        },
      ],
    };
  });

  readonly opcionesLlegada = {
    maintainAspectRatio: false,
    animation: { duration: 300 },
    plugins: {
      legend: { display: true, position: 'bottom' as const, labels: { font: { size: 11 }, boxWidth: 10, usePointStyle: true } },
      tooltip: {
        callbacks: {
          title: (items: Array<{ dataIndex: number }>) => this.tituloDia(items[0]?.dataIndex ?? 0),
          label: (item: { dataset: { label: string }; raw: unknown }) => {
            const v = Number(item.raw ?? 0);
            return ` ${item.dataset.label}: ${v === 0 ? 'a la hora' : `${Math.abs(v)} min ${v > 0 ? 'después' : 'antes'}`}`;
          },
        },
      },
    },
    scales: {
      // Esta gráfica es más angosta: se saltan etiquetas para que no se pisen
      x: { grid: { display: false }, ticks: { font: { size: 10 }, color: GRIS, maxRotation: 0, autoSkip: true, maxTicksLimit: 16 } },
      y: {
        suggestedMin: -30,
        suggestedMax: 30,
        grid: { color: (ctx: { tick: { value: number } }) => (ctx.tick.value === 0 ? '#9a9aa0' : '#f0eee9') },
        ticks: { font: { size: 10 }, color: GRIS, callback: (v: number) => (v === 0 ? 'horario' : `${v > 0 ? '+' : ''}${v}`) },
      },
    },
  };

  readonly datosLlegada = computed(() => {
    const filas = this.filas();
    const tope = (v: number | null) => (v === null ? null : Math.max(-60, Math.min(60, v)));
    const entradas = filas.map((f) => (f.tipo === 'futuro' ? null : tope(this.desvioMarca(f.dia, 'entrada_jornada'))));
    const salidas = filas.map((f) => (f.tipo === 'futuro' ? null : tope(this.desvioMarca(f.dia, 'salida_jornada'))));
    return {
      labels: filas.map((f) => f.numero),
      datasets: [
        {
          label: 'Entrada',
          data: entradas,
          showLine: false,
          pointRadius: 4,
          pointHoverRadius: 5,
          pointBackgroundColor: filas.map((f) => (f.atraso > 0 ? ROJO : VERDE)),
          pointBorderColor: filas.map((f) => (f.atraso > 0 ? ROJO : VERDE)),
          pointStyle: 'circle',
        },
        {
          label: 'Salida',
          data: salidas,
          showLine: false,
          pointRadius: 4,
          pointHoverRadius: 5,
          pointBackgroundColor: '#ffffff',
          pointBorderColor: filas.map((f) => (f.temprano > 0 ? ROJO : AZUL)),
          pointBorderWidth: 2,
          pointStyle: 'circle',
        },
      ],
    };
  });

  private tituloDia(i: number): string {
    const f = this.filas()[i];
    return f ? `${f.semana} ${f.numero}` : '';
  }

  // ---------- la lectura del mes ----------

  /** "Días con observaciones", como Bizneo, con lo nuestro: también el almuerzo. */
  readonly observaciones = computed(() => {
    const f = this.filas().filter((x) => x.dia.fecha <= this.hoy);
    return [
      { clave: 'atrasos', texto: 'Llegó tarde', n: f.filter((x) => x.atraso > 0).length, tono: 'amarillo' },
      { clave: 'temprano', texto: 'Salió antes', n: f.filter((x) => x.temprano > 0).length, tono: 'amarillo' },
      { clave: 'almuerzo', texto: 'Volvió tarde del almuerzo', n: f.filter((x) => x.almuerzoTarde > 0).length, tono: 'amarillo' },
      { clave: 'extras', texto: 'Se quedó después de la salida', n: f.filter((x) => x.extras > 0).length, tono: 'verde' },
      { clave: 'faltas', texto: 'Sin marcas', n: f.filter((x) => x.tipo === 'falta').length, tono: 'rojo' },
      { clave: 'revisar', texto: 'Para revisar', n: f.filter((x) => x.tipo === 'revisar').length, tono: 'naranja' },
    ];
  });

  readonly ausencias = computed(() => {
    const dias = this.emp().dias;
    const porPermiso = new Map<string, number>();
    for (const d of dias) {
      if (!d.permiso) continue;
      const t = this.etiquetaPermiso(d);
      porPermiso.set(t, (porPermiso.get(t) ?? 0) + 1);
    }
    const lista = [...porPermiso.entries()].map(([texto, n]) => ({ texto, n, tono: 'azul' }));
    const feriados = dias.filter((d) => d.feriadoNombre && d.nMarcas === 0).length;
    const libres = dias.filter((d) => !d.laborable && !d.feriadoNombre && !d.permiso).length;
    if (feriados) lista.push({ texto: 'Feriados', n: feriados, tono: 'gris' });
    if (libres) lista.push({ texto: 'Días libres', n: libres, tono: 'gris' });
    return lista;
  });

  readonly dondeMarco = computed(() => {
    const dias = this.emp().dias;
    const celular = dias.reduce((s, d) => s + (d.delCelular?.length ?? 0), 0);
    const total = dias.reduce((s, d) => s + d.nMarcas, 0);
    const porRevisar = dias.reduce((s, d) => s + (d.delCelular?.filter((c) => c.estado === 'por_revisar').length ?? 0), 0);
    return { biometrico: Math.max(0, total - celular), celular, porRevisar };
  });

  /** Cómo le va cada día de la semana: días, a tiempo, atrasos, sin marcas y a qué hora llega. */
  readonly porSemana = computed(() => {
    const filas = this.filas().filter((f) => f.dia.fecha <= this.hoy && f.dia.laborable && !f.dia.permiso);
    const orden = [1, 2, 3, 4, 5, 6, 0];
    return orden
      .map((ds) => {
        const del = filas.filter((f) => diaSemana(f.dia.fecha) === ds);
        const conMarca = del.filter((f) => f.dia.nMarcas > 0);
        const atrasos = conMarca.filter((f) => f.atraso > 0).length;
        const faltas = del.length - conMarca.length;
        const llegada = promedio(conMarca.map((f) => this.minutosMarca(f.dia, 'entrada_jornada')).filter((x): x is number => x !== null));
        return {
          ds,
          nombre: DIAS[ds]!,
          dias: del.length,
          aTiempo: conMarca.length - atrasos,
          atrasos,
          faltas,
          llegada: llegada === null ? '' : horaDeMinutos(llegada),
          pct: conMarca.length ? Math.round(((conMarca.length - atrasos) / conMarca.length) * 100) : null,
        };
      })
      .filter((x) => x.dias > 0);
  });

  /** La lectura del mes en palabras: lo que RR.HH. miraría primero. */
  readonly lecturas = computed<Lectura[]>(() => {
    const c = this.cifras();
    const filas = this.filas().filter((f) => f.dia.fecha <= this.hoy);
    const laborables = filas.filter((f) => f.dia.laborable && !f.dia.permiso);
    const out: Lectura[] = [];

    // Sin marcas seguidas hasta el último día laborable: lo más urgente
    let seguidos = 0;
    for (let i = laborables.length - 1; i >= 0; i--) {
      if (laborables[i]!.tipo === 'falta') seguidos++;
      else break;
    }
    if (seguidos >= 3) {
      const primero = laborables[laborables.length - seguidos]!;
      out.push({ tono: 'rojo', icono: 'pi-times-circle', texto: `No marca desde el ${Number(primero.numero)}: ${seguidos} días laborables seguidos sin marcas.` });
    } else if (c.faltas) out.push({ tono: 'rojo', icono: 'pi-times-circle', texto: `${c.faltas} ${c.faltas === 1 ? 'día laborable sin marcas' : 'días laborables sin marcas'}.` });

    const revisar = filas.filter((f) => f.tipo === 'revisar').length;
    if (revisar) out.push({ tono: 'naranja', icono: 'pi-exclamation-triangle', texto: `${revisar} ${revisar === 1 ? 'día para revisar' : 'días para revisar'}: marcas incompletas o fuera de lo normal.` });

    // El almuerzo
    const conAlmuerzo = filas.filter((f) => f.celdas['entrada_descanso']);
    const tardeAlmuerzo = conAlmuerzo.filter((f) => f.almuerzoTarde > 0);
    if (tardeAlmuerzo.length >= 3 && tardeAlmuerzo.length * 2 >= conAlmuerzo.length) {
      const prom = Math.round(tardeAlmuerzo.reduce((s, f) => s + f.almuerzoTarde, 0) / tardeAlmuerzo.length);
      out.push({ tono: 'amarillo', icono: 'pi-clock', texto: `Vuelve tarde del almuerzo ${tardeAlmuerzo.length} de ${conAlmuerzo.length} días, ${prom} min en promedio.` });
    }

    // El día flojo de la semana
    const semana = this.porSemana().filter((s) => s.dias >= 2);
    const flojo = [...semana].sort((a, b) => b.atrasos + b.faltas - (a.atrasos + a.faltas))[0];
    if (flojo && flojo.atrasos + flojo.faltas >= 2 && (flojo.atrasos + flojo.faltas) * 2 >= flojo.dias) {
      out.push({ tono: 'amarillo', icono: 'pi-calendar', texto: `${capitalizar(DIAS_PLURAL[flojo.ds]!)} son el día flojo: ${flojo.atrasos + flojo.faltas} de ${flojo.dias} con atraso o sin marcas.` });
    }

    // A qué hora llega y sale
    if (c.horaEntrada !== null && c.espEntrada !== null) {
      const d = Math.round(c.horaEntrada - c.espEntrada);
      out.push({
        tono: d > 0 ? 'amarillo' : 'verde',
        icono: 'pi-sign-in',
        texto: d === 0 ? `Llega a la hora: en promedio a las ${horaDeMinutos(c.horaEntrada)}.` : `Llega en promedio a las ${horaDeMinutos(c.horaEntrada)}, ${Math.abs(d)} min ${d > 0 ? 'después' : 'antes'} del horario (${horaDeMinutos(c.espEntrada)}).`,
      });
    }
    if (c.horaSalida !== null && c.espSalida !== null) {
      const d = Math.round(c.horaSalida - c.espSalida);
      out.push({
        tono: d < 0 ? 'amarillo' : 'verde',
        icono: 'pi-sign-out',
        texto: d === 0 ? `Sale a la hora: en promedio a las ${horaDeMinutos(c.horaSalida)}.` : `Sale en promedio a las ${horaDeMinutos(c.horaSalida)}, ${Math.abs(d)} min ${d > 0 ? 'después' : 'antes'} del horario (${horaDeMinutos(c.espSalida)}).`,
      });
    }

    // Racha a tiempo
    let racha = 0;
    for (let i = laborables.length - 1; i >= 0; i--) {
      const f = laborables[i]!;
      if (f.dia.nMarcas > 0 && f.atraso === 0) racha++;
      else break;
    }
    if (racha >= 5) out.push({ tono: 'verde', icono: 'pi-check-circle', texto: `Lleva ${racha} días laborables seguidos llegando a tiempo.` });

    // Contra el mes anterior
    const ca = this.contraAnterior();
    if (ca?.puntualidad !== null && ca?.puntualidad !== undefined && c.puntualidad !== null) {
      const d = ca.puntualidad;
      out.push({
        tono: d < 0 ? 'amarillo' : 'azul',
        icono: 'pi-chart-line',
        texto: d === 0 ? `Misma puntualidad que en ${this.nombreMesAnterior()} (${c.puntualidad} %).` : `Puntualidad ${c.puntualidad} %: ${Math.abs(d)} ${Math.abs(d) === 1 ? 'punto' : 'puntos'} ${d > 0 ? 'más' : 'menos'} que en ${this.nombreMesAnterior()}.`,
      });
    }

    const dm = this.dondeMarco();
    if (dm.celular) out.push({ tono: 'azul', icono: 'pi-mobile', texto: `${dm.celular} ${dm.celular === 1 ? 'marca' : 'marcas'} desde el celular${dm.porRevisar ? `, ${dm.porRevisar} por revisar` : ''}.` });

    return out.slice(0, 6);
  });

  // ---------- el detalle de un día ----------

  readonly verDia = signal<FilaDia | null>(null);
  readonly marcasCel = signal<MarcaCel[]>([]);
  readonly cargandoCel = signal(false);
  readonly fotoId = signal<number | null>(null);
  readonly fotoVisible = signal(false);

  abrir(f: FilaDia): void {
    if (f.tipo === 'futuro') return;
    this.verDia.set(f);
    this.marcasCel.set([]);
    const ids = f.dia.delCelular ?? [];
    if (!ids.length) return;
    this.cargandoCel.set(true);
    void Promise.all(ids.map((c) => this.api.get<MarcaCel>(`/marcas-fuera/${c.id}`).catch(() => null)))
      .then((lista) => {
        if (this.verDia()?.dia.fecha === f.dia.fecha) this.marcasCel.set(lista.filter((m): m is MarcaCel => !!m));
      })
      .finally(() => this.cargandoCel.set(false));
  }

  cerrar(): void {
    this.verDia.set(null);
  }

  /** Las cuatro marcas esperadas del día con lo que pasó en cada una. */
  marcasDelDia(dia: DiaReporteDto): Array<{ rol: string; etiqueta: string; esperado: string; marca: string; diff: string; mal: boolean; celular: { id: number; estado: string } | null }> {
    return dia.asignaciones.map((a) => {
      const { minutos: min, tarde } = this.desvio(dia, a.rol);
      return {
        rol: a.rol,
        etiqueta: ROL[a.rol] ?? a.rol,
        esperado: hhmm(a.esperado),
        marca: a.marca ? hhmm(a.marca) : '',
        diff: !a.marca ? 'sin marca' : min > 0 ? `${min} min ${tarde ? 'tarde' : 'antes'}` : 'a tiempo',
        mal: !a.marca || min > 0,
        celular: a.marca ? (dia.delCelular?.find((c) => c.hora === a.marca) ?? null) : null,
      };
    });
  }

  verFoto(id: number): void {
    this.fotoId.set(id);
    this.fotoVisible.set(true);
  }

  fotoDe(m: MarcaCel): string | null {
    return m.foto ? `/api/v1${m.foto}` : null;
  }

  editarDia(): void {
    const f = this.verDia();
    if (!f) return;
    this.verDia.set(null);
    this.editar.emit(f.dia);
  }

  // ---------- observaciones ----------

  readonly editandoObs = signal(false);
  readonly textoObs = signal('');
  readonly guardandoObs = signal(false);

  abrirObs(): void {
    this.textoObs.set(this.emp().observaciones ?? '');
    this.editandoObs.set(true);
  }

  async guardarObs(): Promise<void> {
    this.guardandoObs.set(true);
    try {
      await this.api.patch(`/empleados/${this.emp().empleadoId}`, { observaciones: this.textoObs().trim() || null });
      this.editandoObs.set(false);
      this.toast.add({ severity: 'success', summary: 'Observaciones guardadas' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: e instanceof HttpErrorResponse ? e.error?.message : undefined });
    } finally {
      this.guardandoObs.set(false);
    }
  }

  // ---------- textos ----------

  horas(n: number): string {
    const min = Math.round(Math.abs(n) * 60);
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${h}:${String(m).padStart(2, '0')}`;
  }

  balanceTexto(n: number): string {
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${this.horas(n)}`;
  }

  /** "+5", "−3", "0" con el signo tipográfico. */
  signo(n: number): string {
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
  }

  horaDe(min: number | null): string {
    return min === null ? '—' : horaDeMinutos(min);
  }

  fechaLarga(iso: string): string {
    const d = new Date(`${iso}T12:00:00`);
    return capitalizar(d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }));
  }

  nombreBonito(): string {
    return bonito(this.emp().nombre);
  }

  /** El mes en formato YYYY-MM para el enlace a Descuentos. */
  mesParam(): string {
    return this.desde().slice(0, 7);
  }
}

/** La fecha local (Bolivia), no la UTC: de noche cambiaría de día antes de tiempo. */
function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function diaSemana(fecha: string): number {
  return new Date(`${fecha}T12:00:00`).getDay();
}
function hhmm(h: string): string {
  return h ? h.slice(0, 5) : '';
}
function minutos(h: string): number {
  const [hh, mm] = h.split(':').map(Number);
  return (hh ?? 0) * 60 + (mm ?? 0);
}
function horaDeMinutos(min: number): string {
  const m = Math.round(min);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function promedio(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}
/** El valor más repetido (el primero si empatan). */
function moda(xs: number[]): number | null {
  if (!xs.length) return null;
  const cuenta = new Map<number, number>();
  for (const x of xs) cuenta.set(x, (cuenta.get(x) ?? 0) + 1);
  return [...cuenta.entries()].sort((p, q) => q[1] - p[1])[0]![0];
}
function fechaCorta(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}
function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}
function mesAnterior(desde: string): string {
  const [y, m] = desde.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 2, 1)).toISOString().slice(0, 7);
}
/** Del 1 al último día del mes, o hasta hoy si el mes está en curso. */
function rangoDeMes(mes: string, hoy: string): { desde: string; hasta: string } {
  const [y, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
  return { desde: `${mes}-01`, hasta: ultimo < hoy ? ultimo : hoy };
}
