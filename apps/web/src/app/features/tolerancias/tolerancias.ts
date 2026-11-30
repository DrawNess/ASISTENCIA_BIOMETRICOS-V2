import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { MultiSelectModule } from 'primeng/multiselect';
import { ApiService } from '../../core/api.service';
import { CalendarioRango } from '../../core/calendario-rango';

interface Opciones {
  sucursales: Array<{ id: number; nombre: string; codigo: string; personas: number }>;
  empleados: Array<{ id: number; nombre: string; pin: string; sucursalId: number }>;
}

interface Puesta {
  /** El numero de la app o el del ERP ('TD-00001'). */
  id: number | string;
  /** Donde la puso RR.HH.: las del ERP se anulan alla. */
  origen: 'app' | 'erp';
  desde: string;
  hasta: string;
  motivo: string;
  minutos: number | null;
  sucursales: Array<{ id: number; nombre: string }>;
  empleados: Array<{ id: number; nombre: string }>;
  personas: number;
  creadoPor: string | null;
  creado: string;
  anulada: string | null;
  anuladaPor: string | null;
}

interface Previa {
  personas: Array<{ empleadoId: number; nombre: string; pin: string; sucursal: string; area: string | null }>;
}

type Cuanto = 30 | 60 | 120 | 'otro' | 'todo';
type Quien = 'todos' | 'sucursales' | 'personas';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/**
 * Tolerancia de un día o unos días (ADR-134): RR.HH. la pone por un paro, una marcha o
 * una nevada. Va encima de la tolerancia de siempre: llegar tarde, salir temprano o
 * volver tarde del almuerzo no cuenta hasta esos minutos, o nada en todo el día. Faltar
 * sigue siendo falta. Rige en Reportes, Timesheet, Mi asistencia, descuentos y el ERP.
 */
@Component({
  selector: 'app-tolerancias',
  imports: [FormsModule, ConfirmDialogModule, MultiSelectModule, CalendarioRango],
  providers: [ConfirmationService],
  templateUrl: './tolerancias.html',
  styleUrl: './tolerancias.css',
})
export class Tolerancias implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  readonly opciones = signal<Opciones>({ sucursales: [], empleados: [] });
  readonly lista = signal<Puesta[] | null>(null);
  readonly verAnuladas = signal(false);
  /** Como salio la ultima lectura de las del ERP; null sin integracion. */
  readonly erp = signal<{ ok: boolean; error: string | null; consultado: string } | null>(null);

  // ---- la nueva ----
  readonly desde = signal<string | null>(hoyIso());
  readonly hasta = signal<string | null>(null);
  readonly motivo = signal('');
  readonly cuanto = signal<Cuanto>(30);
  readonly otros = signal<number | null>(45);
  readonly quien = signal<Quien>('todos');
  readonly sucursalIds = signal<number[]>([]);
  readonly empleadoIds = signal<number[]>([]);
  readonly previa = signal<Previa | null>(null);
  readonly mirando = signal(false);
  readonly guardando = signal(false);

  readonly cuantos: Array<{ valor: Cuanto; texto: string }> = [
    { valor: 30, texto: '30 min' },
    { valor: 60, texto: '1 hora' },
    { valor: 120, texto: '2 horas' },
    { valor: 'otro', texto: 'Otro' },
    { valor: 'todo', texto: 'Todo el día' },
  ];

  /** Los minutos que se mandan; null = todo el dia. undefined = falta escribirlos. */
  readonly minutos = computed<number | null | undefined>(() => {
    const c = this.cuanto();
    if (c === 'todo') return null;
    if (c === 'otro') {
      const n = this.otros();
      return n !== null && Number.isInteger(n) && n >= 5 && n <= 240 ? n : undefined;
    }
    return c;
  });

  readonly explicacion = computed(() => {
    const m = this.minutos();
    if (m === undefined) return 'Escribe los minutos, de 5 a 240.';
    if (m === null) return 'Ese día no cuenta ningún atraso: ni la llegada, ni la vuelta del almuerzo, ni la salida temprana. Faltar sigue siendo falta.';
    const t = duracion(m);
    return `Llegar hasta ${t} tarde, volver ${t} tarde del almuerzo o salir ${t} antes no cuenta; lo que pase de eso, sí. Faltar sigue siendo falta.`;
  });

  readonly completa = computed(
    () =>
      !!this.desde() &&
      this.motivo().trim().length >= 3 &&
      this.minutos() !== undefined &&
      (this.quien() === 'todos' || (this.quien() === 'sucursales' ? this.sucursalIds().length > 0 : this.empleadoIds().length > 0)),
  );

  readonly visibles = computed(() => {
    const l = this.lista() ?? [];
    return this.verAnuladas() ? l : l.filter((t) => !t.anulada);
  });
  readonly hayAnuladas = computed(() => (this.lista() ?? []).some((t) => t.anulada));

  /** La gente de la vista previa por sucursal: "Llojeta · 6". */
  readonly previaPorSucursal = computed(() => {
    const p = this.previa();
    if (!p) return [];
    const grupos = new Map<string, string[]>();
    for (const x of p.personas) grupos.set(x.sucursal, [...(grupos.get(x.sucursal) ?? []), x.nombre]);
    return [...grupos.entries()].map(([sucursal, nombres]) => ({ sucursal, nombres }));
  });

  async ngOnInit(): Promise<void> {
    const [opciones] = await Promise.all([this.api.get<Opciones>('/tolerancias-dia/opciones'), this.cargar()]);
    this.opciones.set(opciones);
  }

  private async cargar(): Promise<void> {
    const r = await this.api.get<{ tolerancias: Puesta[]; erp: { ok: boolean; error: string | null; consultado: string } | null }>('/tolerancias-dia');
    this.lista.set(r.tolerancias);
    this.erp.set(r.erp);
  }

  /** Cualquier cambio en el formulario invalida la vista previa. */
  cambio<T>(s: { set(v: T): void }, v: T): void {
    s.set(v);
    this.previa.set(null);
  }

  dias(r: { desde: string | null; hasta: string | null }): void {
    this.desde.set(r.desde);
    this.hasta.set(r.hasta);
    this.previa.set(null);
  }

  alternarSucursal(id: number): void {
    this.sucursalIds.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
    this.previa.set(null);
  }

  private cuerpo() {
    const q = this.quien();
    return {
      desde: this.desde()!,
      hasta: this.hasta() ?? this.desde()!,
      motivo: this.motivo().trim(),
      minutos: this.minutos() ?? null,
      sucursalIds: q === 'sucursales' ? this.sucursalIds() : [],
      empleadoIds: q === 'personas' ? this.empleadoIds() : [],
    };
  }

  async mirar(): Promise<void> {
    this.mirando.set(true);
    try {
      this.previa.set(await this.api.post<Previa>('/tolerancias-dia/previa', this.cuerpo()));
    } catch (e) {
      this.error('No se pudo calcular', e);
    } finally {
      this.mirando.set(false);
    }
  }

  async poner(): Promise<void> {
    const n = this.previa()?.personas.length ?? 0;
    this.guardando.set(true);
    try {
      await this.api.post('/tolerancias-dia', this.cuerpo());
      this.toast.add({ severity: 'success', summary: 'Tolerancia puesta', detail: `${n} ${n === 1 ? 'persona' : 'personas'}` });
      this.motivo.set('');
      this.previa.set(null);
      await this.cargar();
    } catch (e) {
      this.error('No se pudo poner', e);
    } finally {
      this.guardando.set(false);
    }
  }

  anular(t: Puesta): void {
    this.confirmar.confirm({
      header: 'Anular la tolerancia',
      message: `«${t.motivo}» (${this.fechas(t)}): esos días los atrasos vuelven a contar con la tolerancia de siempre.`,
      icon: 'pi pi-undo',
      acceptLabel: 'Anular',
      rejectLabel: 'Volver',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: async () => {
        try {
          await this.api.post(`/tolerancias-dia/${t.id}/anular`, {});
          this.toast.add({ severity: 'success', summary: 'Tolerancia anulada' });
          await this.cargar();
        } catch (e) {
          this.error('No se pudo anular', e);
        }
      },
    });
  }

  fechas(t: { desde: string; hasta: string }): string {
    return t.desde === t.hasta ? diaLargo(t.desde) : `${diaLargo(t.desde)} al ${diaLargo(t.hasta)}`;
  }

  cuantoTexto(t: Puesta): string {
    return t.minutos === null ? 'Todo el día' : duracion(t.minutos);
  }

  quienLaPuso(t: Puesta): string {
    if (t.anulada) return `Anulada${t.anuladaPor ? ' por ' + t.anuladaPor : ''}`;
    if (t.origen === 'erp') return `Puesta en el ERP${t.creadoPor ? ' por ' + t.creadoPor : ''} · ${t.id} · se anula allá`;
    return `Puesta${t.creadoPor ? ' por ' + t.creadoPor : ''}`;
  }

  paraQuien(t: Puesta): string {
    const partes = [...t.sucursales.map((s) => s.nombre), ...t.empleados.map((e) => e.nombre)];
    return partes.length ? partes.join(', ') : 'Toda la empresa';
  }

  private error(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}

/** "30 min", "1 hora", "1 h 30 min". */
function duracion(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (m) return `${h} h ${m} min`;
  return h === 1 ? '1 hora' : `${h} horas`;
}

/** "Lun 30 nov". */
function diaLargo(f: string): string {
  const d = new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`;
}

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
