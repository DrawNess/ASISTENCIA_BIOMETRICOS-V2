import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { SelectModule } from 'primeng/select';
import { textoDuracion, textoHoras } from '@asistencia/shared';
import { AuthService } from '../../core/auth.service';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { Avatar } from '../../core/avatar';
import { TIPOS_PERMISO, type CadenaDto, type PermisoDto } from './permiso-modelo';
import {
  NOMBRE_TIPO,
  diaCorto,
  diasCorridos,
  estiloTipo,
  mesLargo,
  rangoFechas,
} from './permiso-vista';
import {
  dias as fmtDias,
  saldoActivo,
  type MisVacacionesDto,
  type VacacionesDto,
  type PreviaDto,
} from '../vacaciones/vacaciones-modelo';
import {
  ESTILO_HORA_EXTRA,
  bsHoras,
  factorTexto,
  horasTexto,
  type DiaHoraExtraDto,
  type ReglasHorasExtra,
} from './hora-extra-vista';

/** Tipos que descuentan del saldo de vacacion (ADR-022). */
const TIPOS_VACACION = ['vacacion', 'a_cuenta_vacacion'];

/** Días de lunes a sábado entre dos fechas ISO, ambas incluidas: lo que se cuenta mientras la API no responde (ADR-085). */
function diasLunesASabado(desde: string, hasta: string): number {
  let n = 0;
  for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 86_400_000) {
    if (new Date(t).getUTCDay() !== 0) n++;
  }
  return n;
}

/** Lo que se puede pedir en un solo lugar (ADR-063). */
export type Que = 'permiso' | 'vacacion' | 'anticipo' | 'prestamo' | 'horas_extra' | 'cumpleanos';

/** GET /permisos/cumpleanos (ADR-128): la ventana del medio día de cumpleaños y si ya se pidió. */
interface CumpleDto {
  conFecha: boolean;
  abierta: boolean;
  cumple: string | null;
  desde: string | null;
  hasta: string | null;
  pedido: { id: number; fecha: string; estado: string } | null;
}

/** El motivo que se propone al pedir el medio día de cumpleaños (se puede cambiar). */
const MOTIVO_CUMPLE = 'Mi medio día de cumpleaños';

/** Lo que dura (ADR-096): días enteros, medio día o unas horas (estos dos, de un solo día). */
type Duracion = 'dias' | 'medio' | 'horas';

/** GET /permisos/horas: el horario de un día y los minutos que cubren las horas pedidas (ADR-096). */
interface HorarioDiaDto {
  fecha: string;
  turno: string | null;
  feriado: string | null;
  bloques: Array<{ inicio: string; fin: string }>;
  /** Los minutos de todo el horario de ese día. */
  total: number;
  minutos: number | null;
}

/** Un permiso por horas es de hasta 8 horas (ADR-096): lo mismo que revisa la API. */
const MAX_MINUTOS_POR_HORAS = 8 * 60;

/** Como califica RRHH un permiso (al registrarlo por otra persona, o al aprobar). */
const CALIFICACIONES = ['permiso_goce', 'permiso_sin_goce', 'licencia_medica', 'a_cuenta_vacacion', 'compensacion', 'otro'];

/** La pista de un permiso: de que se trata, solo orienta a RRHH (ADR-063). */
export const PISTAS = [
  { value: 'salud', label: 'Salud' },
  { value: 'tramite', label: 'Trámite' },
  { value: 'familiar', label: 'Familiar' },
  { value: 'personal', label: 'Personal' },
] as const;

/** GET /adelantos/mio: lo que la persona puede pedir de anticipo o préstamo. */
interface MioDinero {
  puedePedir: boolean;
  cuotasMaximas: number;
  soloPrestamos: boolean;
  limite: LimiteDinero | null;
  /** Las reglas de RR.HH. aplicadas a la persona (ADR-074); con `conReglas`, mandan sobre el tope solo. */
  elegibilidad: {
    conReglas: boolean;
    anticipo: { permitido: boolean; motivo: string | null; maxBs: number };
    prestamo: { permitido: boolean; motivo: string | null; maxBs: number; topeIndemnizacion?: boolean };
  } | null;
}

interface LimiteDinero {
  puede: boolean;
  motivo: string | null;
  desde: string | null;
  disponible: number;
  debe: number;
  enTramite: number;
}

/** Los mismos tipos de siempre, en el orden de la maqueta. */
const ORDEN_TIPO = Object.keys(NOMBRE_TIPO);

/** La línea de cada tarjeta de tipo: qué descuenta (maqueta-permiso-nuevo.html). */
const EXPLICACION: Record<string, string> = {
  permiso_goce: 'No descuenta vacaciones ni sueldo',
  permiso_sin_goce: 'Se descuenta del sueldo',
  licencia_medica: 'No descuenta vacaciones',
  compensacion: 'Por un buen trabajo: no descuenta sueldo ni vacaciones',
  otro: 'No descuenta vacaciones',
};

/** GET /agenda/ausencias: permisos aprobados de mi gente (solo jefe y RRHH tienen esa capa). */
interface AusenciaDto {
  meta: { permisoId: number; empleadoId: number; nombre: string; area: string | null; desde: string; hasta: string };
}

/** Un día del calendario del paso 3. */
interface DiaCal {
  fecha: string;
  dia: number;
  /** No se trabaja: domingo, día libre del horario o feriado (ADR-085). Mientras la API no responde, solo el domingo. */
  finde: boolean;
  hoy: boolean;
  elegido: boolean;
  inicio: boolean;
  fin: boolean;
  otraAusencia: boolean;
  /** Antes de lo que permite la anticipacion de vacaciones (ADR-063): no se puede elegir. */
  bloqueado: boolean;
}

/**
 * Nueva solicitud v2 (maqueta-permiso-nuevo.html): cuatro pasos y un resumen
 * al costado. Pagina y no modal porque el texto importa — RRHH lo imprime
 * como respaldo — y un modal invita a escribir dos lineas apuradas.
 *
 * Mismo formulario, mismas validaciones y el mismo POST /permisos de antes.
 * La API guarda un rango (desde-hasta): el calendario elige un rango (primer
 * toque desde, segundo hasta) y no días sueltos. Con un solo día se elige lo
 * que dura (ADR-096): el día completo, medio día (la mañana o la tarde) o,
 * en un permiso, unas horas.
 */
@Component({
  selector: 'app-permiso-nuevo',
  imports: [RouterLink, ReactiveFormsModule, FormsModule, SelectModule, Avatar],
  templateUrl: './permiso-nuevo.html',
})
export class PermisoNuevo implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly tipos = TIPOS_PERMISO;
  /** Que haria esta solicitud con el saldo de vacacion (solo tipos que descuentan). */
  readonly previa = signal<PreviaDto | null>(null);
  readonly calculandoPrevia = signal(false);
  readonly fmtDias = fmtDias;
  readonly cadena = signal<CadenaDto | null>(null);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly enviando = signal(false);
  readonly cargando = signal(true);
  /** Saldo de vacaciones de la persona elegida, para la tarjeta de tipo (antes de elegir fechas). */
  readonly saldo = signal<number | null>(null);
  /** Permisos aprobados de la gente del que pide (solo jefe/RRHH tienen esa capa). */
  readonly ausencias = signal<AusenciaDto[]>([]);
  /** Mes que muestra el calendario (año, mes 0-11). */
  readonly mes = signal(mesDe(new Date()));
  /** Los días del mes visible que la persona no trabaja (domingo, libres del horario, feriados): GET /permisos/dias-habiles (ADR-085). */
  readonly noLaborables = signal<ReadonlySet<string> | null>(null);
  /** Días hábiles del rango elegido según la API; null mientras no llega o si no hay rango. */
  readonly habiles = signal<{ desde: string; hasta: string; n: number } | null>(null);
  /** El horario del día elegido y lo que cubren las horas (ADR-096), con lo que se preguntó. */
  readonly horarioDia = signal<(HorarioDiaDto & { desde: string; hasta: string; empleadoId: number | null }) | null>(null);

  /** rrhh/admin pueden registrar el permiso por otra persona. */
  readonly esGestor = computed(() => this.auth.tiene('permisos.gestionar'));

  // ---- ¿Qué necesitas? (ADR-063) ----
  readonly que = signal<Que>('permiso');
  readonly puedeAnticipo = this.auth.tiene('adelantos.pedir');
  readonly puedePrestamo = this.auth.tiene('prestamos.pedir');
  readonly dinero = signal<MioDinero | null>(null);
  readonly monto = signal<number | null>(null);
  readonly cuotas = signal(2);
  readonly pista = signal<string | null>(null);
  readonly pistas = PISTAS;
  /** Lo mas pronto que se puede salir de vacacion (la anticipacion). */
  readonly anticipacion = signal<{ diasHabiles: number; dias?: number; corridos?: boolean; desde: string | null } | null>(null);
  readonly esDinero = computed(() => this.que() === 'anticipo' || this.que() === 'prestamo');
  /** Medio día de cumpleaños (ADR-128): solo para uno mismo, con la ventana abierta. */
  readonly cumple = signal<CumpleDto | null>(null);
  readonly esCumple = computed(() => this.que() === 'cumpleanos');
  /**
   * Los dias que ya pasaron (2026-12-02): sin el permiso «Pedir permisos de dias pasados», desde
   * hoy; con el, hasta los dias habiles atras de la regla (`desde` null = sin limite).
   */
  readonly pasados = signal<{ puede: boolean; dias: number | null; desde: string | null; hoy: string } | null>(null);
  /** El primer dia que se puede elegir por los dias pasados; null si no hay limite (o RR.HH. registra por otra persona). */
  readonly primerDiaPasado = computed(() => (this.altaDirecta() || this.esCumple() ? null : (this.pasados()?.desde ?? null)));

  // ---- Horas extra (ADR-070): un dia del mes, lo que marco el reloj, lo aprueba RRHH ----
  readonly puedeHorasExtra = this.auth.tiene('horas_extra.pedir');
  readonly esHorasExtra = computed(() => this.que() === 'horas_extra');
  /** GET /horas-extra/dias del mes elegido. */
  readonly extra = signal<{ reglas: ReglasHorasExtra; sueldo: number | null; dias: DiaHoraExtraDto[] } | null>(null);
  readonly cargandoExtra = signal(false);
  readonly mesExtra = signal(mesIso(new Date()));
  readonly diaExtra = signal<string | null>(null);
  /** Las horas que se piden del dia; de fabrica, todo lo que se puede. */
  readonly horasExtra = signal<number | null>(null);
  readonly diaExtraElegido = computed(() => this.extra()?.dias.find((d) => d.fecha === this.diaExtra()) ?? null);
  readonly mesExtraTexto = computed(() => {
    const [a, m] = this.mesExtra().split('-').map(Number) as [number, number];
    return mesLargo(a, m - 1);
  });
  readonly esMesExtraActual = computed(() => this.mesExtra() >= mesIso(new Date()));
  /** Cuanto saldria, con las reglas: valor hora x factor x horas. */
  readonly montoExtra = computed(() => {
    const x = this.extra();
    const d = this.diaExtraElegido();
    const h = this.horasExtra();
    if (!x || !d || !x.sueldo || !h) return null;
    const valorHora = x.sueldo / x.reglas.diasMes / x.reglas.horasDia;
    return Math.round(valorHora * d.factor * h * 100) / 100;
  });
  readonly extraValida = computed(() => {
    const d = this.diaExtraElegido();
    const h = this.horasExtra();
    return !!d && d.puedePedir && h !== null && h > 0 && h <= d.horasPedibles + 1e-9 && this.largoMotivo() >= 3;
  });
  readonly horasTexto = horasTexto;
  readonly factorTexto = factorTexto;

  // Controles explicitos: el rango es un array y la forma de tupla del
  // FormBuilder lo confunde con [valor, validadores].
  readonly form = this.fb.group({
    empleadoId: this.fb.control<number | null>(null),
    tipo: this.fb.nonNullable.control('permiso', Validators.required),
    rango: this.fb.control<Date[] | null>(null, Validators.required),
    // Lo que dura (ADR-096): con un solo día, medio día (la mañana o la tarde) o unas horas.
    duracion: this.fb.nonNullable.control<Duracion>('dias'),
    mitad: this.fb.nonNullable.control<'manana' | 'tarde'>('manana'),
    horaDesde: this.fb.nonNullable.control(''),
    horaHasta: this.fb.nonNullable.control(''),
    motivo: this.fb.nonNullable.control('', [Validators.required, Validators.minLength(3)]),
    // Registro de RRHH (ADR-060): el documento que autorizo la vacacion.
    documento: this.fb.nonNullable.control<'formulario' | 'cronica' | 'otro'>('formulario'),
    documentoDetalle: this.fb.nonNullable.control(''),
  });

  readonly documentos = [
    { value: 'formulario', label: 'Formulario de solicitud de vacaciones' },
    { value: 'cronica', label: 'Crónica laboral' },
    { value: 'otro', label: 'Otro documento' },
  ];

  /** El formulario como señal: el resumen se actualiza con cada cambio. */
  readonly valor = signal(this.form.getRawValue());
  readonly valido = signal(false);

  /** Quien recibe la etapa 1. Sin jefe de area, arranca directo en RRHH. */
  readonly primerDestino = computed(() => {
    const c = this.cadena();
    if (!c) return null;
    const titular = c.jefes.find((j) => !j.esSuplente) ?? c.jefes[0] ?? null;
    if (!titular) return null;
    // Si el que aprueba es el jefe de un area de arriba, se dice cual.
    return {
      quien: titular,
      etapa: c.etapa ?? (c.apruebaVia ? `Jefe de ${c.apruebaVia.nombre}` : 'Jefe de área'),
    };
  });

  /** Antes del jefe, el visto bueno de quien coordina la sede, si el cargo lo pide (ADR-097). */
  readonly vistoBueno = computed(() => {
    const vb = this.cadena()?.vistoBueno;
    const quien = vb?.personas.find((x) => !x.esSuplente) ?? vb?.personas[0] ?? null;
    return vb && quien ? { quien, etapa: vb.etapa ?? 'Visto bueno', mas: vb.personas.length - 1 } : null;
  });

  /**
   * Alta directa: RRHH registrando a otra persona. La API la crea ya aprobada
   * (caso V1), sin pasar por la cadena; el resumen lo dice en vez de "Le va a llegar a".
   */
  readonly altaDirecta = computed(() => {
    const id = this.valor().empleadoId;
    return this.esGestor() && !!id && id !== this.auth.usuario()?.empleadoId;
  });

  readonly esVacacion = computed(() => !this.esDinero() && TIPOS_VACACION.includes(this.valor().tipo));

  /** Un solo día elegido: recién ahí se elige medio día o unas horas (ADR-096). */
  readonly unDia = computed(() => {
    const s = this.elegidos();
    return !!s && s.desde === s.hasta;
  });

  /**
   * Lo que dura según lo elegido: con varios días, siempre días enteros. Las
   * vacaciones van siempre por días completos (2026-11-18).
   */
  readonly duracion = computed<Duracion>(() =>
    this.esCumple() ? 'medio' : this.unDia() && !this.esVacacion() ? this.valor().duracion : 'dias',
  );

  readonly opcionesDuracion = [
    { value: 'dias' as const, label: 'Día completo' },
    { value: 'medio' as const, label: 'Medio día' },
    { value: 'horas' as const, label: 'Unas horas' },
  ];

  /** "08:40 a 13:00 y 14:00 a 18:30": el horario del día elegido. */
  readonly horarioTexto = computed(() => {
    const h = this.horarioDia();
    return h?.bloques.length ? h.bloques.map((b) => `${b.inicio} a ${b.fin}`).join(' y ') : null;
  });

  /**
   * Un día de hasta 5 horas (el sábado, 08:40 a 13:00) ya es medio día: el medio día lo cubre
   * entero y no se elige la mañana o la tarde (como el motor, 2026-11-20). El horario entero, o null.
   */
  readonly diaCortoEntero = computed(() => {
    const b = this.horarioDia()?.bloques ?? [];
    if (!b.length || this.horarioDia()?.fecha !== this.elegidos()?.desde) return null;
    const total = b.reduce((s, x) => s + duracionMin(x.inicio, x.fin), 0);
    return total <= 300 ? `${b[0]!.inicio} a ${b[b.length - 1]!.fin}` : null;
  });

  /** Las dos mitades con sus horas: la mañana es el primer bloque y la tarde, del segundo al final (como el motor). */
  readonly mitades = computed(() => {
    const b = this.horarioDia()?.bloques ?? [];
    const primero = b[0];
    const ultimo = b[b.length - 1];
    let manana: string | null = null;
    let tarde: string | null = null;
    if (primero && ultimo && b.length > 1) {
      manana = `${primero.inicio} a ${primero.fin}`;
      tarde = `${b[1]!.inicio} a ${ultimo.fin}`;
    } else if (primero) {
      const medio = mitadDelBloque(primero.inicio, primero.fin);
      manana = `${primero.inicio} a ${medio}`;
      tarde = `${medio} a ${primero.fin}`;
    }
    return [
      { value: 'manana' as const, label: 'Por la mañana', horas: manana },
      { value: 'tarde' as const, label: 'Por la tarde', horas: tarde },
    ];
  });

  /** Unas horas: lo que cubren del horario y si se pueden pedir (lo mismo que revisa la API, ADR-096). */
  readonly horas = computed<{ minutos: number | null; error: string | null } | null>(() => {
    if (this.duracion() !== 'horas') return null;
    const { horaDesde, horaHasta } = this.valor();
    if (!horaDesde || !horaHasta) return { minutos: null, error: null };
    if (horaDesde >= horaHasta) return { minutos: null, error: 'La hora de vuelta tiene que ser después de la hora de salida.' };
    const h = this.horarioDia();
    if (!h || h.fecha !== this.elegidos()?.desde || h.desde !== horaDesde || h.hasta !== horaHasta) return { minutos: null, error: null };
    if (!h.bloques.length) return { minutos: null, error: h.feriado ? `Ese día es feriado (${h.feriado}): no hace falta permiso.` : 'Ese día no se trabaja según el horario.' };
    const m = h.minutos ?? 0;
    if (m === 0) return { minutos: 0, error: `Esas horas quedan fuera del horario de ese día (${this.horarioTexto()}).` };
    if (m >= h.total) return { minutos: m, error: 'Esas horas cubren todo el horario de ese día: elige Día completo.' };
    if (m > MAX_MINUTOS_POR_HORAS) return { minutos: m, error: 'Son más de 8 horas: elige Medio día o Día completo.' };
    return { minutos: m, error: null };
  });

  /** Lo que dura se puede enviar: días o medio día siempre; unas horas, con su cuenta y sin error. */
  readonly duracionValida = computed(() => {
    const h = this.horas();
    return !h || (!!h.minutos && !h.error);
  });

  /** La anticipacion corre para quien pide su vacacion; RRHH que registra no la tiene. */
  readonly conAnticipacion = computed(() => this.que() === 'vacacion' && !this.altaDirecta() && !!this.anticipacion()?.desde);
  /**
   * Urgente: se puede pedir antes de la anticipacion como excepcion, que decide el jefe o
   * RR.HH. (2026-11-18). Mientras no se marque, los dias de antes no se pueden elegir.
   */
  readonly urgente = signal(false);
  readonly bloqueaAnticipacion = computed(() => this.conAnticipacion() && !this.urgente());
  /** "7 días" o "3 días hábiles". */
  readonly plazoAnticipacion = computed(() => {
    const a = this.anticipacion();
    if (!a) return '';
    const n = a.dias ?? a.diasHabiles;
    return a.corridos ? (n === 7 ? 'una semana' : `${n} días`) : `${n} días hábiles`;
  });
  /** Los dias elegidos empiezan antes de la anticipacion: va como excepcion. */
  readonly esExcepcion = computed(() => {
    const sel = this.elegidos();
    return this.conAnticipacion() && this.urgente() && !!sel && sel.desde < (this.anticipacion()?.desde ?? '');
  });

  marcarUrgente(v: boolean): void {
    this.urgente.set(v);
    const sel = this.elegidos();
    if (!v && sel && sel.desde < (this.anticipacion()?.desde ?? '')) this.form.controls.rango.setValue(null);
  }

  /**
   * RRHH registra una vacacion de otra persona (ADR-060): una que ya se tomo
   * o que ya autorizo en papel. Queda aprobada, con su documento, y el saldo
   * no la frena (es un hecho); lo que diria la previa queda como aviso.
   */
  readonly registro = computed(() => this.altaDirecta() && this.esVacacion());

  /** A dónde volver al terminar o cancelar (la ficha de la persona); sin él, a Solicitudes. */
  readonly volver = signal<string | null>(null);

  /** La solicitud no se puede enviar si el saldo la frena; un registro de RRHH, solo si no hay dias habiles. */
  readonly bloqueada = computed(() => {
    if (this.esDinero()) return !this.dineroValido();
    if (this.esHorasExtra()) return !this.extraValida();
    if (!this.duracionValida()) return true;
    const p = this.previa();
    if (this.registro()) return !!p?.aplica && (p.dias ?? 0) === 0;
    return (p?.bloqueos?.length ?? 0) > 0;
  });

  /** Paso 1: la persona elegida (o uno mismo), con su área. */
  readonly persona = computed(() => {
    const id = this.valor().empleadoId;
    if (id) {
      const e = this.empleados().find((x) => x.id === id);
      if (e) return { id: e.id, nombre: e.nombre, area: e.area?.nombre ?? null, fotoUrl: e.fotoUrl ?? null, yo: false };
    }
    const c = this.cadena();
    return c?.empleado
      ? { id: c.empleado.id, nombre: c.empleado.nombre, area: c.area?.nombre ?? null, fotoUrl: c.empleado.fotoUrl ?? null, yo: true }
      : null;
  });

  /** Paso 2: lo que se puede pedir, como tarjetas (ADR-063). Anticipo y préstamo son siempre para uno mismo. */
  readonly opcionesQue = computed(() => {
    const otra = this.altaDirecta();
    const saldo = this.saldo();
    const ant = this.anticipacion();
    const lp = (fallback: string, prestamo = false) => {
      const l = this.limiteDe(prestamo);
      return l ? (l.puede ? `Puedes pedir hasta ${bs(l.disponible)}` : (l.motivo ?? fallback)) : fallback;
    };
    const ep = estiloTipo('permiso');
    const ev = estiloTipo('vacacion');
    const lista: Array<{ value: Que; titulo: string; linea: string; icono: string; fondo: string; color: string }> = [
      {
        value: 'permiso',
        titulo: 'Permiso',
        linea: otra ? 'Eliges el tipo al registrarlo' : 'RR.HH. decide si es con goce, sin goce o licencia médica',
        icono: ep.icono,
        fondo: ep.fondo,
        color: ep.color,
      },
      {
        value: 'vacacion',
        titulo: 'Vacaciones',
        linea:
          (saldo !== null ? `${otra ? 'Su' : 'Tu'} saldo: ${fmtDias(saldo)} días` : 'Descuenta del saldo') +
          (!otra && ant?.diasHabiles ? ` · con ${this.plazoAnticipacion()} de anticipación` : ''),
        icono: ev.icono,
        fondo: ev.fondo,
        color: ev.color,
      },
    ];
    const c = this.cumple();
    if (!otra && c?.abierta && !c.pedido && c.hasta) {
      const ec = estiloTipo('cumpleanos');
      lista.push({
        value: 'cumpleanos',
        titulo: 'Medio día de cumpleaños',
        linea: `La mañana o la tarde de un día, hasta el ${diaCorto(c.hasta)}`,
        icono: ec.icono,
        fondo: ec.fondo,
        color: ec.color,
      });
    }
    if (!otra && this.puedeAnticipo && !this.dinero()?.soloPrestamos) {
      lista.push({ value: 'anticipo', titulo: 'Anticipo', linea: `${lp('Una parte del sueldo')} · se descuenta entero`, icono: 'pi-wallet', fondo: '#e6f6ec', color: '#1f7a43' });
    }
    if (!otra && this.puedePrestamo) {
      lista.push({ value: 'prestamo', titulo: 'Préstamo', linea: `${lp('En cuotas', true)} · en cuotas mensuales`, icono: 'pi-money-bill', fondo: '#fff1e0', color: '#a35a00' });
    }
    if (!otra && this.puedeHorasExtra) {
      lista.push({
        value: 'horas_extra',
        titulo: 'Horas extra',
        linea: 'Lo que marcaste de más, por día · lo aprueba RR.HH. y va a la planilla',
        icono: ESTILO_HORA_EXTRA.icono,
        fondo: ESTILO_HORA_EXTRA.fondo,
        color: ESTILO_HORA_EXTRA.color,
      });
    }
    return lista;
  });

  readonly queElegido = computed(() => this.opcionesQue().find((o) => o.value === this.que()) ?? null);

  /** Las cuotas que se pueden elegir en un préstamo. */
  readonly opcionesCuotas = computed(() => {
    const max = this.dinero()?.cuotasMaximas ?? 12;
    return Array.from({ length: Math.max(0, max - 1) }, (_, i) => i + 2).map((n) => ({ value: n, label: `${n} cuotas mensuales` }));
  });

  /** La cuota de cada mes del préstamo. */
  readonly planCuotas = computed(() => {
    const m = this.monto();
    const n = this.que() === 'prestamo' ? this.cuotas() : 1;
    if (!m || m <= 0 || n <= 1) return null;
    const cuota = Math.round((m / n) * 100) / 100;
    return { n, cuota, ultima: Math.round((m - cuota * (n - 1)) * 100) / 100 };
  });

  /**
   * Lo que se puede pedir de un tipo: con las reglas de RR.HH. prendidas (ADR-074), lo suyo
   * (el préstamo puede tener el tope de la indemnización y la sanción, 2026-12-07); si no, el tope del finiquito.
   */
  limiteDe(prestamo: boolean): LimiteDinero | null {
    const d = this.dinero();
    const l = d?.limite ?? null;
    const e = d?.elegibilidad;
    if (!l || !e?.conReglas) return l;
    const t = prestamo ? e.prestamo : e.anticipo;
    return { ...l, puede: t.permitido, motivo: t.permitido ? null : (t.motivo ?? 'Por ahora no puedes pedir.'), disponible: t.maxBs };
  }

  /** El límite del tipo elegido (anticipo o préstamo). */
  readonly limiteElegido = computed(() => this.limiteDe(this.que() === 'prestamo'));

  readonly pasaElTope = computed(() => {
    const l = this.limiteElegido();
    const m = this.monto();
    return !!l && m !== null && m > l.disponible;
  });

  readonly dineroValido = computed(() => {
    const l = this.limiteElegido();
    const m = this.monto();
    return !!l?.puede && m !== null && m > 0 && m <= l.disponible && this.largoMotivo() >= 3;
  });

  /** Al registrar un permiso por otra persona, RRHH elige el tipo final (las calificaciones). */
  readonly tarjetas = computed(() => {
    const saldo = this.saldo();
    const tuyo = !this.valor().empleadoId;
    const cuanto = saldo !== null ? ` (${fmtDias(saldo)} días)` : '';
    const orden = (v: string) => (ORDEN_TIPO.indexOf(v) + 1 || 99);
    return [...this.tipos].filter((t) => CALIFICACIONES.includes(t.value)).sort((x, y) => orden(x.value) - orden(y.value)).map((t) => {
      let linea = EXPLICACION[t.value] ?? '';
      if (t.value === 'vacacion') linea = `Descuenta de ${tuyo ? 'tu' : 'su'} saldo${cuanto}`;
      if (t.value === 'a_cuenta_vacacion') {
        linea = `Se descuenta de ${tuyo ? 'tus' : 'sus'} vacaciones${cuanto}`;
      }
      const e = estiloTipo(t.value);
      return { value: t.value, label: NOMBRE_TIPO[t.value] ?? t.label, icono: e.icono, fondo: e.fondo, color: e.color, linea };
    });
  });

  readonly tipoElegido = computed(() => this.tarjetas().find((t) => t.value === this.valor().tipo) ?? null);

  /** Los días elegidos: [desde, hasta] en texto ISO. */
  readonly elegidos = computed(() => {
    const r = this.valor().rango;
    const desde = r?.[0] ? iso(r[0]) : null;
    const hasta = r?.[1] ? iso(r[1]) : desde;
    return desde && hasta ? { desde, hasta } : null;
  });

  /** Quién más del área de la persona tiene un permiso aprobado (sin contarla a ella). */
  readonly otrasAusencias = computed(() => {
    const p = this.persona();
    if (!p) return [];
    return this.ausencias()
      .map((x) => x.meta)
      .filter((o) => o.empleadoId !== p.id && (!p.area || o.area === p.area));
  });

  /** Paso 3: el mes con los días elegidos y un punto donde falta alguien del área. */
  readonly calendario = computed(() => {
    const { a, m } = this.mes();
    const sel = this.elegidos();
    const otros = this.otrasAusencias();
    const hoy = iso(new Date());
    const nl = this.noLaborables();
    const vacios = (new Date(a, m, 1).getDay() + 6) % 7;
    const ultimo = new Date(a, m + 1, 0).getDate();
    const dias: DiaCal[] = [];
    for (let d = 1; d <= ultimo; d++) {
      const f = iso(new Date(a, m, d));
      const dow = new Date(a, m, d).getDay();
      const elegido = !!sel && f >= sel.desde && f <= sel.hasta;
      dias.push({
        fecha: f,
        dia: d,
        finde: nl ? nl.has(f) : dow === 0,
        hoy: f === hoy,
        elegido,
        inicio: elegido && f === sel?.desde,
        fin: elegido && f === sel?.hasta,
        otraAusencia: otros.some((o) => f >= o.desde && f <= o.hasta),
        bloqueado: this.diaBloqueado(f),
      });
    }
    return { titulo: mesLargo(a, m), vacios: Array.from({ length: vacios }), dias };
  });

  /** Las ausencias que caen en los días elegidos, para el aviso del resumen. */
  readonly ausentesEnFechas = computed(() => {
    const sel = this.elegidos();
    if (!sel) return [];
    return this.otrasAusencias()
      .filter((o) => o.desde <= sel.hasta && o.hasta >= sel.desde)
      .map((o) => {
        const d = o.desde > sel.desde ? o.desde : sel.desde;
        const h = o.hasta < sel.hasta ? o.hasta : sel.hasta;
        return {
          id: o.permisoId,
          nombre: o.nombre,
          cuando: d === h ? `el ${diaCorto(d).toLowerCase()}` : `del ${rangoFechas(d, h)}`,
        };
      });
  });

  /** Con días en el medio, las etiquetas dicen "Desde" y "Hasta" (se elige un rango, no días sueltos). */
  readonly rangoLargo = computed(() => {
    const s = this.elegidos();
    return !!s && diasCorridos(s.desde, s.hasta, false) > 2;
  });

  /** Resumen: "Lun 6 oct", "Lun 6 y Mar 7 oct" o "6 – 18 sep 2026". */
  readonly diasTexto = computed(() => {
    const sel = this.elegidos();
    if (!sel) return null;
    if (sel.desde === sel.hasta) {
      const v = this.valor();
      const d = this.duracion();
      const texto = textoDuracion({
        medioDia: d === 'medio',
        mitad: this.diaCortoEntero() ? 'manana' : v.mitad,
        horaDesde: d === 'horas' ? v.horaDesde : null,
        horaHasta: d === 'horas' ? v.horaHasta : null,
      });
      return texto ? `${diaCorto(sel.desde)} · ${texto}` : diaCorto(sel.desde);
    }
    if (diasCorridos(sel.desde, sel.hasta, false) === 2) {
      const [a, b] = [diaCorto(sel.desde), diaCorto(sel.hasta)];
      // "Lun 6 oct" + "Mar 7 oct" -> "Lun 6 y Mar 7 oct" si es el mismo mes
      return a.slice(-3) === b.slice(-3) ? `${a.slice(0, -4)} y ${b}` : `${a} y ${b}`;
    }
    return rangoFechas(sel.desde, sel.hasta);
  });

  /**
   * Total en días hábiles (ADR-085): los que dice la API para ese rango y esa persona
   * (su horario, sin feriados); mientras llega, lunes a sábado. Un martes a martes no
   * cuenta el domingo. Medio día vale 0,5 solo si es un día (igual que el saldo).
   */
  readonly total = computed(() => {
    const sel = this.elegidos();
    if (!sel) return null;
    // Unas horas (ADR-096): las de su horario que cubren, sin el almuerzo.
    if (this.duracion() === 'horas') {
      const m = this.horas()?.minutos;
      return m ? { texto: textoHoras(m), unidad: this.altaDirecta() ? 'de su horario' : 'de tu horario' } : null;
    }
    const medio = this.duracion() === 'medio';
    const h = this.habiles();
    const n = medio ? 0.5 : h && h.desde === sel.desde && h.hasta === sel.hasta ? h.n : diasLunesASabado(sel.desde, sel.hasta);
    return { texto: fmtDias(n), unidad: n === 0.5 ? 'día (medio día)' : n === 1 ? 'día hábil' : 'días hábiles' };
  });

  readonly tipoNombre = computed(() => {
    if (this.que() === 'anticipo') return 'Anticipo';
    if (this.que() === 'prestamo') return 'Préstamo';
    if (this.que() === 'horas_extra') return 'Horas extra';
    const v = this.valor().tipo;
    if (v === 'permiso') return 'Permiso (lo califica RR.HH.)';
    return NOMBRE_TIPO[v] ?? this.tipos.find((t) => t.value === v)?.label ?? v;
  });

  readonly largoMotivo = computed(() => this.valor().motivo.trim().length);

  readonly puedeEnviar = computed(
    () => (this.esDinero() ? this.dineroValido() : this.esHorasExtra() ? this.extraValida() : this.valido() && !this.bloqueada()) && !this.enviando(),
  );
  readonly bs = bs;

  readonly diaCorto = diaCorto;
  readonly textoHoras = textoHoras;

  async ngOnInit(): Promise<void> {
    // Desde "Vacaciones" se llega con el tipo (y, para RRHH, la persona) ya elegidos.
    const qp = this.route.snapshot.queryParamMap;
    // Desde la ficha de una persona (2026-10-20) se llega con ?volver=/empleados/:id/ficha: al
    // registrar o cancelar se vuelve ahí. Solo rutas internas.
    const volver = qp.get('volver');
    if (volver && /^\/[^/]/.test(volver)) this.volver.set(volver);
    const empleadoId = Number(qp.get('empleadoId'));
    if (empleadoId && this.esGestor()) this.form.controls.empleadoId.setValue(empleadoId);
    // ?que=anticipo|prestamo|vacacion|permiso, o el ?tipo= de antes (desde Vacaciones)
    const pedido = qp.get('que') ?? (qp.get('tipo') === 'vacacion' ? 'vacacion' : qp.get('tipo') ? 'permiso' : null);
    if (pedido === 'permiso' || pedido === 'vacacion' || pedido === 'anticipo' || pedido === 'prestamo' || pedido === 'horas_extra' || pedido === 'cumpleanos') this.que.set(pedido);
    // Desde la ficha diaria se llega con el dia ya elegido (?fecha=AAAA-MM-DD).
    const fecha = qp.get('fecha');
    if (pedido === 'horas_extra' && fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      this.mesExtra.set(fecha.slice(0, 7));
      this.diaExtra.set(fecha);
    }
    this.ajustarTipo();
    this.sincronizar();

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.sincronizar());
    // Cada cambio de tipo, fechas, medio dia o persona recalcula la previa.
    this.form.valueChanges
      .pipe(debounceTime(250), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        void this.actualizarPrevia();
        void this.actualizarHabiles();
        void this.actualizarHorario();
      });

    try {
      const tareas: Promise<unknown>[] = [
        this.cargarCadena(),
        this.api
          .get<CumpleDto>('/permisos/cumpleanos')
          .then((c) => this.cumple.set(c))
          .catch(() => this.cumple.set(null)),
      ];
      if (this.esGestor()) {
        tareas.push(this.api.get<EmpleadoDto[]>('/empleados').then((e) => this.empleados.set(e)));
      }
      if (this.puedeAnticipo || this.puedePrestamo) {
        tareas.push(
          this.api
            .get<MioDinero>('/adelantos/mio')
            .then((d) => this.dinero.set(d))
            .catch(() => this.dinero.set(null)),
        );
      }
      await Promise.all(tareas);
    } finally {
      this.cargando.set(false);
    }
    // Si lo pedido por la URL no esta (otra persona, o sin permiso para anticipos), vuelve a Permiso.
    if (!this.opcionesQue().some((o) => o.value === this.que())) this.elegirQue('permiso');
    if (this.esHorasExtra()) {
      this.form.controls.rango.clearValidators();
      this.form.controls.rango.updateValueAndValidity();
      void this.cargarDiasExtra();
    }
    void this.cargarSaldo();
    void this.cargarAusencias();
    void this.cargarAnticipacion();
    void this.cargarPasados();
  }

  private async cargarPasados(): Promise<void> {
    try {
      this.pasados.set(await this.api.get('/permisos/pasados'));
    } catch {
      this.pasados.set(null);
    }
  }

  /** Un día que no se puede elegir: antes de la anticipación, antes de los días pasados permitidos, o fuera de la ventana del cumpleaños. */
  private diaBloqueado(f: string): boolean {
    const primero = this.primerDiaPasado();
    if (primero && f < primero) return true;
    if (this.bloqueaAnticipacion() && f < (this.anticipacion()?.desde ?? '')) return true;
    const c = this.cumple();
    return this.esCumple() && !!c?.desde && !!c.hasta && (f < c.desde || f > c.hasta);
  }

  /** Paso 2: que se pide. El tipo del formulario sigue a la eleccion (ADR-063). */
  elegirQue(q: Que): void {
    const motivo = this.form.controls.motivo;
    // El de cumpleaños propone su motivo; al cambiar a otra cosa, ese motivo propuesto se va.
    if (q === 'cumpleanos' && !motivo.value.trim()) motivo.setValue(MOTIVO_CUMPLE);
    else if (q !== 'cumpleanos' && motivo.value === MOTIVO_CUMPLE) motivo.setValue('');
    this.que.set(q);
    this.ajustarTipo();
    this.sinHorasEnVacacion();
    // Los dias se piden para permiso y vacacion; anticipo y prestamo van por monto; horas extra, por un dia.
    const rango = this.form.controls.rango;
    if (this.esDinero() || this.esHorasExtra()) rango.clearValidators();
    else rango.setValidators(Validators.required);
    rango.updateValueAndValidity();
    if (this.esHorasExtra() && !this.extra()) void this.cargarDiasExtra();
    // Elegidos antes del primer dia permitido, o fuera de la ventana del cumpleaños, se quitan; el de cumpleaños es de un solo día.
    const sel = this.elegidos();
    if (sel && (this.diaBloqueado(sel.desde) || this.diaBloqueado(sel.hasta) || (this.esCumple() && sel.desde !== sel.hasta))) rango.setValue(null);
  }

  /** El tipo que va a la API: 'permiso' o 'vacacion' al pedir; la calificacion al registrar por otro. */
  private ajustarTipo(): void {
    const c = this.form.controls.tipo;
    const q = this.que();
    if (q === 'vacacion') c.setValue('vacacion');
    else if (q === 'cumpleanos') c.setValue('cumpleanos');
    else if (q === 'permiso') {
      if (this.altaDirecta()) {
        if (!CALIFICACIONES.includes(c.value)) c.setValue('permiso_goce');
      } else c.setValue('permiso');
    }
  }

  /** Las vacaciones van por días completos (2026-11-18): si se elige una, vuelve a día completo. */
  private sinHorasEnVacacion(): void {
    if (this.esVacacion() && this.form.controls.duracion.value !== 'dias') this.form.controls.duracion.setValue('dias');
  }

  elegirDuracion(d: Duracion): void {
    this.form.controls.duracion.setValue(d);
  }

  elegirMitad(m: 'manana' | 'tarde'): void {
    this.form.controls.mitad.setValue(m);
  }

  elegirPista(v: string): void {
    this.pista.set(this.pista() === v ? null : v);
  }

  /** Lo mas pronto que se puede salir de vacacion (solo para uno mismo). */
  private async cargarAnticipacion(): Promise<void> {
    const empleadoId = this.form.controls.empleadoId.value;
    try {
      this.anticipacion.set(await this.api.get('/vacaciones/anticipacion', empleadoId ? { empleadoId } : undefined));
    } catch {
      this.anticipacion.set(null);
    }
  }

  private sincronizar(): void {
    this.valor.set(this.form.getRawValue());
    this.valido.set(this.form.valid);
  }

  /** Al cambiar de empleado (caso gestor), la cadena, el saldo y las ausencias cambian con el. */
  async cambiarPersona(): Promise<void> {
    // Para otra persona no hay anticipo ni préstamo, y el permiso se registra ya calificado.
    if (this.altaDirecta() && this.esDinero()) this.elegirQue('permiso');
    else this.ajustarTipo();
    await this.cargarCadena();
    void this.cargarSaldo();
    void this.cargarAusencias();
    void this.cargarAnticipacion();
  }

  async cargarCadena(): Promise<void> {
    const empleadoId = this.form.controls.empleadoId.value;
    this.cadena.set(
      await this.api.get<CadenaDto>('/permisos/cadena', empleadoId ? { empleadoId } : undefined),
    );
  }

  /** El saldo de la persona: el propio, o el de otra si RRHH la eligió (los endpoints de Vacaciones). */
  private async cargarSaldo(): Promise<void> {
    const empleadoId = this.form.controls.empleadoId.value;
    try {
      let v: VacacionesDto | null;
      if (empleadoId) {
        v = await this.api.get<VacacionesDto>(`/vacaciones/${empleadoId}`);
      } else {
        const m = await this.api.get<MisVacacionesDto>('/vacaciones/mias');
        v = m.vinculado ? m : null;
      }
      // Sin permiso para ver los dias activos (ADR-106) la tarjeta no dice cuantos hay.
      this.saldo.set((v && saldoActivo(v)?.saldo) ?? null);
    } catch {
      this.saldo.set(null);
    }
  }

  /** Los días del mes visible que no se trabajan, para pintarlos en gris (ADR-085). */
  private async cargarNoLaborables(): Promise<void> {
    const { a, m } = this.mes();
    const desde = iso(new Date(a, m, 1));
    const hasta = iso(new Date(a, m + 1, 0));
    const empleadoId = this.esGestor() ? this.form.getRawValue().empleadoId : null;
    try {
      const r = await this.api.get<{ noLaborables: string[] }>('/permisos/dias-habiles', {
        desde,
        hasta,
        ...(empleadoId ? { empleadoId } : {}),
      });
      this.noLaborables.set(new Set(r.noLaborables));
    } catch {
      this.noLaborables.set(null);
    }
  }

  /** Los días hábiles del rango elegido, para la persona elegida (ADR-085). */
  async actualizarHabiles(): Promise<void> {
    const v = this.form.getRawValue();
    const desde = v.rango?.[0];
    if (this.esDinero() || this.esHorasExtra() || !desde) {
      this.habiles.set(null);
      return;
    }
    const d = iso(desde);
    const h = iso(v.rango?.[1] ?? desde);
    try {
      const r = await this.api.get<{ diasHabiles: number }>('/permisos/dias-habiles', {
        desde: d,
        hasta: h,
        ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
      });
      this.habiles.set({ desde: d, hasta: h, n: r.diasHabiles });
    } catch {
      this.habiles.set(null);
    }
  }

  /**
   * El horario del día elegido y, con unas horas, los minutos que cubren
   * (ADR-096): solo con un día y medio día o unas horas.
   */
  async actualizarHorario(): Promise<void> {
    const v = this.form.getRawValue();
    const sel = this.elegidos();
    if (this.esDinero() || this.esHorasExtra() || !sel || sel.desde !== sel.hasta || this.duracion() === 'dias') return;
    const horas = this.duracion() === 'horas' && v.horaDesde && v.horaHasta && v.horaDesde < v.horaHasta;
    const actual = this.horarioDia();
    const desde = horas ? v.horaDesde : '';
    const hasta = horas ? v.horaHasta : '';
    // El horario es de la persona elegida: RRHH puede cambiarla.
    const empleadoId = this.esGestor() ? v.empleadoId : null;
    if (actual && actual.fecha === sel.desde && actual.desde === desde && actual.hasta === hasta && actual.empleadoId === empleadoId) return;
    try {
      const r = await this.api.get<HorarioDiaDto>('/permisos/horas', {
        fecha: sel.desde,
        ...(horas ? { desde, hasta } : {}),
        ...(empleadoId ? { empleadoId } : {}),
      });
      this.horarioDia.set({ ...r, desde, hasta, empleadoId });
    } catch {
      this.horarioDia.set(null);
    }
  }

  /** Permisos aprobados del mes visible (la capa del jefe en la agenda); un trabajador no la tiene. */
  private async cargarAusencias(): Promise<void> {
    void this.cargarNoLaborables();
    const { a, m } = this.mes();
    const desde = iso(new Date(a, m, 1));
    const hasta = iso(new Date(a, m + 1, 0));
    this.ausencias.set(
      await this.api.get<AusenciaDto[]>('/agenda/ausencias', { desde, hasta }).catch(() => []),
    );
  }

  /** Pide al backend los dias habiles, el saldo resultante y los avisos. */
  async actualizarPrevia(): Promise<void> {
    const v = this.form.getRawValue();
    const desde = v.rango?.[0];
    if (!TIPOS_VACACION.includes(v.tipo) || !desde) {
      this.previa.set(null);
      return;
    }
    const hasta = v.rango?.[1] ?? desde;
    this.calculandoPrevia.set(true);
    try {
      this.previa.set(
        await this.api.get<PreviaDto>('/vacaciones/previa', {
          tipo: v.tipo,
          desde: iso(desde),
          hasta: iso(hasta),
          medioDia: this.duracion() === 'medio' ? '1' : '0',
          ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
          ...(this.esExcepcion() ? { excepcion: '1' } : {}),
        }),
      );
    } catch {
      this.previa.set(null);
    } finally {
      this.calculandoPrevia.set(false);
    }
  }

  moverMes(delta: number): void {
    this.mes.update(({ a, m }) => mesDe(new Date(a, m + delta, 1)));
    void this.cargarAusencias();
  }

  /**
   * Elegir días: el primer toque marca el día, el segundo cierra el rango
   * (hacia adelante o hacia atrás) y un tercero empieza de nuevo. Tocar el
   * único día elegido lo quita.
   */
  elegirDia(f: string): void {
    if (this.diaBloqueado(f)) return;
    const c = this.form.controls.rango;
    const actual = c.value;
    const dia = desdeIso(f);
    // El de cumpleaños es de un solo día: cada toque elige ese día (o lo quita).
    if (this.esCumple()) {
      c.setValue(actual?.[0] && iso(actual[0]) === f && !actual[1] ? null : [dia]);
      c.markAsTouched();
      return;
    }
    if (!actual?.[0] || actual[1]) {
      c.setValue([dia]);
    } else {
      const desde = iso(actual[0]);
      if (f === desde) c.setValue(null);
      else c.setValue(f > desde ? [actual[0], dia] : [dia, actual[0]]);
    }
    c.markAsTouched();
  }

  /** Quitar "desde" deja solo el último día; quitar "hasta", solo el primero. */
  quitar(cual: 'desde' | 'hasta'): void {
    const sel = this.elegidos();
    const c = this.form.controls.rango;
    c.markAsTouched();
    if (!sel || sel.desde === sel.hasta) {
      c.setValue(null);
      return;
    }
    c.setValue([desdeIso(cual === 'desde' ? sel.hasta : sel.desde)]);
  }

  elegirTipo(valor: string): void {
    this.form.controls.tipo.setValue(valor);
    this.sinHorasEnVacacion();
  }

  nombre(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto?.trim() || u.email;
  }

  async enviar(): Promise<void> {
    if (this.esDinero()) return this.enviarDinero();
    if (this.esHorasExtra()) return this.enviarHorasExtra();
    if (this.bloqueada()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const rango = v.rango ?? [];
    const desde = rango[0];
    if (!desde) return;
    const hasta = rango[1] ?? desde;

    this.enviando.set(true);
    try {
      const creado = await this.api.post<PermisoDto>('/permisos', {
        tipo: v.tipo,
        fechaDesde: iso(desde),
        fechaHasta: iso(hasta),
        // Lo que dura (ADR-096): medio día con su mitad, o unas horas.
        medioDia: this.duracion() === 'medio',
        // En un día corto (el sábado) el medio día es el día entero: va como la mañana.
        ...(this.duracion() === 'medio' ? { mitad: this.diaCortoEntero() ? 'manana' : v.mitad } : {}),
        ...(this.duracion() === 'horas' ? { horaDesde: v.horaDesde, horaHasta: v.horaHasta } : {}),
        motivo: v.motivo.trim(),
        ...(v.tipo === 'permiso' && this.pista() ? { pista: this.pista() } : {}),
        ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
        ...(this.registro()
          ? { documento: v.documento, ...(v.documentoDetalle.trim() ? { documentoDetalle: v.documentoDetalle.trim() } : {}) }
          : {}),
        ...(this.esExcepcion() ? { excepcionAnticipacion: true } : {}),
      });
      this.toast.add({
        severity: 'success',
        summary: this.registro() ? 'Vacación registrada' : 'Solicitud enviada',
        detail: this.volver() ? 'Ya está en su kardex' : 'Puedes seguir su avance desde aquí',
      });
      const volver = this.volver();
      await (volver ? this.router.navigateByUrl(volver) : this.router.navigate(['/permisos', creado.id]));
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({
        severity: 'error',
        summary: 'No se pudo enviar',
        detail: msg ?? 'Revisa los datos e intenta de nuevo',
      });
    } finally {
      this.enviando.set(false);
    }
  }

  // ---- horas extra (ADR-070) ----

  /** Los dias del mes con horas de mas, con lo que se puede pedir de cada uno. */
  async cargarDiasExtra(): Promise<void> {
    this.cargandoExtra.set(true);
    try {
      const x = await this.api.get<{ reglas: ReglasHorasExtra; sueldo: number | null; dias: DiaHoraExtraDto[] }>('/horas-extra/dias', { mes: this.mesExtra() });
      this.extra.set(x);
      // El dia que vino de la URL, o el primero que se puede pedir.
      const elegido = x.dias.find((d) => d.fecha === this.diaExtra() && d.puedePedir) ?? x.dias.find((d) => d.puedePedir) ?? null;
      this.elegirDiaExtra(elegido);
    } catch {
      this.extra.set({ reglas: { diasMes: 30, horasDia: 8, recargoExtra: 100, recargoDescanso: 100, topeDiaHoras: 2, topeAplicaFestivos: false, minimoMin: 30, redondeoMin: 15, plazoDias: 30 , soloDespuesSalida: true, aprobacionJefe: true }, sueldo: null, dias: [] });
    } finally {
      this.cargandoExtra.set(false);
    }
  }

  moverMesExtra(delta: number): void {
    const [a, m] = this.mesExtra().split('-').map(Number) as [number, number];
    const d = new Date(a, m - 1 + delta, 1);
    this.mesExtra.set(mesIso(d));
    this.diaExtra.set(null);
    void this.cargarDiasExtra();
  }

  elegirDiaExtra(d: DiaHoraExtraDto | null): void {
    if (!d || !d.puedePedir) {
      this.diaExtra.set(null);
      this.horasExtra.set(null);
      return;
    }
    this.diaExtra.set(d.fecha);
    this.horasExtra.set(d.horasPedibles);
  }

  /** Lo que marco, redondeado al paso de las reglas, para el aviso del formulario. */
  pasoHorasExtra(): number {
    const r = this.extra()?.reglas;
    return r && r.redondeoMin > 0 ? r.redondeoMin / 60 : 1 / 60;
  }

  private async enviarHorasExtra(): Promise<void> {
    const d = this.diaExtraElegido();
    const h = this.horasExtra();
    if (!this.extraValida() || !d || h === null) {
      this.form.controls.motivo.markAsTouched();
      return;
    }
    this.enviando.set(true);
    try {
      await this.api.post<{ id: number }>('/horas-extra', {
        fecha: d.fecha,
        ...(h < d.horasPedibles ? { horas: h } : {}),
        motivo: this.form.controls.motivo.value.trim(),
      });
      this.toast.add({ severity: 'success', summary: 'Horas extra pedidas', detail: `${horasTexto(h)} del ${diaCorto(d.fecha)}: RR.HH. lo va a revisar` });
      await this.router.navigate(['/permisos']);
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo enviar', detail: msg ?? 'Revisa los datos e intenta de nuevo' });
    } finally {
      this.enviando.set(false);
    }
  }

  /** Anticipo o préstamo: POST /adelantos, como en la página de adelantos (ADR-059, ADR-062). */
  private async enviarDinero(): Promise<void> {
    if (!this.dineroValido()) {
      this.form.controls.motivo.markAsTouched();
      return;
    }
    const prestamo = this.que() === 'prestamo';
    this.enviando.set(true);
    try {
      const creado = await this.api.post<{ id: number }>('/adelantos', {
        monto: this.monto(),
        cuotas: prestamo ? this.cuotas() : 1,
        motivo: this.form.controls.motivo.value.trim(),
      });
      this.toast.add({ severity: 'success', summary: prestamo ? 'Préstamo pedido' : 'Anticipo pedido', detail: 'RR.HH. lo va a revisar' });
      await this.router.navigate(['/permisos', 'adelantos', creado.id]);
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo enviar', detail: msg ?? 'Revisa los datos e intenta de nuevo' });
    } finally {
      this.enviando.set(false);
    }
  }
}

function bs(n: number): string {
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Los minutos de un bloque ('HH:MM'); si termina antes de empezar, cruza la medianoche. */
function duracionMin(inicio: string, fin: string): number {
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const d = min(fin) - min(inicio);
  return d > 0 ? d : d + 1440;
}

/** La mitad de un bloque ('HH:MM'), como la parte el motor para el medio día de un solo bloque. */
function mitadDelBloque(inicio: string, fin: string): string {
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const a = min(inicio);
  let b = min(fin);
  if (b <= a) b += 1440;
  const m = Math.round((a + b) / 2) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function mesDe(d: Date): { a: number; m: number } {
  return { a: d.getFullYear(), m: d.getMonth() };
}

function mesIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Fecha local sin desplazar por zona horaria (el rango es de calendario). */
function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function desdeIso(f: string): Date {
  return new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
}
