import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';

/** Como esta cada persona en un dia (la API de /equipo, brief 7.13). */
export type EstadoPersona = 'aTiempo' | 'tarde' | 'salio' | 'sinMarcar' | 'permiso' | 'vacacion' | 'programado' | 'libre';

export interface PersonaDia {
  empleadoId: number;
  nombre: string;
  cargo: string | null;
  area: string | null;
  fotoUrl: string | null;
  turno: Array<[string, string]>;
  marcas: { entrada: string | null; salidaAlmuerzo: string | null; regreso: string | null; salida: string | null };
  estado: EstadoPersona;
  minutosRetraso: number;
  minutosTrabajados: number;
  motivo: string | null;
}

interface AsistenciaEquipo {
  fecha: string;
  hoy: string;
  ahora: string;
  alcance: 'empresa' | 'equipo';
  etiqueta: string;
  resumen: { conTurno: number; marcaron: number; tarde: number; sinMarcar: number; ausentes: number; minutosTrabajados: number };
  areas: Array<{ nombre: string; personas: PersonaDia[] }>;
}

interface DiaSemana {
  fecha: string;
  llegada: string | null;
  estado: EstadoPersona;
  minutosRetraso: number;
  entradaEsperada?: string | null;
}

interface PersonaSemana {
  empleadoId: number;
  nombre: string;
  cargo: string | null;
  fotoUrl: string | null;
  dias: DiaSemana[];
}

interface SemanaEquipo {
  desde: string;
  hasta: string;
  hoy: string;
  dias: string[];
  etiqueta: string;
  areas: Array<{ nombre: string; personas: PersonaSemana[] }>;
}

type Vista = 'vivo' | 'dia' | 'semana';
type Filtro = 'todos' | 'marcaron' | 'tarde' | 'sin' | 'ausentes';

const FILTROS: Array<{ valor: Filtro; label: string }> = [
  { valor: 'todos', label: 'Todos' },
  { valor: 'marcaron', label: 'Marcaron' },
  { valor: 'tarde', label: 'Tarde' },
  { valor: 'sin', label: 'Sin marcar' },
  { valor: 'ausentes', label: 'Ausentes' },
];

/** La barra del dia va de 06:00 a 20:00, como en la app. */
const BARRA_DESDE = 6 * 60;
const BARRA_HASTA = 20 * 60;

/**
 * Mi equipo / Horario de todos (2026-10-19): la asistencia de la gente a
 * cargo, igual que en la app (brief 7.13): En vivo (hoy, con la barra del
 * dia), Por dia (las marcas de cada persona) y Semana (la llegada de cada
 * dia). RR.HH. ve a toda la empresa; un jefe, solo a su gente. Tocar a
 * alguien abre su hoja, desde donde se le recuerda marcar.
 */
@Component({
  selector: 'app-mi-equipo',
  imports: [FormsModule, ButtonModule, DialogModule, Avatar],
  templateUrl: './mi-equipo.html',
})
export class MiEquipo {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly filtros = FILTROS;
  readonly veTodaLaEmpresa = computed(() => this.auth.tiene('reportes.ver'));

  readonly vista = signal<Vista>('vivo');
  /** El dia elegido en Por dia (y el que marca la semana); null = hoy. */
  readonly diaElegido = signal<string | null>(null);
  readonly busqueda = signal('');
  readonly filtro = signal<Filtro>('todos');

  readonly asistencia = signal<AsistenciaEquipo | null>(null);
  readonly semana = signal<SemanaEquipo | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  /** La hoja de una persona (Por dia y En vivo). */
  readonly persona = signal<PersonaDia | null>(null);
  readonly recordando = signal(false);

  readonly hoy = computed(() => this.asistencia()?.hoy ?? this.semana()?.hoy ?? isoLocal(new Date()));
  readonly dia = computed(() => (this.vista() === 'vivo' ? this.hoy() : (this.diaElegido() ?? this.hoy())));
  readonly etiqueta = computed(() => this.asistencia()?.etiqueta ?? this.semana()?.etiqueta ?? '');
  readonly esHoy = computed(() => this.dia() === this.hoy());
  readonly esFuturo = computed(() => this.dia() > this.hoy());
  readonly ahoraMin = computed(() => minutosDe(this.asistencia()?.ahora ?? null));

  /** Los 7 dias de la semana del dia elegido, para la tira de Por dia y la cabecera de Semana. */
  readonly tiraDias = computed(() => {
    const d = fechaDe(this.dia());
    const lunes = new Date(d.getTime() - ((d.getDay() + 6) % 7) * 86_400_000);
    return Array.from({ length: 7 }, (_, i) => {
      const f = new Date(lunes.getTime() + i * 86_400_000);
      return { fecha: isoLocal(f), letra: 'LMMJVSD'[i]!, numero: f.getDate() };
    });
  });

  readonly cuentas = computed(() => {
    const todas = this.asistencia()?.areas.flatMap((a) => a.personas) ?? [];
    return {
      todos: todas.length,
      marcaron: todas.filter((p) => p.marcas.entrada !== null).length,
      tarde: todas.filter((p) => p.minutosRetraso > 0).length,
      sin: todas.filter((p) => p.estado === 'sinMarcar').length,
      ausentes: todas.filter((p) => p.estado === 'permiso' || p.estado === 'vacacion').length,
    };
  });

  /** Las areas con la gente que pasa el buscador y el filtro (En vivo y Por dia). */
  readonly grupos = computed(() => {
    const a = this.asistencia();
    if (!a) return [];
    return a.areas
      .map((g) => ({ nombre: g.nombre, personas: g.personas.filter((p) => this.pasa(p)), minutos: 0 }))
      .map((g) => ({ ...g, minutos: g.personas.reduce((s, p) => s + p.minutosTrabajados, 0) }))
      .filter((g) => g.personas.length > 0);
  });

  readonly gruposSemana = computed(() => {
    const s = this.semana();
    if (!s) return [];
    const q = this.busqueda().trim().toLowerCase();
    return s.areas
      .map((g) => ({ nombre: g.nombre, personas: g.personas.filter((p) => !q || p.nombre.toLowerCase().includes(q) || (p.cargo ?? '').toLowerCase().includes(q)) }))
      .filter((g) => g.personas.length > 0);
  });

  constructor() {
    effect(() => {
      const vista = this.vista();
      const dia = this.dia();
      void (vista === 'semana' ? this.cargarSemana(dia) : this.cargarDia(dia));
    });
  }

  private pasa(p: PersonaDia): boolean {
    const q = this.busqueda().trim().toLowerCase();
    if (q && !p.nombre.toLowerCase().includes(q) && !(p.cargo ?? '').toLowerCase().includes(q)) return false;
    switch (this.filtro()) {
      case 'marcaron':
        return p.marcas.entrada !== null;
      case 'tarde':
        return p.minutosRetraso > 0;
      case 'sin':
        return p.estado === 'sinMarcar';
      case 'ausentes':
        return p.estado === 'permiso' || p.estado === 'vacacion';
      default:
        return true;
    }
  }

  private async cargarDia(fecha: string): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      this.asistencia.set(await this.api.get<AsistenciaEquipo>('/equipo/asistencia', { fecha }));
    } catch (e) {
      this.error.set(mensajeDe(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarSemana(desde: string): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      this.semana.set(await this.api.get<SemanaEquipo>('/equipo/semana', { desde }));
    } catch (e) {
      this.error.set(mensajeDe(e));
    } finally {
      this.cargando.set(false);
    }
  }

  // ---------- navegacion ----------

  elegirVista(v: Vista): void {
    this.vista.set(v);
  }

  elegirDia(fecha: string): void {
    this.diaElegido.set(fecha);
    if (this.vista() === 'semana') this.vista.set('dia');
  }

  moverSemana(paso: number): void {
    const d = fechaDe(this.dia());
    this.diaElegido.set(isoLocal(new Date(d.getTime() + paso * 7 * 86_400_000)));
  }

  irAHoy(): void {
    this.diaElegido.set(null);
  }

  // ---------- la hoja de una persona ----------

  abrir(p: PersonaDia): void {
    this.persona.set(p);
  }

  /** "Recordarle marcar": un aviso en su campana (solo hoy y si no marco). */
  async recordar(p: PersonaDia): Promise<void> {
    if (this.recordando()) return;
    this.recordando.set(true);
    try {
      await this.api.post(`/equipo/${p.empleadoId}/recordatorio`, {});
      this.toast.add({ severity: 'success', summary: `Recordatorio enviado a ${p.nombre.split(' ')[0]}` });
      this.persona.set(null);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo enviar', detail: mensajeDe(e) });
    } finally {
      this.recordando.set(false);
    }
  }

  // ---------- formato ----------

  /** "Lunes 19 de octubre". */
  fechaLarga(iso: string): string {
    const t = fechaDe(iso).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  /** "19 – 25 oct" o "28 sep – 4 oct". */
  rangoSemana(s: SemanaEquipo): string {
    const a = fechaDe(s.desde);
    const b = fechaDe(s.hasta);
    const mes = (d: Date) => d.toLocaleDateString('es', { month: 'short' }).replace('.', '');
    return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${mes(b)}` : `${a.getDate()} ${mes(a)} – ${b.getDate()} ${mes(b)}`;
  }

  duracion(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h > 0 ? `${h} h${m > 0 ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
  }

  turnoTexto(p: PersonaDia): string {
    return p.turno.map((t) => `${t[0]} – ${t[1]}`).join(' · ');
  }

  /** El estado como texto, con su color (un punto, sin pastilla). */
  estado(p: { estado: EstadoPersona; minutosRetraso: number; motivo?: string | null; marcas?: PersonaDia['marcas'] }): { texto: string; color: string } {
    switch (p.estado) {
      case 'permiso':
        return { texto: p.motivo ?? 'Permiso', color: '#6a3fd1' };
      case 'vacacion':
        return { texto: 'Vacación', color: '#0f8a3c' };
      case 'sinMarcar':
        return { texto: 'Sin marcar', color: '#d10000' };
      case 'salio':
        return { texto: `Salió${p.marcas?.salida ? ' ' + p.marcas.salida : ''}`, color: '#57606a' };
      case 'tarde':
        return { texto: `Tarde · +${p.minutosRetraso} min`, color: '#e0782f' };
      case 'programado':
        return { texto: 'Programado', color: '#57606a' };
      case 'libre':
        return { texto: 'Libre', color: '#9aa4b2' };
      default:
        return { texto: 'A tiempo', color: '#0149b2' };
    }
  }

  /** Lo que va abajo del nombre en En vivo: el cargo y "entró 08:52" o el motivo. */
  subtitulo(p: PersonaDia): string {
    return [p.cargo, p.marcas.entrada ? `entró ${p.marcas.entrada}` : p.motivo].filter(Boolean).join(' · ');
  }

  /** La barra del dia (06 a 20): el turno, lo trabajado, la llegada y la linea de ahora, en %. */
  barra(p: PersonaDia): { turno: Array<{ x: number; w: number }>; trabajado: Array<{ x: number; w: number }>; llegada: number | null; colorTurno: string } {
    const x = (min: number) => (Math.min(Math.max(min, BARRA_DESDE), BARRA_HASTA) - BARRA_DESDE) / (BARRA_HASTA - BARRA_DESDE) * 100;
    const turno = p.turno.map(([a, b]) => ({ x: x(minutosDe(a)), w: Math.max(x(minutosDe(b)) - x(minutosDe(a)), 0) }));
    const m = p.marcas;
    const pares: Array<[string | null, string | null]> = [[m.entrada, m.salidaAlmuerzo], [m.regreso, m.salida]];
    if (m.entrada && !m.salidaAlmuerzo && !m.regreso) pares[0] = [m.entrada, m.salida];
    const trabajado: Array<{ x: number; w: number }> = [];
    for (const [a, b] of pares) {
      if (!a) continue;
      const fin = b ? minutosDe(b) : this.esHoy() ? this.ahoraMin() : null;
      if (fin === null || fin <= minutosDe(a)) continue;
      trabajado.push({ x: x(minutosDe(a)), w: x(fin) - x(minutosDe(a)) });
    }
    const colorTurno = p.estado === 'permiso' ? '#e9e3ff' : p.estado === 'vacacion' ? '#ddf4e4' : p.estado === 'sinMarcar' ? '#fbd5d5' : '#fbe7a6';
    return { turno, trabajado, llegada: m.entrada ? x(minutosDe(m.entrada)) : null, colorTurno };
  }

  /** La linea de "ahora" en la barra, en %; null fuera de 06–20 o si no es hoy. */
  readonly ahoraX = computed(() => {
    const min = this.ahoraMin();
    if (!this.esHoy() || min < BARRA_DESDE || min > BARRA_HASTA) return null;
    return ((min - BARRA_DESDE) / (BARRA_HASTA - BARRA_DESDE)) * 100;
  });

  readonly horas = ['06', '09', '12', '15', '18', '20'];

  /** En Por dia: Entrada · Alm. · Regreso · Salida · Horas. */
  celdas(p: PersonaDia): Array<{ k: string; v: string | null; color: string | null }> {
    return [
      { k: 'Entrada', v: p.marcas.entrada, color: p.estado === 'sinMarcar' ? '#b42318' : p.minutosRetraso > 0 ? '#b45309' : null },
      { k: 'Alm.', v: p.marcas.salidaAlmuerzo, color: null },
      { k: 'Regreso', v: p.marcas.regreso, color: null },
      { k: 'Salida', v: p.marcas.salida, color: null },
      { k: 'Horas', v: p.minutosTrabajados > 0 ? this.duracion(p.minutosTrabajados) : null, color: '#0149b2' },
    ];
  }

  /** Por dia, sin marcas: "Turno 08:40 – 18:30", "Día libre" o el motivo. */
  sinMarcasTexto(p: PersonaDia): string {
    if (p.estado === 'programado') return `Turno ${this.turnoTexto(p)}`;
    if (p.estado === 'libre') return 'Día libre';
    return p.motivo ?? '';
  }

  /** Una celda de la semana: la llegada o un guion, con el color del estado. */
  celdaSemana(d: DiaSemana): { texto: string; color: string; fondo: string } {
    switch (d.estado) {
      case 'libre':
        return { texto: '', color: '#9aa4b2', fondo: 'transparent' };
      case 'sinMarcar':
        return { texto: 'Sin marcar', color: '#b42318', fondo: '#fff1f1' };
      case 'permiso':
        return { texto: 'Permiso', color: '#5b21b6', fondo: '#f1efff' };
      case 'vacacion':
        return { texto: 'Vacación', color: '#0f8a3c', fondo: '#ddf4e4' };
      case 'programado':
        return { texto: d.entradaEsperada ?? '', color: '#9aa4b2', fondo: 'transparent' };
      case 'tarde':
        return { texto: `${d.llegada ?? ''} · +${d.minutosRetraso}`, color: '#b45309', fondo: '#fff7e0' };
      default:
        return { texto: d.llegada ?? '—', color: '#0149b2', fondo: '#eef6ff' };
    }
  }
}

function fechaDe(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function minutosDe(hhmm: string | null): number {
  if (!hhmm) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function mensajeDe(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No se pudo cargar';
}
