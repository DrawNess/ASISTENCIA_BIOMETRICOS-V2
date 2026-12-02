import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { Avatar } from '../../core/avatar';
import { TIPO_LABEL } from '../permisos/permiso-modelo';
import { bonito } from '../empleados/persona-modelo';
import { saldoActivo, type MisVacacionesDto, type VacacionesDto } from '../vacaciones/vacaciones-modelo';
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
  // Un permiso por horas en medio de un bloque (ADR-096)
  salida_permiso: 'Sale con permiso',
  entrada_permiso: 'Vuelve del permiso',
};
/** El color de cada tipo de ausencia en el calendario y en las listas (clase CSS). */
const CLASE_TIPO: Record<string, string> = {
  vacacion: 'vacacion',
  a_cuenta_vacacion: 'acuenta',
  permiso_goce: 'goce',
  // Se paga normal (ADR-107): el mismo color que el permiso con goce.
  compensacion: 'goce',
  // Medio dia de cumpleanos (ADR-128): con goce.
  cumpleanos: 'goce',
  permiso_sin_goce: 'singoce',
  licencia_medica: 'licencia',
};

type TipoFila = 'laborable' | 'libre' | 'feriado' | 'permiso' | 'falta' | 'futuro' | 'revisar';

/** Una marca en una celda de la tabla: la hora, si está mal y si vino del celular. */
interface Celda {
  hora: string;
  mal: boolean;
  celular: boolean;
  /** "12 min tarde", "5 min antes"… para el title. */
  nota: string;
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
  celular: number;
  extras: number;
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

/** Un día del calendario anual de ausencias. */
interface DiaCal {
  fecha: string;
  numero: number;
  clase: string;
  titulo: string;
  hoy: boolean;
  libre: boolean;
}

interface MesCal {
  nombre: string;
  /** Casillas vacías antes del día 1 (la semana empieza en lunes). */
  huecos: number[];
  dias: DiaCal[];
}

/** Un día con ausencia del año (permiso aprobado o feriado), de donde salga. */
interface DiaAusencia {
  fecha: string;
  permisoTipo: string | null;
  feriadoNombre: string | null;
}

/** Una solicitud propia (`GET /permisos/mios`): lo que hace falta para el calendario y los pendientes. */
interface SolicitudMia {
  tipo: string;
  fechaDesde: string;
  fechaHasta: string;
  estado: string;
}

type Vista = 'datos' | 'asistencia' | 'vacaciones';

/**
 * La ficha de asistencia de una persona en pantalla (2026-10-21, ADR-081), limpia como el
 * timesheet de Bizneo pero con lo nuestro: a la izquierda quién es y los resúmenes; a la derecha
 * el mes, la tira de cifras, el día por día con las cuatro marcas y el atraso, y abajo el informe
 * rápido en palabras. Un segundo apartado, "Vacaciones", muestra el saldo y el calendario del año
 * con las ausencias por tipo. Tocar un día de asistencia abre el detalle con las marcas, las del
 * celular con su foto y el mapa, y "Editar marcas". La hoja para imprimir es la ficha de siempre
 * (`app-ficha-empleado`), en otra página.
 */
@Component({
  selector: 'app-ficha-asistencia',
  imports: [FormsModule, RouterLink, ButtonModule, DialogModule, Avatar, MarcaFueraDialog],
  templateUrl: './ficha-asistencia.html',
})
export class FichaAsistencia {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly emp = input.required<EmpleadoReporteDto>();
  readonly desde = input.required<string>();
  readonly hasta = input.required<string>();
  /** 'rrhh' mira a otra persona (Reportes); 'propio' es la persona viendo lo suyo (Mi perfil), con lo que la API deja ver (ADR-076). */
  readonly modo = input<'rrhh' | 'propio'>('rrhh');
  /** Con el apartado "Datos" (lo que se proyecta adentro): Mi perfil. */
  readonly conDatos = input(false);
  /** Para la tarjeta de la persona: el cargo y a quién reporta, si se saben. */
  readonly cargo = input<string | null>(null);
  readonly reportaA = input<string | null>(null);
  /** La línea que acompaña al apartado Datos ("Lo que puedes cambiar lleva Editar…"). */
  readonly notaDatos = input<string>('');
  /** No se puede ir antes de esta fecha (sin `asistencia.historial`, el 1 del mes en curso). */
  readonly desdeMinimo = input<string | null>(null);
  /** Puede editar las marcas (abre el editor desde el día). */
  readonly editable = input(false);
  /** Puede editar las observaciones del empleado. */
  readonly puedeEditarDatos = input(false);
  /** Puede registrar vacaciones y ver el kardex (vacaciones.gestionar). */
  readonly gestionaVacaciones = input(false);
  /**
   * Con el apartado Asistencia (el dia por dia con marcas y minutos). Un jefe de area no lo
   * tiene (ADR-086): solo ve el calendario de vacaciones y permisos de su gente.
   */
  readonly verAsistencia = input(true);
  /** Lo propio sin `vacaciones.ver` (ADR-110): ni saldo ni tomados, solo cuántas solicitudes esperan. */
  readonly verVacaciones = input(true);
  readonly editar = output<DiaReporteDto>();
  readonly cambio = output<void>();
  readonly imprimir = output<void>();
  /** El apartado que se está viendo, para que el padre esconda lo que es solo de asistencia. */
  readonly cambioVista = output<Vista>();
  /** Cambio de mes desde las flechas: el padre vuelve a cargar. */
  readonly rango = output<{ desde: string; hasta: string }>();

  readonly hoy = hoyIso();
  readonly ROL = ROL;
  readonly ROLES = ['entrada_jornada', 'salida_descanso', 'entrada_descanso', 'salida_jornada'];

  // ---------- el apartado: asistencia o vacaciones ----------

  readonly vista = signal<Vista>(vistaInicial(this.ruta.snapshot.queryParamMap.get('vista'), this.ruta.snapshot.queryParamMap.has('vista')));
  private readonly vistaPorDefecto = effect(() => {
    // Mi perfil abre en "Datos" cuando la URL no dice otra cosa
    if (this.conDatos() && !this.ruta.snapshot.queryParamMap.has('vista')) untracked(() => this.vista.set('datos'));
    // Sin el apartado Asistencia, lo unico que hay es Vacaciones
    if (!this.verAsistencia()) untracked(() => this.vista.set('vacaciones'));
  });

  cambiarVista(v: Vista): void {
    if (!this.verAsistencia()) v = 'vacaciones';
    this.vista.set(v);
    this.cambioVista.emit(v);
    const porDefecto: Vista = !this.verAsistencia() ? 'vacaciones' : this.conDatos() ? 'datos' : 'asistencia';
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { vista: v === porDefecto ? null : v }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  readonly esPropio = computed(() => this.modo() === 'propio');
  /** La flecha al mes anterior se apaga cuando no hay historial para ver (ADR-076). */
  readonly puedeIrAtras = computed(() => {
    const min = this.desdeMinimo();
    return !min || this.desde() > min;
  });

  // ---------- el mes ----------

  readonly tituloMes = computed(() => {
    const d = this.desde();
    const h = this.hasta();
    if (d.slice(0, 7) === h.slice(0, 7) && d.endsWith('-01')) return `${capitalizar(MESES[Number(d.slice(5, 7)) - 1]!)} ${d.slice(0, 4)}`;
    return `${fechaCorta(d)} al ${fechaCorta(h)}`;
  });
  readonly esMesActual = computed(() => this.desde().slice(0, 7) >= this.hoy.slice(0, 7));
  /** "1 – 21 de octubre de 2026" */
  readonly periodoTexto = computed(() => {
    const d = this.desde();
    const h = this.hasta();
    const mes = MESES[Number(h.slice(5, 7)) - 1]!;
    if (d.slice(0, 7) === h.slice(0, 7)) return `${Number(d.slice(8, 10))} – ${Number(h.slice(8, 10))} de ${mes} de ${h.slice(0, 4)}`;
    return `${Number(d.slice(8, 10))} de ${MESES[Number(d.slice(5, 7)) - 1]} – ${Number(h.slice(8, 10))} de ${mes} de ${h.slice(0, 4)}`;
  });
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
    const propio = this.esPropio();
    const min = this.desdeMinimo();
    untracked(() => {
      this.anterior.set(null);
      const r = rangoDeMes(mes, '9999-12-31');
      // Sin historial no hay mes anterior que comparar
      if (min && r.hasta < min) return;
      void this.reporteDe(propio, id, r.desde, r.hasta)
        .then((e) => {
          if (this.emp().empleadoId === id && mesAnterior(this.desde()) === mes) this.anterior.set(e);
        })
        .catch(() => undefined);
    });
  });

  /** El reporte de un período: por Reportes (RR.HH.) o por /mi-asistencia (lo propio). */
  private async reporteDe(propio: boolean, id: number, desde: string, hasta: string): Promise<EmpleadoReporteDto | null> {
    if (propio) {
      const r = await this.api.get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', { desde, hasta });
      return r.empleado;
    }
    const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde, hasta, empleadoId: id });
    return r.empleados[0] ?? null;
  }

  // ---------- las filas ----------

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
    } else if (dia.asueto?.diaCompleto && !conMarcas) {
      // Asueto del ERP (ADR-123): como un feriado, con su motivo.
      tipo = 'feriado';
      nota = `Asueto · ${dia.asueto.detalle ?? dia.asueto.nombre}`;
    } else if (dia.permiso && !conMarcas) {
      tipo = 'permiso';
      nota = this.notaPermiso(dia);
    } else if (!dia.laborable && !conMarcas) {
      tipo = 'libre';
      nota = 'Libre';
    } else if (dia.laborable && !conMarcas) {
      tipo = 'falta';
      nota = dia.permisoParcial ? `Sin marcas · ${this.notaParcial(dia)}` : 'Sin marcas';
    } else if (dia.revisar) {
      tipo = 'revisar';
      nota = 'Para revisar';
    } else if (dia.permiso) nota = this.notaPermiso(dia);
    else if (dia.permisoParcial) nota = this.notaParcial(dia);
    else if (dia.feriadoNombre) nota = `Feriado trabajado · ${dia.feriadoNombre}`;
    else if (dia.asueto) nota = dia.asueto.diaCompleto ? `Asueto trabajado · ${dia.asueto.detalle ?? dia.asueto.nombre}` : `Asueto de ${dia.asueto.horaDesde} a ${dia.asueto.horaHasta} · ${dia.asueto.detalle ?? dia.asueto.nombre}`;
    else if (!dia.laborable) nota = 'Día libre trabajado';
    else if (dia.horasTrabajadas === 0 && dia.asignaciones.length) nota = 'Marcas incompletas';
    // El horario especial de RR.HH. (ADR-138): el turno ya es el suyo; se dice el motivo.
    if (dia.horarioEspecial) nota = nota ? `${nota} · Horario especial · ${dia.horarioEspecial.motivo}` : `Horario especial · ${dia.horarioEspecial.motivo}`;
    // La tolerancia de un dia que puso RR.HH. (ADR-134): se dice por que el atraso es menor.
    const t = dia.tolerancia;
    if (t && conMarcas && dia.laborable) {
      const tol = `Tolerancia ${t.minutos === null ? 'de todo el día' : `de ${t.minutos} min`} · ${t.motivo}`;
      nota = nota ? `${nota} · ${tol}` : tol;
    }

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
      celular: dia.delCelular?.length ?? 0,
      extras: dia.extrasSalidaHoras ?? dia.extrasHoras,
    };
  }

  /** Cuántos minutos se desvió esa marca del horario y hacia dónde (lo que ya calculó el motor). */
  private desvio(dia: DiaReporteDto, rol: string): { minutos: number; tarde: boolean } {
    if (rol === 'entrada_jornada') return { minutos: dia.retrasoMin, tarde: true };
    if (rol === 'entrada_descanso') return { minutos: dia.regresoTardeAlmuerzoMin, tarde: true };
    if (rol === 'salida_descanso') return { minutos: dia.saleTempranoAlmuerzoMin, tarde: false };
    return { minutos: dia.saleTempranoMin, tarde: false };
  }

  /** "Permiso con goce de haber · de 16:00 a 18:30" o "Vacacion · medio día por la tarde" (ADR-096). */
  notaParcial(dia: DiaReporteDto): string {
    const p = dia.permisoParcial;
    if (!p) return '';
    const cuanto = p.mitad ? `medio día por la ${p.mitad === 'manana' ? 'mañana' : 'tarde'}` : `de ${p.desde} a ${p.hasta}`;
    return `${this.etiquetaPermiso(dia)} · ${cuanto}`;
  }

  /** El permiso del día entero, o las dos mitades: "Medio día de cumpleaños por la mañana · Permiso con goce por la tarde". */
  notaPermiso(dia: DiaReporteDto): string {
    const otro = dia.permisoOtro;
    if (!otro) return this.etiquetaPermiso(dia);
    return `${this.etiquetaPermiso(dia)} por la mañana · ${this.etiquetaPermiso({ permisoTipo: otro.tipo })} por la tarde`;
  }

  /** "Vacacion", "Permiso con goce de haber", "Licencia medica"… y "Permiso · Otro" cuando el tipo no lo dice. */
  etiquetaPermiso(dia: { permisoTipo: string | null }): string {
    const t = TIPO_LABEL[dia.permisoTipo ?? ''];
    if (!t) return 'Permiso aprobado';
    return /^(Permiso|Vacacion|Licencia)/.test(t) ? t : `Permiso · ${t}`;
  }

  claseTipo(tipo: string | null): string {
    return CLASE_TIPO[tipo ?? ''] ?? 'otro';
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
    // El horario de siempre es el más repetido (no el promedio: los sábados cortos lo corrían)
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
      extras: redondear(dias.reduce((s, d) => s + (d.extrasSalidaHoras ?? d.extrasHoras), 0)),
      horaEntrada,
      horaSalida,
      espEntrada,
      espSalida,
    };
  }

  readonly cifras = computed(() => this.medir(this.emp(), this.hoy));
  readonly cifrasAnterior = computed(() => {
    const a = this.anterior();
    return a ? this.medir(a, this.hoy) : null;
  });

  private minutosMarca(d: DiaReporteDto, rol: string): number | null {
    const a = d.asignaciones.find((x) => x.rol === rol);
    return a?.marca ? minutos(a.marca) : null;
  }
  private minutosEsperado(d: DiaReporteDto, rol: string): number | null {
    const a = d.asignaciones.find((x) => x.rol === rol);
    return a?.marca ? minutos(a.esperado) : null;
  }

  // ---------- los resúmenes del lado ----------

  /** "Días con observaciones", como Bizneo, con lo nuestro: también el almuerzo. */
  readonly observaciones = computed(() => {
    const f = this.filas().filter((x) => x.dia.fecha <= this.hoy);
    return [
      { clave: 'atrasos', texto: 'Llegó tarde', n: f.filter((x) => x.atraso > 0).length, icono: 'pi-clock', tono: 'amarillo' },
      { clave: 'temprano', texto: 'Salió antes', n: f.filter((x) => x.temprano > 0).length, icono: 'pi-sign-out', tono: 'amarillo' },
      { clave: 'almuerzo', texto: 'Volvió tarde del almuerzo', n: f.filter((x) => x.almuerzoTarde > 0).length, icono: 'pi-stopwatch', tono: 'amarillo' },
      { clave: 'extras', texto: 'Se quedó después de la salida', n: f.filter((x) => x.extras > 0).length, icono: 'pi-plus-circle', tono: 'verde' },
      { clave: 'faltas', texto: 'Sin marcas', n: f.filter((x) => x.tipo === 'falta').length, icono: 'pi-times-circle', tono: 'rojo' },
      { clave: 'revisar', texto: 'Para revisar', n: f.filter((x) => x.tipo === 'revisar').length, icono: 'pi-exclamation-triangle', tono: 'naranja' },
    ];
  });

  readonly ausencias = computed(() => this.ausenciasDe(this.emp().dias));

  /** Las ausencias por tipo de un conjunto de días (el mes o el año). */
  private ausenciasDe(dias: DiaReporteDto[]) {
    const porPermiso = new Map<string, { texto: string; n: number; clase: string }>();
    for (const d of dias) {
      if (!d.permiso) continue;
      const t = this.etiquetaPermiso(d);
      const x = porPermiso.get(t) ?? { texto: t, n: 0, clase: this.claseTipo(d.permisoTipo) };
      x.n++;
      porPermiso.set(t, x);
    }
    const lista = [...porPermiso.values()];
    const feriados = dias.filter((d) => d.feriadoNombre && d.nMarcas === 0).length;
    if (feriados) lista.push({ texto: 'Feriados', n: feriados, clase: 'feriado' });
    return lista;
  }

  readonly dondeMarco = computed(() => {
    const dias = this.emp().dias;
    const celular = dias.reduce((s, d) => s + (d.delCelular?.length ?? 0), 0);
    const total = dias.reduce((s, d) => s + d.nMarcas, 0);
    const porRevisar = dias.reduce((s, d) => s + (d.delCelular?.filter((c) => c.estado === 'por_revisar').length ?? 0), 0);
    return { biometrico: Math.max(0, total - celular), celular, porRevisar };
  });

  /** Cómo le va cada día de la semana (para el informe: el día flojo). */
  private readonly porSemana = computed(() => {
    const filas = this.filas().filter((f) => f.dia.fecha <= this.hoy && f.dia.laborable && !f.dia.permiso);
    return [1, 2, 3, 4, 5, 6, 0]
      .map((ds) => {
        const del = filas.filter((f) => diaSemana(f.dia.fecha) === ds);
        const conMarca = del.filter((f) => f.dia.nMarcas > 0);
        const atrasos = conMarca.filter((f) => f.atraso > 0).length;
        return { ds, dias: del.length, atrasos, faltas: del.length - conMarca.length };
      })
      .filter((x) => x.dias > 0);
  });

  /** El informe rápido: lo que RR.HH. miraría primero, en palabras. */
  readonly lecturas = computed<Lectura[]>(() => {
    const c = this.cifras();
    const filas = this.filas().filter((f) => f.dia.fecha <= this.hoy);
    const laborables = filas.filter((f) => f.dia.laborable && !f.dia.permiso);
    const out: Lectura[] = [];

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

    if (c.atrasoMin > 0) out.push({ tono: 'amarillo', icono: 'pi-clock', texto: `${c.atrasoMin} minutos de atraso en ${c.atrasoDias} ${c.atrasoDias === 1 ? 'día' : 'días'}.` });

    const conAlmuerzo = filas.filter((f) => f.celdas['entrada_descanso']);
    const tardeAlmuerzo = conAlmuerzo.filter((f) => f.almuerzoTarde > 0);
    if (tardeAlmuerzo.length >= 3 && tardeAlmuerzo.length * 2 >= conAlmuerzo.length) {
      const prom = Math.round(tardeAlmuerzo.reduce((s, f) => s + f.almuerzoTarde, 0) / tardeAlmuerzo.length);
      out.push({ tono: 'amarillo', icono: 'pi-stopwatch', texto: `Vuelve tarde del almuerzo ${tardeAlmuerzo.length} de ${conAlmuerzo.length} días, ${prom} min en promedio.` });
    }

    const semana = this.porSemana().filter((s) => s.dias >= 2);
    const flojo = [...semana].sort((a, b) => b.atrasos + b.faltas - (a.atrasos + a.faltas))[0];
    if (flojo && flojo.atrasos + flojo.faltas >= 2 && (flojo.atrasos + flojo.faltas) * 2 >= flojo.dias) {
      out.push({ tono: 'amarillo', icono: 'pi-calendar', texto: `${capitalizar(DIAS_PLURAL[flojo.ds]!)} son el día flojo: ${flojo.atrasos + flojo.faltas} de ${flojo.dias} con atraso o sin marcas.` });
    }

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

    let racha = 0;
    for (let i = laborables.length - 1; i >= 0; i--) {
      const f = laborables[i]!;
      if (f.dia.nMarcas > 0 && f.atraso === 0) racha++;
      else break;
    }
    if (racha >= 5) out.push({ tono: 'verde', icono: 'pi-check-circle', texto: `Lleva ${racha} días laborables seguidos llegando a tiempo.` });

    const a = this.cifrasAnterior();
    if (a && a.conMarca >= 3 && c.conMarca >= 3 && a.puntualidad !== null && c.puntualidad !== null) {
      const d = c.puntualidad - a.puntualidad;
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

  // ---------- vacaciones: el saldo y el calendario del año ----------

  readonly anioHoy = Number(this.hoy.slice(0, 4));
  readonly anio = signal(this.anioHoy);
  readonly anual = signal<EmpleadoReporteDto | null>(null);
  readonly vac = signal<VacacionesDto | null>(null);
  /** Las solicitudes propias (modo propio): pintan el año entero aunque la asistencia pasada esté cerrada. */
  readonly mias = signal<SolicitudMia[]>([]);
  readonly pendientes = signal<number | null>(null);
  readonly cargandoVac = signal(false);

  private readonly cargaVacaciones = effect(() => {
    if (this.vista() !== 'vacaciones') return;
    const id = this.emp().empleadoId;
    const anio = this.anio();
    untracked(() => void this.cargarVacaciones(id, anio));
  });

  private async cargarVacaciones(id: number, anio: number): Promise<void> {
    this.cargandoVac.set(true);
    try {
      const propio = this.esPropio();
      if (propio) {
        const [anual, vac, mias] = await Promise.all([
          this.reporteDe(true, id, `${anio}-01-01`, `${anio}-12-31`).catch(() => null),
          this.api.get<MisVacacionesDto>('/vacaciones/mias').catch(() => null),
          this.api.get<SolicitudMia[]>('/permisos/mios').catch(() => [] as SolicitudMia[]),
        ]);
        if (this.emp().empleadoId !== id || this.anio() !== anio) return;
        this.anual.set(anual);
        this.vac.set(vac && vac.vinculado ? vac : null);
        this.mias.set(mias.map((m) => ({ tipo: m.tipo, fechaDesde: m.fechaDesde.slice(0, 10), fechaHasta: m.fechaHasta.slice(0, 10), estado: m.estado })));
        this.pendientes.set(mias.filter((m) => m.estado === 'solicitado' || m.estado === 'aprobado_jefe').length);
        return;
      }
      const [anual, vac, sol, jefe] = await Promise.all([
        this.reporteDe(false, id, `${anio}-01-01`, `${anio}-12-31`),
        this.api.get<VacacionesDto>(`/vacaciones/${id}`).catch(() => null),
        this.api.get<unknown[]>('/permisos/historial', { empleadoId: id, estado: 'solicitado' }).catch(() => []),
        this.api.get<unknown[]>('/permisos/historial', { empleadoId: id, estado: 'aprobado_jefe' }).catch(() => []),
      ]);
      if (this.emp().empleadoId !== id || this.anio() !== anio) return;
      this.anual.set(anual);
      this.vac.set(vac);
      this.pendientes.set(sol.length + jefe.length);
    } finally {
      this.cargandoVac.set(false);
    }
  }

  moverAnio(delta: number): void {
    this.anio.update((a) => a + delta);
  }

  readonly esAnioActual = computed(() => this.anio() === this.anioHoy);

  /** Las cifras de vacaciones: el saldo sin duodécimas, lo de la gestión en curso, lo tomado y lo pendiente (ADR-106). */
  readonly cifrasVac = computed(() => {
    const v = this.vac();
    if (!v) return null;
    const r = v.resumen;
    // Sin `vacaciones.activos` (ADR-106) la API no manda esos números: se muestra lo demás
    const a = saldoActivo(v);
    return {
      conSaldo: !!a,
      saldo: a ? a.saldo : null,
      gestion: a ? (r.enCurso?.ganados ?? null) : null,
      tomados: r.tomados,
      ganados: a ? a.diasActivos : null,
      ingreso: r.fechaIngreso,
      antiguedad: r.antiguedad,
      enCurso: r.enCurso,
    };
  });

  /** Los días con ausencia del año: del reporte y, en lo propio, también de las solicitudes aprobadas. */
  readonly diasAusencia = computed<DiaAusencia[]>(() => {
    const porFecha = new Map<string, DiaAusencia>();
    for (const d of this.anual()?.dias ?? []) if (d.permiso || d.feriadoNombre) porFecha.set(d.fecha, { fecha: d.fecha, permisoTipo: d.permiso ? d.permisoTipo : null, feriadoNombre: d.feriadoNombre });
    const anio = String(this.anio());
    for (const m of this.mias()) {
      if (m.estado !== 'aprobado') continue;
      for (let f = m.fechaDesde; f <= m.fechaHasta; f = sumarDia(f)) {
        if (!f.startsWith(anio)) continue;
        const d = porFecha.get(f);
        if (d?.permisoTipo) continue;
        // Los domingos no se pintan: el pedido los cruza pero no se toman
        if (diaSemana(f) === 0) continue;
        porFecha.set(f, { fecha: f, permisoTipo: m.tipo, feriadoNombre: d?.feriadoNombre ?? null });
      }
    }
    return [...porFecha.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  });

  readonly ausenciasAnio = computed(() => {
    const porPermiso = new Map<string, { texto: string; n: number; clase: string }>();
    let feriados = 0;
    for (const d of this.diasAusencia()) {
      if (d.permisoTipo) {
        const t = this.etiquetaPermiso(d);
        const x = porPermiso.get(t) ?? { texto: t, n: 0, clase: this.claseTipo(d.permisoTipo) };
        x.n++;
        porPermiso.set(t, x);
      } else if (d.feriadoNombre) feriados++;
    }
    const lista = [...porPermiso.values()];
    if (feriados) lista.push({ texto: 'Feriados', n: feriados, clase: 'feriado' });
    return lista;
  });

  /** El calendario del año, mes por mes, con cada día pintado por su tipo de ausencia. */
  readonly calendario = computed<MesCal[]>(() => {
    const a = this.anual();
    if (!a && !this.mias().length) return [];
    const laborable = new Map((a?.dias ?? []).map((d) => [d.fecha, d.laborable]));
    const porFecha = new Map(this.diasAusencia().map((d) => [d.fecha, d]));
    const anio = this.anio();
    return MESES.map((nombre, m) => {
      const ultimo = new Date(Date.UTC(anio, m + 1, 0)).getUTCDate();
      const primero = new Date(Date.UTC(anio, m, 1)).getUTCDay();
      const huecos = Array.from({ length: (primero + 6) % 7 }, (_, i) => i);
      const dias: DiaCal[] = [];
      for (let n = 1; n <= ultimo; n++) {
        const fecha = `${anio}-${String(m + 1).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
        const d = porFecha.get(fecha);
        let clase = '';
        let titulo = '';
        if (d?.permisoTipo) {
          clase = this.claseTipo(d.permisoTipo);
          titulo = this.etiquetaPermiso(d);
        } else if (d?.feriadoNombre) {
          clase = 'feriado';
          titulo = `Feriado · ${d.feriadoNombre}`;
        }
        const lab = laborable.get(fecha);
        // Sin datos del día (meses cerrados, ADR-076) el domingo se muestra como libre, que es lo normal
        const libre = !d && (lab === false || (lab === undefined && diaSemana(fecha) === 0));
        dias.push({ fecha, numero: n, clase, titulo, hoy: fecha === this.hoy, libre });
      }
      return { nombre: capitalizar(nombre), huecos, dias };
    });
  });

  /** Las ausencias del año como tramos: "12 – 15 oct · Permiso a cuenta de vacación · 4 días". */
  readonly tramos = computed(() => {
    const dias = this.diasAusencia().filter((d) => d.permisoTipo);
    const out: Array<{ desde: string; hasta: string; texto: string; clase: string; dias: number }> = [];
    for (const d of dias) {
      const ultimo = out[out.length - 1];
      const texto = this.etiquetaPermiso(d);
      if (ultimo && ultimo.texto === texto && diasEntre(ultimo.hasta, d.fecha) <= 3 && !hayPermisoDistinto(dias, ultimo.hasta, d.fecha)) {
        ultimo.hasta = d.fecha;
        ultimo.dias++;
      } else out.push({ desde: d.fecha, hasta: d.fecha, texto, clase: this.claseTipo(d.permisoTipo), dias: 1 });
    }
    return out.reverse();
  });

  tramoTexto(t: { desde: string; hasta: string }): string {
    const d = `${Number(t.desde.slice(8, 10))} de ${MESES[Number(t.desde.slice(5, 7)) - 1]}`;
    if (t.desde === t.hasta) return d;
    if (t.desde.slice(0, 7) === t.hasta.slice(0, 7)) return `${Number(t.desde.slice(8, 10))} – ${Number(t.hasta.slice(8, 10))} de ${MESES[Number(t.hasta.slice(5, 7)) - 1]}`;
    return `${d} – ${Number(t.hasta.slice(8, 10))} de ${MESES[Number(t.hasta.slice(5, 7)) - 1]}`;
  }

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

  /** "15:39 (falta revisarla)": la marca del celular cuando no se pudo traer su foto. */
  mc(c: { hora: string; estado: string }): string {
    return `${c.hora.slice(0, 5)}${c.estado === 'por_revisar' ? ' (falta revisarla)' : c.estado === 'rechazada' ? ' (rechazada)' : ''}`;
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

  /** 'HH:MM:SS' a 'HH:MM', para las listas del día. */
  readonly hhmmTexto = (h: string): string => hhmm(h);

  horas(n: number): string {
    const min = Math.round(Math.abs(n) * 60);
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${h}:${String(m).padStart(2, '0')}`;
  }

  balanceTexto(n: number): string {
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${this.horas(n)}`;
  }

  /** "126" o "126,5": los días con medio día cuando hace falta. */
  dias(n: number | null): string {
    if (n === null) return '—';
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
  }

  fechaLarga(iso: string): string {
    const d = new Date(`${iso}T12:00:00`);
    return capitalizar(d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }));
  }

  fechaCorta(iso: string | null): string {
    return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—';
  }

  nombreBonito(): string {
    return bonito(this.emp().nombre);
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
function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}
/** Entre dos fechas (sin contarlas) hay algún día con un permiso de otro tipo. */
function hayPermisoDistinto(dias: DiaAusencia[], a: string, b: string): boolean {
  return dias.some((d) => d.fecha > a && d.fecha < b && d.permisoTipo);
}
function sumarDia(f: string): string {
  return new Date(Date.parse(`${f}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
}
function vistaInicial(v: string | null, hayParam: boolean): Vista {
  if (v === 'vacaciones' || v === 'asistencia' || v === 'datos') return v;
  return hayParam ? 'asistencia' : 'asistencia';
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
