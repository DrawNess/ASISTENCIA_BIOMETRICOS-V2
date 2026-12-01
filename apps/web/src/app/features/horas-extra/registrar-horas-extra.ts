import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { MessageService } from 'primeng/api';
import { SelectModule } from 'primeng/select';
import { ApiService, type DiaReporteDto, type EmpleadoDto } from '../../core/api.service';
import { EditarMarcas } from '../reportes/editar-marcas';

interface DiaRegistro {
  fecha: string;
  tipo: 'laborable' | 'descanso' | 'feriado';
  tipoTexto: string;
  factor: number;
  desde: string | null;
  marcas: Array<{ hora: string; origen: string; rol: string | null }>;
  tramos: Array<{ desde: string; hasta: string; horas: number }>;
  tramoAbierto: boolean;
  horasMarcadas: number;
  horasPropuestas: number;
  montoPropuesto: number | null;
  ya: { id: number; origen: string; estado: string; estadoTexto: string; horas: number; por: string | null } | null;
}

interface Registro {
  empleado: { id: number; nombre: string; sucursal: string; area: string | null };
  sueldo: boolean;
  dias: DiaRegistro[];
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const ORIGEN: Record<string, string> = { pedido: 'la pidió la persona', fuera_horario: 'la decidió el jefe o RR.HH.', rrhh: 'la registró RR.HH.' };

/**
 * Registrar horas extra (ADR-136): RR.HH. elige una persona y un mes, ve cada dia con sus
 * marcas y lo que dan despues de la salida del horario (de a pares, sin el almuerzo; sin
 * horario, todo el dia), ajusta las horas y las registra aprobadas. Sin tope. Desde cada dia
 * se pueden acomodar las marcas en el horario.
 */
@Component({
  selector: 'app-registrar-horas-extra',
  imports: [FormsModule, SelectModule, EditarMarcas],
  templateUrl: './registrar-horas-extra.html',
  styleUrl: './registrar-horas-extra.css',
})
export class RegistrarHorasExtra implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);

  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly empleadoId = signal<number | null>(null);
  readonly mes = signal(mesDe(new Date()));
  readonly datos = signal<Registro | null>(null);
  readonly cargando = signal(false);
  readonly guardando = signal(false);
  /** Lo que RR.HH. va a registrar, por fecha: las horas en HH:MM y si va. */
  readonly edicion = signal<Record<string, { va: boolean; hhmm: string; nota: string }>>({});
  readonly soloConExtra = signal(true);

  // ---- acomodar las marcas de un dia ----
  readonly acomodar = signal(false);
  readonly diaAcomodo = signal<DiaReporteDto | null>(null);
  readonly fechaAcomodo = signal('');
  readonly esperadosAcomodo = computed(() => (this.diaAcomodo()?.asignaciones ?? []).map((a) => ({ rol: a.rol, esperado: a.esperado })));

  readonly mesTexto = computed(() => {
    const [a, m] = this.mes().split('-').map(Number) as [number, number];
    return `${MESES[m - 1]![0]!.toUpperCase()}${MESES[m - 1]!.slice(1)} ${a}`;
  });
  readonly esMesActual = computed(() => this.mes() === mesDe(new Date()));

  readonly visibles = computed(() => {
    const d = this.datos()?.dias ?? [];
    return this.soloConExtra() ? d.filter((x) => x.horasPropuestas > 0 || x.ya || x.tipo !== 'laborable' || x.marcas.some((m) => !m.rol)) : d;
  });

  readonly elegidos = computed(() =>
    Object.entries(this.edicion())
      .filter(([, v]) => v.va)
      .map(([fecha, v]) => ({ fecha, horas: deHhmm(v.hhmm), nota: v.nota.trim() || null })),
  );
  readonly totalElegido = computed(() => this.elegidos().reduce((t, x) => t + (x.horas ?? 0), 0));
  readonly invalidos = computed(() => this.elegidos().filter((x) => x.horas === null || x.horas <= 0 || x.horas > 16).length);

  async ngOnInit(): Promise<void> {
    const l = await this.api.get<EmpleadoDto[]>('/empleados');
    this.empleados.set(l.filter((e) => e.activo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
    // Se puede abrir con la persona y el mes: /horas-extra?empleadoId=99&mes=2026-11
    const q = this.ruta.snapshot.queryParamMap;
    const mes = q.get('mes');
    if (mes && /^\d{4}-\d{2}$/.test(mes)) this.mes.set(mes);
    const id = Number(q.get('empleadoId'));
    if (id > 0) await this.elegirPersona(id);
  }

  async elegirPersona(id: number | null): Promise<void> {
    this.empleadoId.set(id);
    await this.cargar();
  }

  async moverMes(delta: number): Promise<void> {
    const [a, m] = this.mes().split('-').map(Number) as [number, number];
    this.mes.set(mesDe(new Date(a, m - 1 + delta, 1)));
    await this.cargar();
  }

  async cargar(): Promise<void> {
    const id = this.empleadoId();
    if (!id) {
      this.datos.set(null);
      return;
    }
    const [a, m] = this.mes().split('-').map(Number) as [number, number];
    const ultimo = new Date(a, m, 0).getDate();
    this.cargando.set(true);
    try {
      const r = await this.api.get<Registro>('/horas-extra/registro', { empleadoId: id, desde: `${this.mes()}-01`, hasta: `${this.mes()}-${String(ultimo).padStart(2, '0')}` });
      this.datos.set(r);
      const ed: Record<string, { va: boolean; hhmm: string; nota: string }> = {};
      for (const d of r.dias) ed[d.fecha] = { va: false, hhmm: aHhmm(d.ya && d.ya.estado === 'aprobada' ? d.ya.horas : d.horasPropuestas), nota: '' };
      this.edicion.set(ed);
    } catch (e) {
      this.error('No se pudo cargar', e);
    } finally {
      this.cargando.set(false);
    }
  }

  cambiar(fecha: string, campo: 'va' | 'hhmm' | 'nota', valor: boolean | string): void {
    this.edicion.update((ed) => ({ ...ed, [fecha]: { ...ed[fecha]!, [campo]: valor, ...(campo === 'hhmm' ? { va: true } : {}) } }));
  }

  async registrar(): Promise<void> {
    const dias = this.elegidos();
    if (!dias.length || this.invalidos()) return;
    this.guardando.set(true);
    try {
      const r = await this.api.post<{ registradas: number }>('/horas-extra/registro', { empleadoId: this.empleadoId(), dias });
      this.toast.add({ severity: 'success', summary: 'Horas extra registradas', detail: `${r.registradas} ${r.registradas === 1 ? 'día' : 'días'}, ${horasTexto(this.totalElegido())}` });
      await this.cargar();
    } catch (e) {
      this.error('No se pudo registrar', e);
    } finally {
      this.guardando.set(false);
    }
  }

  async abrirAcomodo(fecha: string): Promise<void> {
    const r = await this.api.get<{ empleados: Array<{ dias: DiaReporteDto[] }> }>('/reportes', { desde: fecha, hasta: fecha, empleadoId: this.empleadoId()! });
    this.diaAcomodo.set(r.empleados[0]?.dias[0] ?? null);
    this.fechaAcomodo.set(fecha);
    this.acomodar.set(true);
  }

  async acomodoCambio(): Promise<void> {
    await this.abrirAcomodo(this.fechaAcomodo());
    await this.cargar();
  }

  dia(f: string): string {
    const d = new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
    return `${DIAS[d.getDay()]} ${d.getDate()}`;
  }

  origen(o: string): string {
    return ORIGEN[o] ?? o;
  }

  readonly horasTexto = horasTexto;

  factor(f: number): string {
    return f === Math.round(f) ? `×${f}` : `×${f.toFixed(2).replace('.', ',')}`;
  }

  private error(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}

function mesDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** 3,07 h → "3:04". */
function aHhmm(h: number): string {
  const min = Math.round(Math.max(0, h) * 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** "3:04" o "3" → 3,07 h; null si no se entiende. */
function deHhmm(s: string): number | null {
  const t = s.trim();
  const m = /^(\d{1,2})(?::([0-5]\d))?$/.exec(t);
  if (!m) return null;
  return Math.round((Number(m[1]) + Number(m[2] ?? 0) / 60) * 100) / 100;
}

/** "3 h 04 min", "45 min". */
function horasTexto(h: number): string {
  const min = Math.round((h || 0) * 60);
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  if (hh === 0) return `${mm} min`;
  return mm ? `${hh} h ${String(mm).padStart(2, '0')} min` : `${hh} h`;
}
