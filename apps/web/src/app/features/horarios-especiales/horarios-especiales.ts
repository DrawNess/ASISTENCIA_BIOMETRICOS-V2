import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { MultiSelectModule } from 'primeng/multiselect';
import { ApiService } from '../../core/api.service';
import { CalendarioRango } from '../../core/calendario-rango';

interface Bloque {
  inicio: string;
  fin: string;
}

interface Persona {
  id: number;
  nombre: string;
  pin: string;
  sucursalId: number;
  sucursal: string;
  area: string | null;
}

interface Puesto {
  id: number;
  desde: string;
  hasta: string;
  motivo: string;
  bloques: Bloque[];
  porDia: Record<string, Bloque[]>;
  empleados: Array<{ id: number; nombre: string }>;
  creadoPor: string | null;
  anulada: string | null;
  anuladaPor: string | null;
}

/** Un dia del rango: como el horario de arriba, con otro horario o sin trabajar. */
interface DiaEdicion {
  fecha: string;
  modo: 'igual' | 'otro' | 'libre';
  inicio: string;
  fin: string;
}

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Horarios especiales (ADR-138): RR.HH. pone a unas personas otro horario del dia tal al dia
 * tal, por ejemplo en una feria con el horario que dijo su encargado. Esos dias el atraso se
 * mide contra ese horario y lo de despues de su salida cuenta como horas extra. Despues vuelve
 * solo el horario de cada uno.
 */
@Component({
  selector: 'app-horarios-especiales',
  imports: [FormsModule, ConfirmDialogModule, MultiSelectModule, CalendarioRango],
  providers: [ConfirmationService],
  templateUrl: './horarios-especiales.html',
  styleUrl: '../tolerancias/tolerancias.css',
})
export class HorariosEspeciales implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  readonly personas = signal<Persona[]>([]);
  readonly lista = signal<Puesto[] | null>(null);
  readonly verAnulados = signal(false);

  readonly desde = signal<string | null>(null);
  readonly hasta = signal<string | null>(null);
  readonly motivo = signal('');
  readonly entrada = signal('14:00');
  readonly salida = signal('22:30');
  readonly conAlmuerzo = signal(false);
  readonly saleAlmuerzo = signal('13:00');
  readonly vuelveAlmuerzo = signal('14:00');
  readonly empleadoIds = signal<number[]>([]);
  readonly dias = signal<DiaEdicion[]>([]);
  readonly guardando = signal(false);

  /** El horario de todos los dias: uno o dos tramos. */
  readonly bloques = computed<Bloque[]>(() =>
    this.conAlmuerzo()
      ? [
          { inicio: this.entrada(), fin: this.saleAlmuerzo() },
          { inicio: this.vuelveAlmuerzo(), fin: this.salida() },
        ]
      : [{ inicio: this.entrada(), fin: this.salida() }],
  );

  readonly error = computed(() => {
    if (!this.desde()) return 'Elige los días';
    if (this.motivo().trim().length < 3) return 'Escribe el motivo';
    const b = this.bloques();
    if (b.some((x) => !HORA.test(x.inicio) || !HORA.test(x.fin))) return 'Las horas van como HH:MM';
    if (b.some((x) => x.fin <= x.inicio)) return 'La salida va después de la entrada';
    if (b.length === 2 && b[1]!.inicio < b[0]!.fin) return 'La vuelta del almuerzo va después de la salida al almuerzo';
    for (const d of this.dias()) {
      if (d.modo !== 'otro') continue;
      if (!HORA.test(d.inicio) || !HORA.test(d.fin) || d.fin <= d.inicio) return `Revisa el horario del ${diaCorto(d.fecha)}`;
    }
    if (!this.empleadoIds().length) return 'Elige a las personas';
    return null;
  });

  readonly elegidas = computed(() => {
    const ids = new Set(this.empleadoIds());
    return this.personas().filter((p) => ids.has(p.id));
  });

  readonly visibles = computed(() => {
    const l = this.lista() ?? [];
    return this.verAnulados() ? l : l.filter((t) => !t.anulada);
  });
  readonly hayAnulados = computed(() => (this.lista() ?? []).some((t) => t.anulada));

  async ngOnInit(): Promise<void> {
    const [o] = await Promise.all([this.api.get<{ empleados: Persona[] }>('/horarios-especiales/opciones'), this.cargar()]);
    this.personas.set(o.empleados);
  }

  private async cargar(): Promise<void> {
    this.lista.set(await this.api.get<Puesto[]>('/horarios-especiales'));
  }

  elegirDias(r: { desde: string | null; hasta: string | null }): void {
    this.desde.set(r.desde);
    this.hasta.set(r.hasta);
    const previos = new Map(this.dias().map((d) => [d.fecha, d]));
    const fechas: string[] = [];
    if (r.desde) {
      const fin = r.hasta ?? r.desde;
      for (let t = Date.parse(`${r.desde}T00:00:00Z`); t <= Date.parse(`${fin}T00:00:00Z`) && fechas.length < 62; t += 86_400_000) {
        fechas.push(new Date(t).toISOString().slice(0, 10));
      }
    }
    this.dias.set(fechas.map((f) => previos.get(f) ?? { fecha: f, modo: 'igual', inicio: this.entrada(), fin: this.salida() }));
  }

  cambiarDia(i: number, campo: keyof DiaEdicion, valor: string): void {
    this.dias.update((l) => l.map((d, j) => (j === i ? { ...d, [campo]: valor } : d)));
  }

  quitarPersona(id: number): void {
    this.empleadoIds.update((l) => l.filter((x) => x !== id));
  }

  async poner(): Promise<void> {
    if (this.error()) return;
    const porDia: Record<string, Bloque[]> = {};
    for (const d of this.dias()) {
      if (d.modo === 'libre') porDia[d.fecha] = [];
      if (d.modo === 'otro') porDia[d.fecha] = [{ inicio: d.inicio, fin: d.fin }];
    }
    this.guardando.set(true);
    try {
      await this.api.post('/horarios-especiales', {
        desde: this.desde(),
        hasta: this.hasta() ?? this.desde(),
        motivo: this.motivo().trim(),
        bloques: this.bloques(),
        porDia,
        empleadoIds: this.empleadoIds(),
      });
      const n = this.empleadoIds().length;
      this.toast.add({ severity: 'success', summary: 'Horario especial puesto', detail: `${n} ${n === 1 ? 'persona' : 'personas'}` });
      this.motivo.set('');
      this.empleadoIds.set([]);
      this.elegirDias({ desde: null, hasta: null });
      await this.cargar();
    } catch (e) {
      this.avisoError('No se pudo poner', e);
    } finally {
      this.guardando.set(false);
    }
  }

  anular(t: Puesto): void {
    this.confirmar.confirm({
      header: 'Anular el horario especial',
      message: `«${t.motivo}» (${this.fechas(t)}): esos días vuelve el horario de siempre de cada persona.`,
      icon: 'pi pi-undo',
      acceptLabel: 'Anular',
      rejectLabel: 'Volver',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: async () => {
        try {
          await this.api.post(`/horarios-especiales/${t.id}/anular`, {});
          this.toast.add({ severity: 'success', summary: 'Horario especial anulado' });
          await this.cargar();
        } catch (e) {
          this.avisoError('No se pudo anular', e);
        }
      },
    });
  }

  readonly diaCorto = diaCorto;

  fechas(t: { desde: string; hasta: string }): string {
    return t.desde === t.hasta ? diaCorto(t.desde) : `${diaCorto(t.desde)} al ${diaCorto(t.hasta)}`;
  }

  horarioTexto(b: Bloque[]): string {
    if (!b.length) return 'no trabaja';
    return b.length === 2 ? `${b[0]!.inicio} a ${b[1]!.fin} (almuerzo ${b[0]!.fin} a ${b[1]!.inicio})` : `${b[0]!.inicio} a ${b[0]!.fin}`;
  }

  /** Los dias distintos de un horario puesto: "Vie 13: 10:30 a 23:30 · Dom 15: no trabaja". */
  distintos(t: Puesto): string {
    return Object.entries(t.porDia)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([f, b]) => `${diaCorto(f)}: ${this.horarioTexto(b)}`)
      .join(' · ');
  }

  personasTexto(t: Puesto): string {
    return t.empleados.map((e) => e.nombre).join(', ');
  }

  private avisoError(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}

/** "Vie 13 nov". */
function diaCorto(f: string): string {
  const d = new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`;
}
