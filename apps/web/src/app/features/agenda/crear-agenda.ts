import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { CheckboxModule } from 'primeng/checkbox';
import { MultiSelectModule } from 'primeng/multiselect';
import { textoDuracion } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar, fotoDe } from '../../core/avatar';
import { PRIORIDADES, type PrioridadTarea, type UsuarioMinDto } from './agenda.types';

/** Rango que viene de arrastrar en el calendario. */
export interface RangoSeleccion {
  fecha: string; // YYYY-MM-DD
  fechaFin?: string; // ultimo dia inclusive (seleccion de varios dias)
  horaInicio?: string; // HH:MM (solo en vistas con hora)
  horaFin?: string;
  todoElDia: boolean;
}

/** Evento existente que se abre para editar desde el calendario. */
export interface EventoEdicion {
  eventoId: number;
  titulo: string;
  descripcion: string | null;
  lugar: string | null;
  inicia: string; // ISO
  termina: string;
  todoElDia: boolean;
  editable: boolean;
  /** Reserva de agenda de citas: no se edita, solo se cancela. */
  esCita?: boolean;
  /** Si se abrio una ocurrencia de una serie: que dia (YYYY-MM-DD, clave UTC). */
  fechaOcurrencia?: string;
  serie?: boolean;
  /** Lo sumaron desde un anuncio: se sincroniza con el, no se edita aca. */
  anuncioId?: number | null;
}

type Frecuencia = 'diaria' | 'semanal' | 'quincenal' | 'mensual' | 'mensual_dia_semana' | 'anual';
const REPETICIONES: Array<{ value: Frecuencia | ''; label: string }> = [
  { value: '', label: 'No se repite' },
  { value: 'diaria', label: 'Todos los dias' },
  { value: 'semanal', label: 'Cada semana' },
  { value: 'quincenal', label: 'Cada dos semanas' },
  { value: 'mensual', label: 'Cada mes, el mismo dia' },
  { value: 'mensual_dia_semana', label: 'Cada mes, el mismo dia de la semana' },
  { value: 'anual', label: 'Cada anio' },
];

interface ParticipanteDto {
  usuarioId: number;
  respuesta: 'pendiente' | 'acepta' | 'rechaza';
  usuario: UsuarioMinDto;
}

/** Un grupo del organigrama al que se puede invitar de una vez. */
interface GrupoRef {
  tipo: 'equipo' | 'area' | 'cargo' | 'empresa';
  areaId?: number | null;
  cargo?: string | null;
  etiqueta?: string;
}

interface GrupoOpcion extends GrupoRef {
  etiqueta: string;
  conCuenta: number;
  sinCuenta: string[];
  /** Para el selector: identidad estable del grupo. */
  clave: string;
  texto: string;
}

interface DetalleEventoDto {
  id: number;
  creadoPorId: number;
  creadoPor: UsuarioMinDto;
  participantes: ParticipanteDto[];
  grupos?: GrupoRef[];
  recordatorios?: number[];
  recurrencia?: string | null;
  /** "Cada semana, los martes, hasta el ..." */
  repeticion?: string | null;
}

/** Opciones de "avisarme", en minutos antes del inicio. */
const RECORDATORIOS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Al empezar' },
  { value: 5, label: '5 minutos antes' },
  { value: 15, label: '15 minutos antes' },
  { value: 30, label: '30 minutos antes' },
  { value: 60, label: '1 hora antes' },
  { value: 120, label: '2 horas antes' },
  { value: 1440, label: '1 dia antes' },
  { value: 2880, label: '2 dias antes' },
  { value: 10080, label: '1 semana antes' },
];
const RECORDATORIOS_POR_DEFECTO = [1440, 15];

interface AgendaCitasOpcion {
  id: number;
  titulo: string;
  descripcion: string | null;
  duracionMin: number;
  dueno: UsuarioMinDto;
}

interface HuecoCita {
  inicia: string;
  termina: string;
}

const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];

/**
 * Crear desde el calendario (como Google Calendar): tarea o evento con el
 * rango arrastrado precargado, invitados de toda la empresa y respuestas.
 */
@Component({
  selector: 'app-crear-agenda',
  imports: [
    FormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    SelectButtonModule,
    CheckboxModule,
    MultiSelectModule,
    Avatar,
  ],
  templateUrl: './crear-agenda.html',
})
export class CrearAgenda {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);

  readonly visible = model(false);
  readonly rango = input<RangoSeleccion | null>(null);
  readonly evento = input<EventoEdicion | null>(null);
  /** Con que tipo abrir (desde el boton "Nuevo"); null = lo decide el rango. */
  readonly tipoInicial = input<'tarea' | 'evento' | 'cita' | null>(null);
  /** Si la empresa apago las citas, no se ofrecen. */
  readonly citasHabilitadas = input<boolean>(true);
  readonly cambio = output<void>();

  readonly tipos = [
    { label: 'Tarea', value: 'tarea' },
    { label: 'Evento', value: 'evento' },
    { label: 'Cita', value: 'cita' },
  ];
  readonly tiposDisponibles = computed(() =>
    this.citasHabilitadas() ? this.tipos : this.tipos.filter((t) => t.value !== 'cita'),
  );
  readonly prioridades = PRIORIDADES;

  readonly tipo = signal<'tarea' | 'evento' | 'cita'>('tarea');
  readonly guardando = signal(false);
  /** A quienes puedo asignarles tareas (segun mi rol). */
  readonly asignables = signal<UsuarioMinDto[]>([]);
  /** Todos los usuarios de la empresa: la lista para invitar, como Google. */
  readonly usuarios = signal<UsuarioMinDto[]>([]);
  /** Grupos del organigrama a los que puedo invitar de una vez (mi equipo, un area, un cargo...). */
  readonly grupos = signal<GrupoOpcion[]>([]);
  /** Invitados que estaran de permiso en la fecha del evento (se calcula al cambiar fecha o invitados). */
  readonly ausentes = signal<Ausente[]>([]);
  private temporizadorAusentes: ReturnType<typeof setTimeout> | null = null;
  /** Detalle del evento en edicion (organizador + respuestas). */
  readonly detalle = signal<DetalleEventoDto | null>(null);
  /** Agendas de citas publicadas por otros, para reservar. */
  readonly agendasCitas = signal<AgendaCitasOpcion[]>([]);
  readonly huecos = signal<HuecoCita[]>([]);
  readonly buscandoHuecos = signal(false);

  titulo = '';
  notas = '';
  lugar = '';
  prioridad: PrioridadTarea = 'media';
  fecha = '';
  fechaFin = '';
  horaInicio = '';
  horaFin = '';
  todoElDia = false;
  asignadosIds: number[] = [];
  invitadosIds: number[] = [];
  gruposClaves: string[] = [];
  recordatorios: number[] = [...RECORDATORIOS_POR_DEFECTO];
  readonly opcionesRecordatorio = RECORDATORIOS;
  repetir: Frecuencia | '' = '';
  repetirHasta = '';
  readonly opcionesRepetir = REPETICIONES;
  /** Al separar una ocurrencia, el padre abre el evento nuevo. */
  readonly separado = output<number>();
  citaAgendaId: number | null = null;
  citaInicia = '';

  /** Para invitar: todos menos yo (yo soy el organizador). */
  readonly invitables = computed(() =>
    this.usuarios().filter((x) => x.id !== this.auth.usuario()?.id),
  );

  /** Espera medio segundo desde el ultimo cambio y consulta quien estara de permiso. */
  revisarAusentes(): void {
    if (this.temporizadorAusentes) clearTimeout(this.temporizadorAusentes);
    this.temporizadorAusentes = setTimeout(() => void this.consultarAusentes(), 500);
  }

  private async consultarAusentes(): Promise<void> {
    if (this.tipo() !== 'evento' || !this.fecha) {
      this.ausentes.set([]);
      return;
    }
    const hayInvitados = this.invitadosIds.length > 0 || this.gruposClaves.length > 0;
    if (!hayInvitados) {
      this.ausentes.set([]);
      return;
    }
    try {
      const r = await this.api.post<Ausente[]>('/eventos/ausentes', {
        inicia: this.todoElDia ? `${this.fecha}T00:00` : aUtc(this.fecha, this.horaInicio || '00:00'),
        termina: this.todoElDia
          ? `${this.fechaFin || this.fecha}T23:59`
          : aUtc(this.fecha, this.horaFin || '23:59'),
        todoElDia: this.todoElDia,
        participantes: this.invitadosIds,
        grupos: this.gruposElegidos().map(({ tipo, areaId, cargo }) => ({ tipo, areaId, cargo })),
      });
      this.ausentes.set(r);
    } catch {
      this.ausentes.set([]);
    }
  }

  readonly textoDuracion = textoDuracion;

  etiquetaPermiso(tipo: string | null): string {
    if (!tipo) return 'no disponible';
    const e: Record<string, string> = {
      vacacion: 'vacaciones',
      licencia_medica: 'licencia medica',
      permiso_goce: 'permiso con goce',
      permiso_sin_goce: 'permiso sin goce',
      a_cuenta_vacacion: 'a cuenta de vacacion',
      compensacion: 'compensación',
      cumpleanos: 'medio día de cumpleaños',
      otro: 'permiso',
      permiso: 'permiso',
    };
    return e[tipo] ?? tipo.replace(/_/g, ' ');
  }

  gruposElegidos(): GrupoOpcion[] {
    return this.grupos().filter((g) => this.gruposClaves.includes(g.clave));
  }

  /** Gente de los grupos elegidos que no tiene cuenta: a ellos no les llega. */
  sinCuentaDeGrupos(): string[] {
    return [...new Set(this.gruposElegidos().flatMap((g) => g.sinCuenta))];
  }

  /** Cuantos recibiran la invitacion, aproximado (una persona puede estar en dos grupos). */
  invitadosEstimados(): number {
    return this.invitadosIds.length + this.gruposElegidos().reduce((n, g) => n + g.conCuenta, 0);
  }

  readonly soyOrganizador = computed(
    () => this.detalle()?.creadoPorId === this.auth.usuario()?.id,
  );

  /** Mi fila de participante (si me invitaron). */
  readonly miParticipacion = computed(
    () => this.detalle()?.participantes.find((p) => p.usuarioId === this.auth.usuario()?.id) ?? null,
  );

  readonly soloLectura = computed(
    () => this.editandoEvento && (!this.evento()?.editable || !!this.evento()?.esCita || !!this.evento()?.anuncioId),
  );

  /** Del evento sumado desde un anuncio, al anuncio. */
  verAnuncio(): void {
    const id = this.evento()?.anuncioId;
    if (!id) return;
    this.visible.set(false);
    void this.router.navigate(['/anuncios'], { queryParams: { id } });
  }

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const ev = this.evento();
      this.detalle.set(null);
      if (ev) {
        this.tipo.set('evento');
        this.titulo = ev.titulo;
        this.notas = ev.descripcion ?? '';
        this.lugar = ev.lugar ?? '';
        this.todoElDia = ev.todoElDia;
        this.fecha = ev.inicia.slice(0, 10);
        this.fechaFin = ev.termina.slice(0, 10);
        this.horaInicio = local(ev.inicia);
        this.horaFin = local(ev.termina);
        this.invitadosIds = [];
        this.gruposClaves = [];
        this.ausentes.set([]);
        this.recordatorios = [...RECORDATORIOS_POR_DEFECTO];
        this.repetir = '';
        this.repetirHasta = '';
        void this.cargarDetalle(ev.eventoId);
      } else {
        const r = this.rango();
        // Lo pidio el boton "Nuevo"; si no, arrastrar un rango con horas es un evento.
        const pedido = this.tipoInicial();
        this.tipo.set(pedido && (pedido !== 'cita' || this.citasHabilitadas()) ? pedido : r && !r.todoElDia ? 'evento' : 'tarea');
        this.titulo = '';
        this.notas = '';
        this.lugar = '';
        this.prioridad = 'media';
        this.fecha = r?.fecha ?? hoyIso();
        this.fechaFin = r?.fechaFin ?? this.fecha;
        this.horaInicio = r?.horaInicio ?? '09:00';
        this.horaFin = r?.horaFin ?? '10:00';
        this.todoElDia = r?.todoElDia ?? false;
        this.asignadosIds = [];
        this.invitadosIds = [];
        this.gruposClaves = [];
        this.ausentes.set([]);
        this.recordatorios = [...RECORDATORIOS_POR_DEFECTO];
        this.repetir = '';
        this.repetirHasta = '';
      }
      this.citaAgendaId = null;
      this.citaInicia = '';
      this.huecos.set([]);
      void this.cargarListas();
    });
  }

  private async cargarListas(): Promise<void> {
    const yo = this.auth.usuario()?.id;
    const [asignables, usuarios, agendas, grupos] = await Promise.all([
      this.api.get<UsuarioMinDto[]>('/tareas/asignables').catch(() => []),
      this.api.get<UsuarioMinDto[]>('/agenda/usuarios').catch(() => []),
      this.api.get<AgendaCitasOpcion[]>('/citas/agendas').catch(() => []),
      this.api.get<Omit<GrupoOpcion, 'clave' | 'texto'>[]>('/agenda/grupos').catch(() => []),
    ]);
    this.asignables.set(asignables);
    this.usuarios.set(usuarios);
    this.grupos.set(
      grupos.map((g) => ({
        ...g,
        clave: claveDeGrupo(g),
        texto: `${g.etiqueta} · ${g.conCuenta}${g.sinCuenta.length ? ` (+${g.sinCuenta.length} sin cuenta)` : ''}`,
      })),
    );
    // la propia no se lista: uno no reserva consigo mismo
    this.agendasCitas.set(agendas.filter((a) => a.dueno.id !== yo));
    if (this.agendasCitas().length === 1) {
      this.citaAgendaId = this.agendasCitas()[0]!.id;
      void this.buscarHuecos();
    }
  }

  /** Huecos libres de la agenda elegida para la fecha elegida. */
  async buscarHuecos(): Promise<void> {
    this.citaInicia = '';
    if (!this.citaAgendaId || !this.fecha) {
      this.huecos.set([]);
      return;
    }
    this.buscandoHuecos.set(true);
    try {
      const h = await this.api.get<HuecoCita[]>(
        `/citas/agendas/${this.citaAgendaId}/disponibilidad?desde=${this.fecha}&hasta=${this.fecha}`,
      );
      this.huecos.set(h);
    } catch {
      this.huecos.set([]);
    } finally {
      this.buscandoHuecos.set(false);
    }
  }

  agendaElegida(): AgendaCitasOpcion | null {
    return this.agendasCitas().find((a) => a.id === this.citaAgendaId) ?? null;
  }

  /** El hueco marcado, para mostrar el resumen antes de reservar. */
  huecoElegido(): HuecoCita | null {
    return this.huecos().find((h) => h.inicia === this.citaInicia) ?? null;
  }

  horaLocal(isoStr: string): string {
    return local(isoStr);
  }

  /** '2026-08-21' -> '21/08'. */
  fechaCorta(): string {
    return this.fecha ? `${this.fecha.slice(8, 10)}/${this.fecha.slice(5, 7)}` : '';
  }

  private async cargarDetalle(eventoId: number): Promise<void> {
    try {
      const d = await this.api.get<DetalleEventoDto>(`/eventos/${eventoId}`);
      this.detalle.set(d);
      this.invitadosIds = d.participantes
        .map((p) => p.usuarioId)
        .filter((id) => id !== d.creadoPorId);
      this.gruposClaves = (d.grupos ?? []).map((g) => claveDeGrupo(g));
      this.recordatorios = d.recordatorios ?? [...RECORDATORIOS_POR_DEFECTO];
      const rep = deRegla(d.recurrencia ?? null);
      this.repetir = rep.frecuencia;
      this.repetirHasta = rep.hasta;
    } catch {
      // sin permiso de detalle: el modal queda en solo lectura basica
    }
  }

  get editandoEvento(): boolean {
    return this.evento() !== null;
  }

  nombre(u: UsuarioMinDto | null | undefined): string {
    return u?.nombreCompleto || u?.email || '';
  }

  /** La foto de perfil (plana en las listas, anidada en eventos y citas). */
  readonly fotoDe = fotoDe;

  colorDe(u: UsuarioMinDto): string {
    let h = 0;
    for (const c of this.nombre(u)) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  etiquetaRespuesta(r: ParticipanteDto['respuesta']): string {
    return r === 'acepta' ? 'Acepto' : r === 'rechaza' ? 'Rechazo' : 'Pendiente';
  }

  async guardar(): Promise<void> {
    if (this.tipo() === 'cita') {
      await this.reservarCita();
      return;
    }
    if (!this.titulo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele un titulo' });
      return;
    }
    this.guardando.set(true);
    try {
      if (this.tipo() === 'tarea') {
        await this.api.post('/tareas', {
          titulo: this.titulo.trim(),
          descripcion: this.notas.trim() || null,
          prioridad: this.prioridad,
          fechaLimite: this.fecha || null,
          ...(this.asignadosIds.length ? { asignadosIds: this.asignadosIds } : {}),
        });
      } else {
        // Las horas van en UTC (toISOString): si se mandara la hora "cruda",
        // el resultado dependeria de la zona horaria del servidor.
        const cuerpo = {
          titulo: this.titulo.trim(),
          descripcion: this.notas.trim() || null,
          lugar: this.lugar.trim() || null,
          inicia: this.todoElDia ? `${this.fecha}T00:00` : aUtc(this.fecha, this.horaInicio),
          termina: this.todoElDia
            ? `${this.fechaFin || this.fecha}T23:59`
            : aUtc(this.fecha, this.horaFin),
          todoElDia: this.todoElDia,
          participantes: this.invitadosIds,
          grupos: this.gruposElegidos().map(({ tipo, areaId, cargo }) => ({ tipo, areaId, cargo })),
          recordatorios: this.recordatorios,
          repetir: this.repetir ? { frecuencia: this.repetir, hasta: this.repetirHasta || null } : null,
        };
        const ev = this.evento();
        const r = ev
          ? await this.api.patch<RespuestaEvento>(`/eventos/${ev.eventoId}`, cuerpo)
          : await this.api.post<RespuestaEvento>('/eventos', cuerpo);
        if (r.sinCuenta?.length) {
          this.toast.add({
            severity: 'warn',
            summary: `${r.sinCuenta.length} sin cuenta: no les llega`,
            detail: r.sinCuenta.slice(0, 6).join(', ') + (r.sinCuenta.length > 6 ? '…' : ''),
            life: 8000,
          });
        }
        if (r.ausentes?.length) {
          this.toast.add({
            severity: 'warn',
            summary: `${r.ausentes.length} ${r.ausentes.length === 1 ? 'invitado estara' : 'invitados estaran'} de permiso`,
            detail: r.ausentes.map((x) => x.nombre).slice(0, 6).join(', '),
            life: 8000,
          });
        }
      }
      this.visible.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado en tu agenda' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  private async reservarCita(): Promise<void> {
    if (!this.citaAgendaId) {
      this.toast.add({ severity: 'warn', summary: 'Elige con quién es la cita' });
      return;
    }
    if (!this.citaInicia) {
      this.toast.add({ severity: 'warn', summary: 'Elige un horario libre' });
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.post(`/citas/agendas/${this.citaAgendaId}/reservar`, {
        inicia: this.citaInicia,
        notas: this.notas.trim() || null,
      });
      this.visible.set(false);
      this.toast.add({ severity: 'success', summary: 'Cita reservada' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo reservar', detail: msg(e) });
      // el hueco pudo habersele adelantado otro: refrescar la lista
      void this.buscarHuecos();
    } finally {
      this.guardando.set(false);
    }
  }

  /** El invitado responde sin editar nada mas, como en Google. */
  async responder(respuesta: 'acepta' | 'rechaza'): Promise<void> {
    const ev = this.evento();
    if (!ev) return;
    try {
      await this.api.post(`/eventos/${ev.eventoId}/respuesta`, { respuesta });
      await this.cargarDetalle(ev.eventoId);
      this.toast.add({
        severity: 'success',
        summary: respuesta === 'acepta' ? 'Confirmaste tu asistencia' : 'Rechazaste la invitacion',
      });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo responder', detail: msg(e) });
    }
  }

  /** Solo esta ocurrencia de la serie: queda como excepcion y la serie sigue. */
  async cancelarSoloEsteDia(): Promise<void> {
    const ev = this.evento();
    if (!ev?.fechaOcurrencia || !confirm(`Cancelar "${ev.titulo}" solo el ${ev.fechaOcurrencia.split('-').reverse().join('/')}?`)) return;
    try {
      await this.api.post(`/eventos/${ev.eventoId}/cancelar`, { soloFecha: ev.fechaOcurrencia });
      this.visible.set(false);
      this.toast.add({ severity: 'success', summary: 'Ese dia quedo cancelado', detail: 'La serie sigue.' });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cancelar', detail: msg(e) });
    }
  }

  /** Separa esta ocurrencia para editarla sola; el padre abre el evento nuevo. */
  async editarSoloEsteDia(): Promise<void> {
    const ev = this.evento();
    if (!ev?.fechaOcurrencia) return;
    try {
      const nuevo = await this.api.post<{ id: number }>(`/eventos/${ev.eventoId}/separar`, { fecha: ev.fechaOcurrencia });
      this.toast.add({ severity: 'info', summary: 'Separado de la serie', detail: 'Lo que cambies aca vale solo para este dia.' });
      this.cambio.emit();
      this.separado.emit(nuevo.id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo separar', detail: msg(e) });
    }
  }

  async cancelarEvento(): Promise<void> {
    const ev = this.evento();
    const que = ev?.serie ? 'toda la serie' : ev?.esCita ? 'la cita' : 'el evento';
    if (!ev || !confirm(`Cancelar ${que} "${ev.titulo}"?`)) return;
    try {
      await this.api.post(`/eventos/${ev.eventoId}/cancelar`, {});
      this.visible.set(false);
      this.toast.add({
        severity: 'success',
        summary: ev.esCita ? 'Cita cancelada' : 'Evento cancelado',
      });
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cancelar', detail: msg(e) });
    }
  }
}

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Fecha y hora locales del navegador -> ISO UTC. */
function aUtc(fecha: string, hora: string): string {
  return new Date(`${fecha}T${hora}:00`).toISOString();
}

/** ISO -> HH:MM en hora local del navegador. */
function local(isoStr: string): string {
  const d = new Date(isoStr);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}

interface Ausente {
  usuarioId: number;
  nombre: string;
  /** null: quien arma el evento no puede ver el tipo de permiso de esa persona. */
  tipo: string | null;
  desde: string;
  hasta: string;
  medioDia: boolean;
  /** Medio día con su mitad o unas horas (ADR-096). */
  mitad?: string | null;
  horaDesde?: string | null;
  horaHasta?: string | null;
}

interface RespuestaEvento {
  participantes: unknown[];
  sinCuenta?: string[];
  ausentes?: Ausente[];
}

/** De la regla guardada a lo que muestra el selector (inverso de lo que arma la API). */
function deRegla(regla: string | null): { frecuencia: Frecuencia | ''; hasta: string } {
  if (!regla) return { frecuencia: '', hasta: '' };
  const partes = Object.fromEntries(regla.split(';').map((p) => p.split('=') as [string, string]));
  const intervalo = Number(partes['INTERVAL'] ?? '1');
  let frecuencia: Frecuencia | '' = '';
  switch (partes['FREQ']) {
    case 'DAILY':
      frecuencia = 'diaria';
      break;
    case 'WEEKLY':
      frecuencia = intervalo === 2 ? 'quincenal' : 'semanal';
      break;
    case 'MONTHLY':
      frecuencia = partes['BYDAY'] ? 'mensual_dia_semana' : 'mensual';
      break;
    case 'YEARLY':
      frecuencia = 'anual';
      break;
  }
  const until = partes['UNTIL'] ?? '';
  const hasta = until.length >= 8 ? `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}` : '';
  return { frecuencia, hasta };
}

/** Identidad estable de un grupo para el selector. */
function claveDeGrupo(g: GrupoRef): string {
  return `${g.tipo}:${g.areaId ?? ''}:${(g.cargo ?? '').toLowerCase()}`;
}
