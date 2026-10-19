import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

interface DiaCal {
  fecha: string;
  dia: number;
  finde: boolean;
  hoy: boolean;
  elegido: boolean;
  inicio: boolean;
  fin: boolean;
  bloqueado: boolean;
}

/**
 * El calendario de Solicitudes (Nueva solicitud, paso 3) como pieza suelta:
 * se elige un rango con dos toques (el primero es "desde", el segundo
 * "hasta"; un tercero empieza de nuevo; tocar el único día elegido lo
 * quita). Las fechas van en texto YYYY-MM-DD, de calendario, sin zona
 * horaria. Lo usa el editor de anuncios para el evento entre dos fechas.
 */
@Component({
  selector: 'app-calendario-rango',
  templateUrl: './calendario-rango.html',
  styleUrl: './calendario-rango.css',
})
export class CalendarioRango {
  readonly desde = input<string | null>(null);
  readonly hasta = input<string | null>(null);
  /** El primer día elegible (null = cualquiera). */
  readonly minimo = input<string | null>(null);
  readonly cambio = output<{ desde: string | null; hasta: string | null }>();

  /** Mes que se muestra (año, mes 0-11). Arranca en el del "desde", si hay. */
  readonly mes = signal(mesDe(new Date()));

  constructor() {
    effect(() => {
      const d = this.desde();
      if (d) untracked(() => this.mes.set(mesDe(desdeIso(d))));
    });
  }

  readonly calendario = computed(() => {
    const { a, m } = this.mes();
    const desde = this.desde();
    const hasta = this.hasta() ?? desde;
    const minimo = this.minimo();
    const hoy = iso(new Date());
    const vacios = (new Date(a, m, 1).getDay() + 6) % 7;
    const ultimo = new Date(a, m + 1, 0).getDate();
    const dias: DiaCal[] = [];
    for (let d = 1; d <= ultimo; d++) {
      const f = iso(new Date(a, m, d));
      const dow = new Date(a, m, d).getDay();
      const elegido = !!desde && !!hasta && f >= desde && f <= hasta;
      dias.push({
        fecha: f,
        dia: d,
        finde: dow === 0 || dow === 6,
        hoy: f === hoy,
        elegido,
        inicio: elegido && f === desde,
        fin: elegido && f === hasta,
        bloqueado: !!minimo && f < minimo,
      });
    }
    return { titulo: `${MESES[m]![0]!.toUpperCase()}${MESES[m]!.slice(1)} ${a}`, vacios: Array.from({ length: vacios }), dias };
  });

  /** "Vie 23 oct", "Vie 23 – Dom 25 oct" o "Vie 30 oct – Dom 2 nov". */
  readonly resumen = computed(() => {
    const d = this.desde();
    if (!d) return '';
    const h = this.hasta();
    if (!h || h === d) return diaCorto(d);
    return `${diaCorto(d)} – ${diaCorto(h)}`;
  });

  moverMes(delta: number): void {
    this.mes.update(({ a, m }) => mesDe(new Date(a, m + delta, 1)));
  }

  elegir(f: string): void {
    const minimo = this.minimo();
    if (minimo && f < minimo) return;
    const desde = this.desde();
    const hasta = this.hasta();
    if (!desde || hasta) {
      this.cambio.emit({ desde: f, hasta: null });
    } else if (f === desde) {
      this.cambio.emit({ desde: null, hasta: null });
    } else {
      this.cambio.emit(f > desde ? { desde, hasta: f } : { desde: f, hasta: desde });
    }
  }

  borrar(): void {
    this.cambio.emit({ desde: null, hasta: null });
  }

  etiqueta(f: string): string {
    return diaCorto(f);
  }
}

function mesDe(d: Date): { a: number; m: number } {
  return { a: d.getFullYear(), m: d.getMonth() };
}

/** Fecha local sin desplazar por zona horaria (el rango es de calendario). */
function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function desdeIso(f: string): Date {
  return new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
}

/** "Vie 23 oct". */
function diaCorto(f: string): string {
  const d = desdeIso(f);
  const dia = DIAS[d.getDay()]!;
  return `${dia[0]!.toUpperCase()}${dia.slice(1)} ${d.getDate()} ${MESES[d.getMonth()]!.slice(0, 3)}`;
}
