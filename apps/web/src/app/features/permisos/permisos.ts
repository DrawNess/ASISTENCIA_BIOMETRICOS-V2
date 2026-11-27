import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from 'primeng/checkbox';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { AuthService } from '../../core/auth.service';
import { Calificacion, esAprobacionFinal } from './calificacion';
import { ApiService } from '../../core/api.service';
import { Avatar, fotoDe } from '../../core/avatar';
import { pasosPermiso, type Paso } from './permiso-camino';
import { PermisoHistorial } from './permiso-historial';
import { AusenciasNav } from './ausencias-nav';
import { diasDeAnticipacion, faseRrhh, type CadenaDto, type HojaFirmadaDto } from './permiso-modelo';
import {
  TIPOS_QUE_DESCUENTAN,
  diaCorto,
  diaMes,
  diasCorridos,
  duracion,
  estiloTipo,
  haceCuanto,
  pillEstado,
  rangoFechas,
  cuandoPermiso,
  duracionPermiso,
  type EstiloTipo,
  type Pill,
} from './permiso-vista';
import { conSaldo, dias, fechaCorta, saldoActivo, type MisVacacionesDto, type VacacionesDto } from '../vacaciones/vacaciones-modelo';
import {
  bs,
  estiloAdelanto,
  grupoAdelanto,
  lineaAdelanto,
  montoTexto,
  pasosAdelanto,
  pillAdelanto,
  type AdelantoDto,
} from './adelanto-vista';
import {
  ESTILO_HORA_EXTRA,
  grupoHoraExtra,
  horasTexto,
  lineaHoraExtra,
  lineaHoras,
  pasosHoraExtra,
  pillHoraExtra,
  type HoraExtraDto,
} from './hora-extra-vista';

export interface PermisoDto {
  /** Vacacion pedida con menos anticipacion que la regla, como excepcion (2026-11-18). */
  excepcionAnticipacion?: boolean;
  id: number;
  tipo: string;
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  /** Medio dia: la manana o la tarde; permiso por horas: de que hora a que hora (ADR-096). */
  mitad?: string | null;
  horaDesde?: string | null;
  horaHasta?: string | null;
  minutos?: number | null;
  /** Vacaciones: los dias habiles que descuenta (ADR-060). null en los demas tipos. */
  diasHabiles?: number | null;
  motivo: string;
  /** De que se trata, segun quien pide (ADR-063). */
  pista?: string | null;
  /** Lo que pidio la persona antes de que RRHH lo calificara. */
  tipoPedido?: string | null;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
  etapaRechazo: 'visto_bueno' | 'jefe' | 'rrhh' | null;
  rechazoMotivo: string | null;
  creado: string;
  /** Visto bueno de la sede antes del jefe (ADR-097): el cargo que lo da y en qué va. */
  vistoBuenoVia?: string | null;
  /** Por donde llega el jefe que aprueba (el cargo de arriba, o la jefatura del area). */
  aprobadorVia?: string | null;
  /** Con varios cargos aprueban los jefes de todos (ADR-131): quién ya aprobó y quién falta. */
  gruposAprobacion?: GrupoDelPermiso[];
  vistoBuenoEn?: string | null;
  vistoBueno?: 'pendiente' | 'dado' | 'negado' | null;
  aprobadoJefeEn: string | null;
  aprobadoRrhhEn: string | null;
  /** Quienes quedaron anotados para la etapa 1 al crearla (ADR-024). */
  aprobadorUsuarioIds: number[];
  empleado: { id: number; nombre: string; pin: string; sucursal: { codigo: string }; ficha?: { fotoUrl?: string | null } | null };
  solicitadoPor: { nombreCompleto: string | null; email: string };
  /** Si el area tiene jefe; si no, el camino salta esa etapa. */
  tieneJefe: boolean;
  /** RR.HH. confirmó lo que aprobó el jefe y si llegó la hoja firmada (ADR-100). */
  confirmadoEn?: string | null;
  hojaFirmada?: HojaFirmadaDto | null;
}

type Pestana = 'mios' | 'bandeja' | 'historial';

/** Una fila de "Mis solicitudes", ya resuelta para pintar: un permiso, o un anticipo o préstamo (ADR-063). */

/** Un grupo de aprobacion de un permiso (ADR-131): un jefe por cargo, y la conformidad despues (2026-11-27). */
interface GrupoDelPermiso {
  cargo: string | null;
  via: string;
  nombres: string;
  porId: number | null;
  en: string | null;
  final?: boolean;
  conformidad?: boolean;
  observacion?: string | null;
}

/** Lo que hace cada grupo: el que decide, los que dan su ok y quien da la conformidad al final. */
export function parteDelGrupo(grupos: GrupoDelPermiso[], g: GrupoDelPermiso): string {
  if (g.conformidad) return g.porId ? 'dio su conformidad' : 'da su conformidad después de los jefes';
  const jefes = grupos.filter((x) => !x.conformidad);
  const decide = g.final || jefes.length === 1;
  return g.porId ? (decide ? 'aprobó' : 'dio su ok') : decide ? 'decide' : 'coordina el reemplazo y da su ok';
}

interface Fila {
  clave: string;
  id: number;
  tipo: EstiloTipo;
  fechas: string;
  motivo: string;
  pasos: Paso[];
  linea: string;
  rechazado: boolean;
  pill: Pill;
  cancelable: boolean;
  grupo: string;
  creado: string;
  p?: PermisoDto;
  a?: AdelantoDto;
  h?: HoraExtraDto;
}

// Aprobada por el jefe ya vale (ADR-099): va con las aprobadas aunque falte el registro de RR.HH.
const GRUPOS: Array<{ titulo: string; estados: PermisoDto['estado'][] }> = [
  { titulo: 'En trámite', estados: ['solicitado'] },
  { titulo: 'Aprobadas', estados: ['aprobado_jefe', 'aprobado'] },
  { titulo: 'Rechazadas', estados: ['rechazado'] },
  { titulo: 'Canceladas', estados: ['cancelado'] },
];

function grupoPermiso(estado: PermisoDto['estado']): string {
  return GRUPOS.find((g) => g.estados.includes(estado))?.titulo ?? 'Canceladas';
}

/**
 * Permisos v2 (maqueta-permisos.html): mis solicitudes agrupadas por estado,
 * lo que me toca aprobar y el historial. Mismo flujo y misma API que antes
 * (jefe de área -> RRHH); cambia la vista. La pestaña queda en la dirección
 * (?pestana=) para volver a ella desde el detalle.
 */
@Component({
  selector: 'app-permisos',
  imports: [NgTemplateOutlet, RouterLink, FormsModule, DialogModule, ButtonModule, CheckboxModule, InputTextModule, PermisoHistorial, AusenciasNav, Calificacion, Avatar],
  templateUrl: './permisos.html',
})
export class Permisos implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);

  readonly mios = signal<PermisoDto[]>([]);
  readonly bandeja = signal<PermisoDto[]>([]);
  /** Para RR.HH.: lo que sigue en curso (visto bueno o jefe); se ve, no se resuelve (ADR-099). */
  readonly enCurso = signal<PermisoDto[]>([]);
  /** Al registrar: RR.HH. confirma que la hoja de permiso o de vacación está firmada. */
  readonly hojaFirmada = signal(false);
  /** Mis anticipos y préstamos, en la misma lista (ADR-063). */
  readonly misAdelantos = signal<AdelantoDto[]>([]);
  /** Los que RRHH tiene que aprobar (el jefe nunca los ve). */
  readonly bandejaAdelantos = signal<AdelantoDto[]>([]);
  /** Todos, para el historial de RRHH y el admin. */
  readonly todosAdelantos = signal<AdelantoDto[] | null>(null);
  /** Mis horas extra pedidas (ADR-070), en la misma lista. */
  readonly misHoras = signal<HoraExtraDto[]>([]);
  /** Las horas extra que RRHH tiene que aprobar (solo RRHH las aprueba). */
  readonly bandejaHoras = signal<HoraExtraDto[]>([]);
  /** Lo que mi gente pidió y espera mi autorización como jefe de área (2026-10-20). */
  readonly bandejaHorasJefe = signal<HoraExtraDto[]>([]);
  /** Todas, para el historial de RRHH. */
  readonly todasHoras = signal<HoraExtraDto[] | null>(null);
  readonly apruebaHoras = this.auth.tiene('permisos.gestionar');
  readonly aprobandoHora = signal<HoraExtraDto | null>(null);
  readonly horasAprobar = signal<number | null>(null);
  readonly notaAprobar = signal('');
  readonly rechazandoHora = signal<HoraExtraDto | null>(null);
  /** El detalle de una solicitud de horas extra (no tiene página propia). */
  readonly viendoHora = signal<HoraExtraDto | null>(null);
  readonly apruebaAdelantos = this.auth.tiene('adelantos.aprobar');
  readonly veAdelantos = this.auth.tiene('adelantos.ver') || this.auth.tiene('adelantos.aprobar');
  readonly conNumeros = this.auth.tiene('sueldos.ver');
  readonly aprobandoAdelanto = signal<AdelantoDto | null>(null);
  readonly rechazandoAdelanto = signal<AdelantoDto | null>(null);
  readonly cargando = signal(true);
  readonly parteDelGrupo = parteDelGrupo;
  readonly rechazando = signal<PermisoDto | null>(null);
  /** Aprobar desde la fila pide confirmación con el resumen. */
  readonly aprobando = signal<PermisoDto | null>(null);
  /** Lo que RRHH elige al aprobar un permiso (ADR-063). */
  readonly calificacion = signal<string | null>(null);
  readonly aprobandoAhora = signal(false);
  readonly motivoRechazo = signal('');
  /** Mi cadena (quién es mi jefe): para "Con Victor Manuel" y "¿Cómo funciona?". */
  readonly cadena = signal<CadenaDto | null>(null);
  readonly vacaciones = signal<VacacionesDto | null>(null);
  /** Días hábiles de mis vacaciones pendientes; null mientras no se sepa. */
  readonly enTramite = signal<number | null>(null);

  /** Jefes, RRHH y quien aprueba anticipos; tambien quien tiene un visto bueno por dar (ADR-097), sea o no jefe. */
  readonly esAprobador = computed(() => this.auth.rol() !== 'trabajador' || this.apruebaAdelantos || this.bandeja().length > 0);

  /** Las solicitudes que esperan algo de mí; lo confirmado que espera la hoja firmada va aparte (ADR-100). */
  readonly bandejaRevisar = computed(() => this.bandeja().filter((p) => faseRrhh(p) !== 'falta_hoja'));
  readonly bandejaEsperaHoja = computed(() => this.bandeja().filter((p) => faseRrhh(p) === 'falta_hoja'));

  /** Lo que me toca aprobar: permisos y, para RRHH, anticipos y préstamos. Sin lo que espera la hoja, como el contador del menú. */
  readonly porAprobar = computed(() => this.bandejaRevisar().length + this.bandejaAdelantos().length + this.bandejaHoras().length + this.bandejaHorasJefe().length);

  readonly pestana = signal<Pestana>(pestanaDe(this.ruta.snapshot.queryParamMap.get('pestana')));

  readonly dias = dias;
  readonly fechaCorta = fechaCorta;
  readonly fotoDe = fotoDe;
  readonly estiloTipo = estiloTipo;
  readonly diasDeAnticipacion = diasDeAnticipacion;

  readonly grupos = computed(() => {
    const filas = [
      ...this.mios().map((p) => this.fila(p)),
      ...this.misAdelantos().map((a) => this.filaAdelanto(a)),
      ...this.misHoras().map((h) => this.filaHoraExtra(h)),
    ].sort((x, y) => y.creado.localeCompare(x.creado));
    return GRUPOS.map((g) => ({
      titulo: g.titulo,
      filas: filas.filter((f) => f.grupo === g.titulo),
    })).filter((g) => g.filas.length > 0);
  });

  /**
   * Tus vacaciones (ADR-106), con la cuenta del ERP: el saldo en grande, Total días
   * y lo prestado, y aparte las duodécimas del año en curso, que solo van con
   * `vacaciones.saldo`. La barra es lo gozado sobre los días activos.
   */
  readonly saldo = computed(() => {
    const v = this.vacaciones();
    const a = v ? saldoActivo(v) : null;
    if (!v || !a) return null;
    const pct = (n: number) => (a.diasActivos > 0 ? Math.min(100, (100 * n) / a.diasActivos) : 0);
    return {
      ...a,
      duodecimas: conSaldo(v) ? v.resumen.proporcionalEnCurso : null,
      activacion: v.resumen.enCurso,
      pctUsados: pct(a.gozados),
      pctTramite: Math.min(100 - pct(a.gozados), pct(this.enTramite() ?? 0)),
    };
  });

  /** Sin permiso para ver su saldo: la tarjeta va con lo gozado y lo en trámite, sin el número. */
  readonly sinSaldo = computed(() => {
    const v = this.vacaciones();
    return !!v && !saldoActivo(v);
  });
  readonly gozados = computed(() => {
    const r = this.vacaciones()?.resumen;
    return r ? Math.round((r.tomados + r.tomadosPrevios) * 100) / 100 : 0;
  });

  /** Los nombres de mi jefe de área, para el paso 2 de "¿Cómo funciona?". */
  readonly misJefes = computed(() =>
    (this.cadena()?.jefes ?? []).map((j) => j.nombreCompleto?.trim() || j.email).join(' · '),
  );

  async ngOnInit(): Promise<void> {
    // La cadena va primero: "Con Victor Manuel" sale de ahí.
    await Promise.all([this.cargar(), this.cargarCadena()]);
    this.cargando.set(false);
    // Abierta directo en el historial (?pestana=historial): los anticipos tambien.
    if (this.pestana() === 'historial') void this.cargarTodosAdelantos();
    void this.cargarVacaciones();
  }

  async cargar(): Promise<void> {
    const [mios, bandeja, misAdelantos, bandejaAdelantos] = await Promise.all([
      this.api.get<PermisoDto[]>('/permisos/mios'),
      // Se pide siempre: quien coordina una sede puede tener visto buenos por dar sin ser jefe (ADR-097).
      this.api.get<PermisoDto[]>('/permisos/bandeja').catch(() => [] as PermisoDto[]),
      this.api
        .get<{ adelantos: AdelantoDto[] }>('/adelantos/mio')
        .then((m) => m.adelantos)
        .catch(() => [] as AdelantoDto[]),
      this.apruebaAdelantos
        ? this.api.get<AdelantoDto[]>('/adelantos', { estado: 'solicitado' }).catch(() => [] as AdelantoDto[])
        : Promise.resolve([] as AdelantoDto[]),
    ]);
    this.mios.set(mios);
    this.bandeja.set(bandeja);
    this.enCurso.set(
      this.auth.tiene('permisos.gestionar')
        ? await this.api.get<PermisoDto[]>('/permisos/en-curso').catch(() => [] as PermisoDto[])
        : [],
    );
    this.misAdelantos.set(misAdelantos);
    // RRHH no aprueba el suyo: no se le muestra para aprobar.
    const yo = this.auth.usuario()?.empleadoId;
    this.bandejaAdelantos.set(bandejaAdelantos.filter((a) => a.empleado.id !== yo));
    await this.cargarHoras();
    if (this.todosAdelantos() !== null) await this.cargarTodosAdelantos();
  }

  /** Mis horas extra y, para RRHH, las que esperan aprobación (ADR-070). */
  private async cargarHoras(): Promise<void> {
    const yo = this.auth.usuario()?.empleadoId;
    const [mias, bandeja, jefe] = await Promise.all([
      this.api.get<HoraExtraDto[]>('/horas-extra/mias').catch(() => [] as HoraExtraDto[]),
      this.apruebaHoras
        ? this.api.get<HoraExtraDto[]>('/horas-extra/bandeja', { estado: 'pendiente' }).catch(() => [] as HoraExtraDto[])
        : Promise.resolve([] as HoraExtraDto[]),
      this.api.get<HoraExtraDto[]>('/horas-extra/bandeja-jefe').catch(() => [] as HoraExtraDto[]),
    ]);
    this.misHoras.set(mias);
    // RRHH no se aprueba a sí mismo: lo suyo no se le muestra para aprobar. Lo que espera al jefe no se repite si soy ese jefe.
    this.bandejaHorasJefe.set(jefe);
    this.bandejaHoras.set(bandeja.filter((h) => h.empleadoId !== yo && !jefe.some((j) => j.id === h.id)));
  }

  /** El historial de anticipos, préstamos y horas extra (RRHH y el admin). */
  async cargarTodosAdelantos(): Promise<void> {
    if (this.apruebaHoras) this.todasHoras.set(await this.api.get<HoraExtraDto[]>('/horas-extra/bandeja').catch(() => []));
    if (!this.veAdelantos) return;
    this.todosAdelantos.set(await this.api.get<AdelantoDto[]>('/adelantos').catch(() => []));
  }

  private async cargarCadena(): Promise<void> {
    this.cadena.set(await this.api.get<CadenaDto>('/permisos/cadena').catch(() => null));
  }

  /** Mi saldo y lo que tengo en trámite. Sin cuenta vinculada o si falla, la tarjeta no se muestra. */
  private async cargarVacaciones(): Promise<void> {
    const v = await this.api.get<MisVacacionesDto>('/vacaciones/mias').catch(() => null);
    if (!v?.vinculado) return;
    this.vacaciones.set(v);
    await this.calcularEnTramite();
  }

  /** Días hábiles de mis solicitudes pendientes que descuentan vacación (la misma previa del formulario). */
  private async calcularEnTramite(): Promise<void> {
    const pendientes = this.mios().filter(
      (p) =>
        (p.estado === 'solicitado' || p.estado === 'aprobado_jefe') &&
        TIPOS_QUE_DESCUENTAN.includes(p.tipo),
    );
    const previas = await Promise.all(
      pendientes.map((p) =>
        this.api
          .get<{ aplica: boolean; diasHabiles?: number }>('/vacaciones/previa', {
            tipo: p.tipo,
            desde: p.fechaDesde.slice(0, 10),
            hasta: p.fechaHasta.slice(0, 10),
            medioDia: p.medioDia ? '1' : '',
          })
          .catch(() => null),
      ),
    );
    this.enTramite.set(previas.reduce((s, r) => s + (r?.aplica ? (r.diasHabiles ?? 0) : 0), 0));
  }

  elegir(p: Pestana): void {
    this.pestana.set(p);
    if (p === 'historial' && this.todosAdelantos() === null) void this.cargarTodosAdelantos();
    void this.router.navigate([], {
      relativeTo: this.ruta,
      queryParams: { pestana: p === 'mios' ? null : p },
      replaceUrl: true,
    });
  }

  ver(p: PermisoDto): void {
    void this.router.navigate(['/permisos', p.id]);
  }

  verAdelanto(a: AdelantoDto): void {
    void this.router.navigate(['/permisos', 'adelantos', a.id]);
  }

  verFila(f: Fila): void {
    if (f.p) this.ver(f.p);
    else if (f.a) this.verAdelanto(f.a);
    else if (f.h) this.viendoHora.set(f.h);
  }

  cancelarFila(f: Fila, e: Event): void {
    if (f.p) void this.cancelar(f.p, e);
    else if (f.a) void this.cancelarAdelanto(f.a, e);
    else if (f.h) void this.cancelarHora(f.h, e);
  }

  /** La misma hoja que el botón Imprimir del detalle: se abre el detalle y se imprime. */
  imprimir(p: PermisoDto, e: Event): void {
    e.stopPropagation();
    void this.router.navigate(['/permisos', p.id], { queryParams: { imprimir: 1 } });
  }

  /** "Rechazar" de la bandeja: el mismo diálogo con motivo obligatorio. */
  pedirRechazo(p: PermisoDto, e: Event): void {
    e.stopPropagation();
    this.motivoRechazo.set('');
    this.rechazando.set(p);
  }

  /** "Aprobar" de la bandeja: primero el resumen y la confirmación. */
  pedirAprobacion(p: PermisoDto, e: Event): void {
    e.stopPropagation();
    this.calificacion.set(['permiso_goce', 'permiso_sin_goce', 'licencia_medica', 'a_cuenta_vacacion', 'compensacion', 'otro'].includes(p.tipo) ? p.tipo : null);
    this.hojaFirmada.set(false);
    this.aprobando.set(p);
  }

  /** La aprobacion final de RRHH de un permiso (no una vacacion) lleva la calificacion (ADR-063). */
  /** En la bandeja, la que espera mi visto bueno (ADR-097): se da el visto bueno, no se aprueba. */
  esVistoBueno(p: PermisoDto): boolean {
    return p.estado === 'solicitado' && p.vistoBueno === 'pendiente';
  }

  /** RR.HH. confirma lo que aprobó el jefe (ADR-100): no aprueba. */
  esConfirmacion(p: PermisoDto): boolean {
    return this.auth.tiene('permisos.gestionar') && esAprobacionFinal(p) && faseRrhh(p) === 'por_confirmar';
  }

  /** El cierre de RR.HH.: registrar lo confirmado con la hoja firmada (ADR-099). */
  esRegistro(p: PermisoDto): boolean {
    return this.auth.tiene('permisos.gestionar') && esAprobacionFinal(p) && !!p.confirmadoEn;
  }

  /** Lo que dice la bandeja a la derecha: qué le toca al que mira. */
  tocaTexto(p: PermisoDto): string {
    if (this.esConfirmacion(p)) return 'Por confirmar';
    if (this.esRegistro(p)) return p.hojaFirmada ? 'Por registrar' : 'Esperando la hoja';
    return 'Te toca';
  }

  /** El botón de la bandeja y del diálogo. */
  accionTexto(p: PermisoDto): string {
    if (this.esVistoBueno(p)) return 'Dar visto bueno';
    if (this.esConfirmacion(p)) return 'Confirmar';
    if (this.esRegistro(p)) return 'Registrar';
    return 'Aprobar';
  }

  /** RR.HH. califica un permiso (no una vacación) al confirmarlo (ADR-063, ADR-100). */
  califica(p: PermisoDto): boolean {
    return this.esConfirmacion(p) && p.tipo !== 'vacacion';
  }

  /** Lo que falta para seguir: la calificacion de un permiso sin tipo, y la hoja firmada al registrar. */
  faltaCalificar(p: PermisoDto): boolean {
    return (this.califica(p) && p.tipo === 'permiso' && !this.calificacion()) || (this.esRegistro(p) && !p.hojaFirmada && !this.hojaFirmada());
  }

  /** La hoja firmada que envió el solicitante, para verla en otra pestaña. */
  urlHoja(p: PermisoDto): string {
    return `/api/v1/permisos/${p.id}/hoja-firmada`;
  }

  /** Lo que espera una solicitud en curso, para RR.HH. (no la resuelve: la registra al final). */
  esperaEnCurso(p: PermisoDto): string {
    // Corto: el cargo que lo tiene va en la segunda linea.
    return p.vistoBueno === 'pendiente' ? 'Espera el visto bueno' : 'Espera a su jefe';
  }

  async confirmarAprobacion(): Promise<void> {
    const p = this.aprobando();
    if (!p) return;
    this.aprobandoAhora.set(true);
    try {
      await this.aprobar(p);
    } finally {
      this.aprobandoAhora.set(false);
      this.aprobando.set(null);
    }
  }

  /**
   * Qué pasa después (ADR-099, ADR-100): el jefe aprueba y desde ahí vale;
   * RR.HH. confirma y el solicitante imprime la hoja, la hace firmar y la
   * envía; RR.HH. la registra y ahí termina. Sin jefe, confirmar es la aprobación.
   */
  siguientePaso(p: PermisoDto): string {
    if (this.esVistoBueno(p)) {
      return p.aprobadorUsuarioIds.length > 0
        ? 'Con tu visto bueno pasa a su jefe para que lo apruebe.'
        : 'Con tu visto bueno pasa a RR.HH., que lo confirma.';
    }
    if (this.esConfirmacion(p)) {
      const firma = 'imprime la hoja, la hace firmar y la envía desde la app';
      return p.estado === 'aprobado_jefe'
        ? `Su jefe ya la aprobó. Al confirmarla, ${p.empleado.nombre} ${firma}.`
        : `No tiene jefe que la apruebe: al confirmarla queda aprobada y vale. Después ${p.empleado.nombre} ${firma}.`;
    }
    if (!this.esRegistro(p)) return 'Queda aprobada y desde ahora vale en la asistencia. Después RR.HH. la confirma y se firma la hoja.';
    const vacacion = TIPOS_QUE_DESCUENTAN.includes(p.tipo) ? ' Se descuenta del saldo de vacaciones.' : '';
    return `Al registrarla termina el flujo: va al ERP y a la planilla.${vacacion}`;
  }

  /** Por aprobar: qué pide. */
  pedido(p: PermisoDto): string {
    // Un permiso por horas dice sus horas (ADR-096): no suma dias.
    if (p.horaDesde) return `${cuandoPermiso(p)} · ${duracionPermiso(p)}`;
    // Todas las solicitudes se cuentan en dias habiles (ADR-060, ADR-085); los corridos quedan de respaldo.
    if (p.diasHabiles !== undefined && p.diasHabiles !== null) {
      const n = p.diasHabiles;
      return `${cuandoPermiso(p)} · ${dias(n)} ${n === 0.5 ? 'día (medio día)' : n === 1 ? 'día hábil' : 'días hábiles'}`;
    }
    return `${cuandoPermiso(p)} · ${duracion(diasCorridos(p.fechaDesde, p.fechaHasta, p.medioDia))}`;
  }

  /** Por aprobar: desde cuándo espera en la etapa actual. */
  esperando(p: PermisoDto): string {
    if (p.estado !== 'aprobado_jefe') return haceCuanto(p.vistoBuenoEn ?? p.creado);
    return haceCuanto(p.hojaFirmada?.subido ?? p.confirmadoEn ?? p.aprobadoJefeEn ?? p.creado);
  }

  /** Por aprobar: qué pasó último. */
  ultimoPaso(p: PermisoDto): string {
    if (p.estado === 'aprobado_jefe') return p.hojaFirmada ? 'Hoja firmada enviada' : p.confirmadoEn ? 'Confirmada' : 'Aprobada por el jefe';
    return p.vistoBueno === 'dado' ? 'Visto bueno dado' : 'Enviada';
  }

  private fila(p: PermisoDto): Fila {
    return {
      clave: `p${p.id}`,
      id: p.id,
      p,
      tipo: estiloTipo(p.tipo),
      fechas: this.pedido(p),
      motivo: p.motivo,
      pasos: pasosDeFila(pasosPermiso(p.estado, p.etapaRechazo, p.tieneJefe, p.vistoBueno ?? null, !!p.confirmadoEn, !!p.hojaFirmada)),
      linea: this.linea(p),
      rechazado: p.estado === 'rechazado',
      pill: pillEstado(p.estado, p.tieneJefe, false, p.vistoBueno ?? null, faseRrhh(p), true),
      cancelable: p.estado === 'solicitado' || p.estado === 'aprobado_jefe',
      grupo: grupoPermiso(p.estado),
      creado: p.creado,
    };
  }

  private filaAdelanto(a: AdelantoDto): Fila {
    return {
      clave: `a${a.id}`,
      id: a.id,
      a,
      tipo: estiloAdelanto(a),
      fechas: montoTexto(a),
      motivo: a.motivo,
      pasos: pasosAdelanto(a.estado, a.erp?.contabilidad),
      linea: lineaAdelanto(a),
      rechazado: a.estado === 'rechazado',
      pill: pillAdelanto(a.estado, false, a.erp?.contabilidad, a.carta === null),
      cancelable: a.estado === 'solicitado',
      grupo: grupoAdelanto(a.estado),
      creado: a.creado,
    };
  }

  private filaHoraExtra(h: HoraExtraDto): Fila {
    return {
      clave: `h${h.id}`,
      id: h.id,
      h,
      tipo: ESTILO_HORA_EXTRA,
      fechas: lineaHoras(h),
      motivo: h.motivo,
      pasos: pasosHoraExtra(h.estado),
      linea: lineaHoraExtra(h),
      rechazado: h.estado === 'rechazada',
      pill: pillHoraExtra(h.estado),
      cancelable: h.estado === 'solicitada',
      grupo: grupoHoraExtra(h.estado),
      creado: h.creado,
    };
  }

  readonly estiloAdelanto = estiloAdelanto;
  readonly haceCuanto = haceCuanto;
  readonly diaMes = diaMes;
  readonly estiloHoraExtra = ESTILO_HORA_EXTRA;
  readonly horasTexto = horasTexto;
  readonly diaCorto = diaCorto;
  readonly lineaHoras = lineaHoras;
  readonly pillHoraExtra = pillHoraExtra;

  cerrarRechazo(): void {
    this.rechazando.set(null);
    this.rechazandoAdelanto.set(null);
    this.rechazandoHora.set(null);
  }

  // ---- horas extra: RRHH aprueba (puede bajar las horas, con nota) o rechaza (ADR-070) ----

  pedirAprobacionHora(h: HoraExtraDto, e: Event): void {
    e.stopPropagation();
    this.horasAprobar.set(h.horasPedidas);
    this.notaAprobar.set('');
    this.aprobandoHora.set(h);
  }

  pedirRechazoHora(h: HoraExtraDto, e: Event): void {
    e.stopPropagation();
    this.motivoRechazo.set('');
    this.rechazandoHora.set(h);
  }

  /** El jefe de área autoriza: pasa a RR.HH. tal como se pidió (2026-10-20). */
  async autorizarHora(h: HoraExtraDto, e?: Event): Promise<void> {
    e?.stopPropagation();
    try {
      await this.api.post(`/horas-extra/${h.id}/aprobar-jefe`, {});
      this.toast.add({ severity: 'success', summary: 'Horas extra autorizadas', detail: `${h.empleado.nombre} · ${horasTexto(h.horasPedidas)} · ahora las aprueba RR.HH.` });
      this.viendoHora.set(null);
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'No se pudo autorizar', detail: mensajeDe(err) });
    }
  }

  /** Aprobar con menos horas que las pedidas exige una nota. */
  readonly faltaNotaHora = computed(() => {
    const h = this.aprobandoHora();
    const n = this.horasAprobar();
    return !!h && n !== null && n < h.horasPedidas && this.notaAprobar().trim().length < 3;
  });

  async confirmarAprobacionHora(): Promise<void> {
    const h = this.aprobandoHora();
    const horas = this.horasAprobar();
    if (!h || horas === null || horas <= 0 || this.faltaNotaHora()) return;
    this.aprobandoAhora.set(true);
    try {
      await this.api.post(`/horas-extra/${h.id}/aprobar`, {
        ...(horas < h.horasPedidas ? { horas } : {}),
        ...(this.notaAprobar().trim() ? { nota: this.notaAprobar().trim() } : {}),
      });
      this.toast.add({ severity: 'success', summary: 'Horas extra aprobadas', detail: `${h.empleado.nombre} · ${horasTexto(horas)}` });
      this.aprobandoHora.set(null);
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'No se pudo aprobar', detail: mensajeDe(err) });
    } finally {
      this.aprobandoAhora.set(false);
    }
  }

  async cancelarHora(h: HoraExtraDto, e?: Event): Promise<void> {
    e?.stopPropagation();
    try {
      await this.api.post(`/horas-extra/${h.id}/cancelar`, {});
      this.toast.add({ severity: 'success', summary: 'Cancelado' });
      this.viendoHora.set(null);
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(err) });
    }
  }
  readonly montoTexto = montoTexto;
  readonly pillAdelanto = pillAdelanto;
  readonly bs = bs;

  // ---- anticipos y préstamos: RRHH aprueba o rechaza (ADR-059, ADR-063) ----

  pedirAprobacionAdelanto(a: AdelantoDto, e: Event): void {
    e.stopPropagation();
    this.aprobandoAdelanto.set(a);
  }

  pedirRechazoAdelanto(a: AdelantoDto, e: Event): void {
    e.stopPropagation();
    this.motivoRechazo.set('');
    this.rechazandoAdelanto.set(a);
  }

  async confirmarAprobacionAdelanto(): Promise<void> {
    const a = this.aprobandoAdelanto();
    if (!a) return;
    this.aprobandoAhora.set(true);
    try {
      await this.api.post(`/adelantos/${a.id}/aprobar`, {});
      this.toast.add({ severity: 'success', summary: a.cuotas > 1 ? 'Préstamo aprobado' : 'Anticipo aprobado', detail: a.empleado.nombre });
      this.aprobandoAdelanto.set(null);
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'No se pudo aprobar', detail: mensajeDe(err) });
    } finally {
      this.aprobandoAhora.set(false);
    }
  }

  async cancelarAdelanto(a: AdelantoDto, e?: Event): Promise<void> {
    e?.stopPropagation();
    try {
      await this.api.post(`/adelantos/${a.id}/cancelar`, {});
      this.toast.add({ severity: 'success', summary: 'Cancelado' });
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(err) });
    }
  }

  /** "Con Victor Manuel hace 2 días", "Con RR.HH. hace 3 h", "Aprobado el 26 sep"… */
  private linea(p: PermisoDto): string {
    switch (p.estado) {
      case 'solicitado': {
        if (p.vistoBueno === 'pendiente') {
          return `Esperando el visto bueno${p.vistoBuenoVia ? ` (${p.vistoBuenoVia})` : ''} ${haceCuanto(p.creado)}`;
        }
        if (!p.tieneJefe) return `Con RR.HH. ${haceCuanto(p.vistoBuenoEn ?? p.creado)}`;
        const jefes = (this.cadena()?.jefes ?? [])
          .filter((j) => j.id !== undefined && p.aprobadorUsuarioIds.includes(j.id))
          .map((j) => j.nombreCompleto?.trim() || j.email);
        return `Con ${jefes.length ? jefes.join(' / ') : 'tu jefe de área'} ${haceCuanto(p.vistoBuenoEn ?? p.creado)}`;
      }
      case 'aprobado_jefe': {
        // RR.HH. confirma, se firma la hoja y RR.HH. la registra (ADR-100).
        const fase = faseRrhh(p);
        if (fase === 'falta_hoja') return 'Confirmado · imprime la hoja, hazla firmar y envíala';
        if (fase === 'por_registrar') return `Hoja firmada enviada · falta que RR.HH. la registre (${haceCuanto(p.hojaFirmada!.subido)})`;
        return `Aprobado · falta que RR.HH. lo confirme (${haceCuanto(p.aprobadoJefeEn ?? p.creado)})`;
      }
      case 'aprobado':
        return p.aprobadoRrhhEn ? `Registrado el ${diaMes(p.aprobadoRrhhEn)}` : 'Registrado';
      case 'rechazado':
        return `${p.etapaRechazo === 'visto_bueno' ? `Sin visto bueno${p.vistoBuenoVia ? ` (${p.vistoBuenoVia})` : ''}` : `Rechazado por ${p.etapaRechazo === 'jefe' ? 'tu jefe' : 'RR.HH.'}`}${p.rechazoMotivo ? `: “${p.rechazoMotivo}”` : ''}`;
      default:
        return 'Solicitud cancelada';
    }
  }

  /** La observacion que acompaña el ok de cada jefe, por permiso (ADR-131, fase 4). */
  readonly observacionOk = signal<Record<number, string>>({});
  ponerObservacion(id: number, texto: string): void {
    this.observacionOk.update((o) => ({ ...o, [id]: texto }));
  }

  async aprobar(p: PermisoDto, e?: Event): Promise<void> {
    e?.stopPropagation();
    const c = this.califica(p) ? this.calificacion() : null;
    try {
      if (this.esVistoBueno(p)) {
        await this.api.post(`/permisos/${p.id}/visto-bueno`, {});
        this.toast.add({ severity: 'success', summary: 'Visto bueno dado', detail: p.empleado.nombre });
        await this.cargar();
        return;
      }
      if (this.esConfirmacion(p)) {
        await this.api.post(`/permisos/${p.id}/confirmar`, c ? { calificacion: c } : {});
        this.toast.add({ severity: 'success', summary: 'Confirmado', detail: `${p.empleado.nombre} recibe el aviso para firmar la hoja` });
      } else if (this.esRegistro(p)) {
        await this.api.post(`/permisos/${p.id}/registrar`, { hojaFirmada: this.hojaFirmada() });
        this.toast.add({ severity: 'success', summary: 'Registrado', detail: p.empleado.nombre });
      } else {
        const observacion = this.observacionOk()[p.id]?.trim();
        await this.api.post(`/permisos/${p.id}/aprobar`, observacion ? { observacion } : {});
        this.toast.add({ severity: 'success', summary: (p.gruposAprobacion?.length ?? 0) > 1 ? 'Tu ok quedó anotado' : 'Aprobado', detail: p.empleado.nombre });
      }
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(err) });
    }
  }

  async rechazar(): Promise<void> {
    const p = this.rechazando();
    const a = this.rechazandoAdelanto();
    const h = this.rechazandoHora();
    if ((!p && !a && !h) || this.motivoRechazo().trim().length < 3) return;
    try {
      if (h) await this.api.post(`/horas-extra/${h.id}/${h.puede.rechazarJefe && !h.puede.rechazar ? 'rechazar-jefe' : 'rechazar'}`, { motivo: this.motivoRechazo().trim() });
      else if (a) await this.api.post(`/adelantos/${a.id}/rechazar`, { motivo: this.motivoRechazo().trim() });
      else await this.api.post(`/permisos/${p!.id}/rechazar`, { motivo: this.motivoRechazo().trim() });
      this.rechazando.set(null);
      this.rechazandoAdelanto.set(null);
      this.rechazandoHora.set(null);
      this.motivoRechazo.set('');
      this.toast.add({ severity: 'success', summary: 'Rechazado' });
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(err) });
    }
  }

  async cancelar(p: PermisoDto, e?: Event): Promise<void> {
    e?.stopPropagation();
    try {
      await this.api.post(`/permisos/${p.id}/cancelar`, {});
      this.toast.add({ severity: 'success', summary: 'Cancelado' });
      await this.cargar();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(err) });
    }
  }
}

/**
 * En la fila no caben seis pasos con nombre (ADR-100): "Enviado" siempre está
 * hecho y la fecha de la fila ya lo dice, así que con seis sale. La página del
 * permiso los muestra todos.
 */
function pasosDeFila(pasos: Paso[]): Paso[] {
  return pasos.length > 5 ? pasos.slice(1) : pasos;
}

function pestanaDe(v: string | null): Pestana {
  return v === 'bandeja' || v === 'historial' ? v : 'mios';
}

function mensajeDe(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
