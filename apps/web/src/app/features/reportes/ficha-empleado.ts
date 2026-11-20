import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { TIPO_LABEL } from '../permisos/permiso-modelo';
import { MarcaFueraDialog } from '../marcas-fuera/marca-fuera-dialog';

/** Un mes del periodo (el reporte de V1 va mes por mes, una hoja cada uno). */
interface MesReporte {
  label: string;
  dias: DiaReporteDto[];
}

/** Misma paleta del ranking, para que la inicial del avatar sea reconocible. */
const PALETA = [
  '#004ab1',
  '#29a8e0',
  '#21b0a0',
  '#f5c33b',
  '#f28c38',
  '#6abf69',
  '#8b7fd4',
  '#e05d5d',
];

/** Abreviaturas en castellano, como el reporte de V1 (0=domingo). */
const DIAS_ABR = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/**
 * Ficha de asistencia de un empleado (estilo V1): cabecera con los totales
 * del periodo mas observaciones, y el detalle dia por dia agrupado por mes.
 * La usan el perfil individual y la impresion masiva por areas.
 */
@Component({
  selector: 'app-ficha-empleado',
  imports: [
    DecimalPipe,
    NgTemplateOutlet,
    FormsModule,
    ButtonModule,
    TagModule,
    TooltipModule,
    MarcaFueraDialog,
  ],
  templateUrl: './ficha-empleado.html',
})
export class FichaEmpleado {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly emp = input.required<EmpleadoReporteDto>();
  readonly desde = input('');
  readonly hasta = input('');
  /** Muestra los botones de marca manual (solo en el perfil, no al imprimir). */
  readonly editable = input(false);
  /** Permite editar las observaciones del empleado (rrhh/admin). */
  readonly puedeEditarDatos = input(false);
  readonly editar = output<DiaReporteDto>();
  /** Avisa al padre que hay que recargar (se guardaron observaciones). */
  readonly cambio = output<void>();

  // ---- Observaciones ----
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
      await this.api.patch(`/empleados/${this.emp().empleadoId}`, {
        observaciones: this.textoObs().trim() || null,
      });
      this.editandoObs.set(false);
      this.toast.add({ severity: 'success', summary: 'Observaciones guardadas' });
      this.cambio.emit();
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar' });
    } finally {
      this.guardandoObs.set(false);
    }
  }

  // ---- Identidad y KPIs ----

  /** Iniciales para el avatar: "Antonio.Ayo" -> "AA". */
  iniciales(nombre: string): string {
    const partes = nombre.split(/[\s.]+/).filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  color(nombre: string): string {
    let h = 0;
    for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  /** Mes del periodo: "Agosto 2026", o "Julio a Agosto 2026" si abarca varios. */
  readonly periodoMes = computed(() => {
    const [ad = '', md = ''] = this.desde().split('-');
    const [ah = '', mh = ''] = this.hasta().split('-');
    if (!ad || !ah) return '';
    const nomD = MESES[Number(md) - 1] ?? '';
    const nomH = MESES[Number(mh) - 1] ?? '';
    if (ad === ah && md === mh) return `${nomD} ${ad}`;
    if (ad === ah) return `${nomD} a ${nomH} ${ad}`;
    return `${nomD} ${ad} a ${nomH} ${ah}`;
  });

  /** "2026-08-01" -> "01 ago". Se arma a mano para no correr el dia por zona horaria. */
  fechaCorta(iso: string): string {
    const [, m = '', d = ''] = iso.split('-');
    return `${d} ${(MESES[Number(m) - 1] ?? '').slice(0, 3).toLowerCase()}`;
  }

  /** Porcentaje de dias marcados sobre los laborables (barra del KPI). */
  readonly pctDias = computed(() => {
    const r = this.emp().resumen;
    return r.diasLaborables > 0 ? Math.round((r.diasConMarca / r.diasLaborables) * 100) : 0;
  });

  /** Dias agrupados por mes. Va la semana completa, incluidos los domingos. */
  readonly meses = computed<MesReporte[]>(() => {
    const mapa = new Map<string, MesReporte>();
    for (const d of this.emp().dias) {
      const clave = d.fecha.slice(0, 7);
      let m = mapa.get(clave);
      if (!m) {
        const [anio = '', mes = ''] = clave.split('-');
        m = { label: `${MESES[Number(mes) - 1] ?? clave} ${anio}`, dias: [] };
        mapa.set(clave, m);
      }
      m.dias.push(d);
    }
    return [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, m]) => m);
  });

  /** Hora marcada con segundos (HH:MM:SS), como en V1. */
  asignacion(dia: DiaReporteDto, rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 8) ?? '';
  }

  /**
   * Color de la fila. Se resuelve aca (y no con varios [class.x]) para que la
   * prioridad sea explicita: feriado > sin horario > falta > sabado.
   */
  claseFila(dia: DiaReporteDto): string {
    if (dia.feriadoNombre) return 'bg-gx-row-feriado';
    // Como V1: el sabado y el domingo se pintan por el dia de la semana, tengan
    // jornada o no. Antes dependia de "laborable" y un sabado sin turno salia
    // gris, igual que un descanso cualquiera.
    const dow = this.diaSemana(dia.fecha);
    if (dow === 6) return 'bg-gx-row-sabado';
    if (dow === 0) return 'bg-gx-row-domingo';
    // El permiso va ANTES de `laborable`: el motor marca en false los dias que
    // el permiso excusa, asi que preguntar por laborable primero los pintaria
    // como un descanso cualquiera y se perderia el motivo real de la ausencia.
    if (dia.permiso) return 'bg-gx-row-permiso';
    // Descanso entre semana (turnos rotativos): gris neutro.
    if (!dia.laborable) return 'bg-gx-row-nolaborable';
    if (dia.nMarcas === 0) return 'bg-gx-row-falta';
    return '';
  }

  /**
   * Marcas que el motor no pudo asignar a ningun horario de ese dia. Los
   * equipos en modo acceso registran cada apertura de puerta como marca
   * (docs 14 § 3.2): un dia puede traer 15+; mostrarlas todas en linea
   * estiraba la fila. Se muestran las primeras y el resto va en un "+N"
   * con tooltip.
   */
  private static readonly MAX_HUERFANAS_VISIBLES = 3;

  huerfanasLista(dia: DiaReporteDto): string[] {
    return dia.huerfanas.slice(0, FichaEmpleado.MAX_HUERFANAS_VISIBLES).map((h) => h.slice(0, 8));
  }

  huerfanasResto(dia: DiaReporteDto): number {
    return Math.max(0, dia.huerfanas.length - FichaEmpleado.MAX_HUERFANAS_VISIBLES);
  }

  huerfanasTodas(dia: DiaReporteDto): string {
    return dia.huerfanas.map((h) => h.slice(0, 8)).join('  ');
  }

  // ---- Marcas desde el celular (ADR-066) ----

  /** La marca del celular de esa hora, si vino de la app: azul si falta revisarla, celeste si no. */
  celular(dia: DiaReporteDto, hora: string): { id: number; estado: string } | null {
    if (!hora) return null;
    return dia.delCelular?.find((c) => c.hora === hora) ?? null;
  }

  /** Para mostrar la leyenda solo si en el periodo hay marcas del celular. */
  readonly hayCelular = computed(() => this.emp().dias.some((d) => d.delCelular?.length));
  readonly verId = signal<number | null>(null);
  readonly verVisible = signal(false);

  verCelular(c: { id: number }): void {
    this.verId.set(c.id);
    this.verVisible.set(true);
  }

  /** Nombre legible del permiso que cubre el dia (para la etiqueta de la ficha). */
  etiquetaPermiso(dia: DiaReporteDto): string {
    const t = TIPO_LABEL[dia.permisoTipo ?? ''] ?? 'Permiso aprobado';
    // La mañana de una cosa y la tarde de otra (2026-11-20).
    if (dia.permisoOtro) return `${t} por la mañana · ${TIPO_LABEL[dia.permisoOtro.tipo] ?? 'Permiso aprobado'} por la tarde`;
    return t;
  }

  /** Hay marcas pero el dia no tiene horario definido: no se puede repartirlas. */
  sinHorario(dia: DiaReporteDto): boolean {
    return dia.asignaciones.length === 0 && dia.nMarcas > 0;
  }

  esperado(dia: DiaReporteDto, rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.esperado?.slice(0, 5) ?? '';
  }

  /** 0=domingo .. 6=sabado, para pintar la fila como en V1. */
  diaSemana(fecha: string): number {
    return new Date(`${fecha}T12:00:00`).getDay();
  }

  /** "2026-08-03" -> "03 LUN" (abreviatura en castellano, como V1). */
  etiquetaDia(fecha: string): string {
    const [, , d = ''] = fecha.split('-');
    return `${d} ${DIAS_ABR[this.diaSemana(fecha)] ?? ''}`;
  }

  /**
   * Celda de minutos, con la regla de V1: si hay minutos va en rojo; si no los
   * hay pero existe la marca de ese horario va un 0 verde; y si no hubo marca
   * la celda queda vacia (no se inventa un 0).
   */
  celda(dia: DiaReporteDto, minutos: number, rol: string): { texto: string; clase: string } {
    if (minutos > 0) return { texto: String(minutos), clase: 'celda-mal' };
    if (dia.laborable && this.asignacion(dia, rol)) return { texto: '0', clase: 'celda-bien' };
    return { texto: '', clase: '' };
  }
}
