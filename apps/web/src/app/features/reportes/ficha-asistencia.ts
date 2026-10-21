import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { Avatar } from '../../core/avatar';
import { TIPO_LABEL } from '../permisos/permiso-modelo';
import { bonito } from '../empleados/persona-modelo';
import { MarcaFueraDialog } from '../marcas-fuera/marca-fuera-dialog';

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const ROL: Record<string, string> = {
  entrada_jornada: 'Entrada',
  salida_descanso: 'Salida al descanso',
  entrada_descanso: 'Vuelta del descanso',
  salida_jornada: 'Salida',
};

type TipoFila = 'laborable' | 'libre' | 'feriado' | 'permiso' | 'falta' | 'futuro' | 'revisar';

interface FilaDia {
  dia: DiaReporteDto;
  numero: string;
  semana: string;
  tipo: TipoFila;
  /** "Feriado · Todos Santos", "Permiso · Vacación", "Libre", "Sin marcas"… */
  nota: string;
  turno: string;
  entrada: string;
  salida: string;
  horas: number;
  balance: number | null;
  atraso: number;
  temprano: number;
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

/**
 * La ficha de asistencia de una persona en pantalla (2026-10-21, ADR-081): el desempeño del
 * mes en asistencia y puntualidad, como el timesheet de Bizneo pero con lo nuestro. A la
 * izquierda quién es, los días con observaciones, las ausencias y dónde marcó; arriba el mes y
 * las cifras (puntualidad, horas, balance, atraso); abajo el día por día. Tocar un día abre el
 * detalle con las marcas, las del celular con su foto y el mapa, y "Editar marcas". La hoja para
 * imprimir es la ficha de siempre (`app-ficha-empleado`), en otra página.
 */
@Component({
  selector: 'app-ficha-asistencia',
  imports: [FormsModule, RouterLink, ButtonModule, DialogModule, Avatar, MarcaFueraDialog],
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

  // ---------- el mes ----------

  readonly tituloMes = computed(() => {
    const d = this.desde();
    const h = this.hasta();
    if (d.slice(0, 7) === h.slice(0, 7) && d.endsWith('-01')) return `${capitalizar(MESES[Number(d.slice(5, 7)) - 1]!)} ${d.slice(0, 4)}`;
    return `${fechaCorta(d)} al ${fechaCorta(h)}`;
  });
  readonly esMesActual = computed(() => this.desde().slice(0, 7) >= this.hoy.slice(0, 7));

  mover(delta: number): void {
    const [y, m] = this.desde().split('-').map(Number);
    const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
    this.rango.emit(rangoDeMes(d.toISOString().slice(0, 7), this.hoy));
  }

  irAHoy(): void {
    this.rango.emit(rangoDeMes(this.hoy.slice(0, 7), this.hoy));
  }

  // ---------- las filas ----------

  readonly filas = computed<FilaDia[]>(() => this.emp().dias.map((dia) => this.fila(dia)));

  private fila(dia: DiaReporteDto): FilaDia {
    const futuro = dia.fecha > this.hoy;
    const marcas = this.marcasDe(dia);
    const conMarcas = dia.nMarcas > 0;
    let tipo: TipoFila = 'laborable';
    let nota = '';
    if (futuro && !conMarcas) tipo = 'futuro';
    else if (dia.feriadoNombre && !conMarcas) {
      tipo = 'feriado';
      nota = `Feriado · ${dia.feriadoNombre}`;
    } else if (dia.permiso && !conMarcas) {
      tipo = 'permiso';
      nota = `Permiso · ${this.etiquetaPermiso(dia)}`;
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
    // Con horario, la entrada y la salida son las del horario; sin horario, la primera y la última marca
    const conHorario = dia.asignaciones.length > 0;
    const entrada = conHorario ? (this.asignacion(dia, 'entrada_jornada')?.marca ?? '') : (marcas[0] ?? '');
    const salida = conHorario ? (this.asignacion(dia, 'salida_jornada')?.marca ?? '') : marcas.length > 1 ? marcas[marcas.length - 1]! : '';
    const esperadas = dia.horasEsperadas ?? 0;
    return {
      dia,
      numero: dia.fecha.slice(8, 10),
      semana: DIAS[diaSemana(dia.fecha)]!,
      tipo,
      nota,
      turno: dia.turnoNombre ?? (dia.asignaciones.length ? 'Horario' : ''),
      entrada: hhmm(entrada),
      salida: hhmm(salida),
      horas: dia.horasTrabajadas,
      balance: conMarcas && dia.laborable && esperadas > 0 && dia.horasTrabajadas > 0 ? redondear(dia.horasTrabajadas - esperadas) : null,
      atraso: dia.retrasoMin,
      temprano: dia.saleTempranoMin,
      celular: dia.delCelular?.length ?? 0,
      extras: dia.extrasSalidaHoras ?? dia.extrasHoras,
    };
  }

  /** Todas las marcas del día ordenadas (HH:MM:SS): las asignadas y las huérfanas. */
  private marcasDe(dia: DiaReporteDto): string[] {
    return [...dia.asignaciones.map((a) => a.marca).filter((m): m is string => !!m), ...dia.huerfanas].sort();
  }

  asignacion(dia: DiaReporteDto, rol: string) {
    return dia.asignaciones.find((a) => a.rol === rol) ?? null;
  }

  /** "Vacacion", "Permiso con goce de haber", "Licencia medica"… y "Permiso · Otro" cuando el tipo no lo dice. */
  etiquetaPermiso(dia: DiaReporteDto): string {
    const t = TIPO_LABEL[dia.permisoTipo ?? ''];
    if (!t) return 'Permiso aprobado';
    return /^(Permiso|Vacacion|Licencia)/.test(t) ? t : `Permiso · ${t}`;
  }

  // ---------- las cifras del mes ----------

  readonly cifras = computed(() => {
    const dias = this.emp().dias.filter((d) => d.fecha <= this.hoy);
    const laborables = dias.filter((d) => d.laborable && !d.permiso);
    const conMarca = laborables.filter((d) => d.nMarcas > 0);
    const atrasos = conMarca.filter((d) => d.retrasoMin > 0);
    const esperadas = redondear(laborables.reduce((s, d) => s + (d.horasEsperadas ?? 0), 0));
    const trabajadas = redondear(dias.reduce((s, d) => s + d.horasTrabajadas, 0));
    const r = this.emp().resumen;
    return {
      puntualidad: conMarca.length ? Math.round(((conMarca.length - atrasos.length) / conMarca.length) * 100) : null,
      aTiempo: conMarca.length - atrasos.length,
      conMarca: conMarca.length,
      trabajadas,
      esperadas,
      balance: redondear(trabajadas - esperadas),
      atrasoMin: r.retrasoMinutos,
      atrasoDias: r.retrasoCantidad,
      extras: redondear(dias.reduce((s, d) => s + (d.extrasSalidaHoras ?? d.extrasHoras), 0)),
    };
  });

  /** "Días con observaciones", como Bizneo: atrasos, salidas temprano, sin marcas, para revisar, horas extra. */
  readonly observaciones = computed(() => {
    const f = this.filas().filter((x) => x.dia.fecha <= this.hoy);
    return [
      { clave: 'atrasos', texto: 'Llegó tarde', n: f.filter((x) => x.atraso > 0).length, tono: 'amarillo' },
      { clave: 'temprano', texto: 'Salió temprano', n: f.filter((x) => x.temprano > 0).length, tono: 'amarillo' },
      { clave: 'extras', texto: 'Horas de más (después de la salida)', n: f.filter((x) => x.extras > 0).length, tono: 'verde' },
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
    return { biometrico: Math.max(0, total - celular), celular, porRevisar, diasCelular: dias.filter((d) => d.delCelular?.length).length };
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
      let minutos = 0;
      let tarde = true;
      if (a.rol === 'entrada_jornada') minutos = dia.retrasoMin;
      else if (a.rol === 'entrada_descanso') minutos = dia.regresoTardeAlmuerzoMin;
      else if (a.rol === 'salida_descanso') {
        minutos = dia.saleTempranoAlmuerzoMin;
        tarde = false;
      } else if (a.rol === 'salida_jornada') {
        minutos = dia.saleTempranoMin;
        tarde = false;
      }
      return {
        rol: a.rol,
        etiqueta: ROL[a.rol] ?? a.rol,
        esperado: hhmm(a.esperado),
        marca: a.marca ? hhmm(a.marca) : '',
        diff: !a.marca ? 'sin marca' : minutos > 0 ? `${minutos} min ${tarde ? 'tarde' : 'antes'}` : 'a tiempo',
        mal: !a.marca || minutos > 0,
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

  fechaLarga(iso: string): string {
    const d = new Date(`${iso}T12:00:00`);
    return capitalizar(d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }));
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
function hhmm(h: string): string {
  return h ? h.slice(0, 5) : '';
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
/** Del 1 al último día del mes, o hasta hoy si el mes está en curso. */
function rangoDeMes(mes: string, hoy: string): { desde: string; hasta: string } {
  const [y, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
  return { desde: `${mes}-01`, hasta: ultimo < hoy ? ultimo : hoy };
}
