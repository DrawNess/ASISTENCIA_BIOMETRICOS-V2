/** Tipos y etiquetas del modulo de vacaciones (ADR-022). */

export type AlertaVacacion =
  | 'sin_fecha_ingreso'
  | 'acumulacion'
  | 'saldo_negativo'
  | 'primer_anio'
  | 'fraccionamiento'
  | 'medias_jornadas';

export interface GestionDto {
  numero: number;
  desde: string;
  hasta: string;
  /** El ultimo dia de la gestion (el anterior al aniversario). */
  ultimoDia: string;
  antiguedad: number;
  ganados: number;
  cerrada: boolean;
  tomados: number;
  periodos: number;
  diasMediaJornada: number;
  ajustes: number;
  usados: number;
  quedan: number;
}

export interface ResumenVacacionesDto {
  fechaIngreso: string | null;
  antiguedad: { anios: number; meses: number } | null;
  gestiones: GestionDto[];
  enCurso: GestionDto | null;
  ganados: number;
  tomados: number;
  ajustes: number;
  tomadosPrevios: number;
  ajustesAFavor: number;
  inicial: { ganados: number; usados: number; quedan: number } | null;
  /** Prestados o anticipo: lo tomado por encima de lo activo; se descuenta al activarse la gestion siguiente. */
  adelanto: number;
  /** Dias activos menos gozados: Total dias menos Prestados, negativo si tiene dias prestados. */
  saldo: number;
  /** Total dias (ADR-106, como el ERP): lo que le queda de los dias activos, sin duodecimas. */
  totalDias: number;
  gestionesSinTomar: number;
  /** Las duodecimas de la gestion en curso: no estan activas hasta cumplirla. */
  proporcionalEnCurso: number;
  /** El saldo con las duodecimas: solo en el kardex y el acta, con su desglose (ADR-106). */
  saldoConDuodecimas: number;
  alertas: AlertaVacacion[];
}

/** Una fila del kardex gestion por gestion, como el papel de RRHH (ADR-060). */
export interface FilaLibroDto {
  numero: number;
  desde: string;
  hasta: string;
  antiguedad: number;
  enCurso: boolean;
  generados: number;
  saldoAnterior: number;
  ajustes: number;
  totalDisponible: number;
  gozados: number;
  saldo: number;
}

export interface ConfigVacacionesDto {
  diasHabiles: 'horario' | 'lunes_viernes';
  permitirAdelanto: boolean;
  alertaGestiones: number;
  cruceAlCumplir: boolean;
  /** Dias habiles de anticipacion para pedir vacaciones (ADR-063). */
  diasAnticipacion: number;
  /** Dias de calendario (una semana = 7) o habiles (2026-11-18). */
  anticipacionCorridos?: boolean;
}

export interface ConsumoDto {
  id: number;
  tipo: 'vacacion' | 'a_cuenta_vacacion';
  desde: string;
  hasta: string;
  medioDia: boolean;
  motivo: string;
  aprobadoEn: string | null;
  aprobadoPor: string | null;
  diasHabiles: number;
  dias: number;
  /** Numero de la gestion (fila del kardex) en la que se tomo. */
  gestion: number | null;
  reincorporacion: string | null;
  documento: string;
  documentoDetalle: string | null;
  /** El motivo de la vacacion colectiva que lo creo. */
  colectiva: string | null;
}

/** `canje_descuento` (ADR-112): días cambiados por descuentos en un acuerdo del ERP; los trae la app. */
export type TipoAjuste = 'tomada_previa' | 'saldo_inicial' | 'correccion' | 'compensacion' | 'canje_descuento';

export interface AjusteDto {
  id: number;
  gestion: number | null;
  /** La fila del kardex donde cae (sin gestion: la primera). */
  gestionLibro: number | null;
  dias: number;
  tipo: TipoAjuste;
  motivo: string;
  documento: string | null;
  creado: string;
  /** null: lo puso la app (un canje del ERP). */
  por: { nombreCompleto: string | null; email: string } | null;
}

export interface DetalleVacacionDto {
  empleado: {
    id: number;
    pin: string;
    nombre: string;
    sucursal: { codigo: string; nombre: string };
    area: { nombre: string; color: string | null } | null;
    fotoUrl: string | null;
    cargo: string | null;
  };
  config: ConfigVacacionesDto;
  resumen: ResumenVacacionesDto;
  libro: { filas: FilaLibroDto[]; corte: string; saldo: number };
  consumos: ConsumoDto[];
  ajustes: AjusteDto[];
}

/** Lo propio sin `vacaciones.saldo` (ADR-076): las vacaciones gozadas, sin ningun numero del saldo ni el libro. */
export interface VacacionesSinSaldoDto {
  saldoVisible: false;
  empleado: DetalleVacacionDto['empleado'];
  config: ConfigVacacionesDto;
  resumen: Pick<ResumenVacacionesDto, 'fechaIngreso' | 'antiguedad' | 'tomados' | 'tomadosPrevios'> &
    // Con `vacaciones.activos` (ADR-106): Total dias, lo prestado, el saldo y cuanto se activa al cumplir la gestion.
    Partial<Pick<ResumenVacacionesDto, 'totalDias' | 'adelanto' | 'saldo'>> & {
      gestiones: Pick<GestionDto, 'numero' | 'desde' | 'hasta' | 'ultimoDia'>[];
      enCurso: (Pick<GestionDto, 'numero' | 'desde' | 'hasta' | 'ultimoDia'> & Partial<Pick<GestionDto, 'ganados'>>) | null;
    };
  consumos: ConsumoDto[];
  ajustes: AjusteDto[];
}

/** El detalle de una persona: completo (RR.HH., o uno mismo con `vacaciones.saldo`) o sin el saldo. */
export type VacacionesDto = (DetalleVacacionDto & { saldoVisible?: true }) | VacacionesSinSaldoDto;

/** `GET /vacaciones/mias`. Sin `vacaciones.ver` (ADR-110): `{ vinculado: false, visible: false }`. */
export type MisVacacionesDto = { vinculado: false; visible?: false } | ({ vinculado: true } & VacacionesDto);

/** Si el detalle trae el saldo (y con el, el libro gestion por gestion). */
export function conSaldo(d: VacacionesDto): d is DetalleVacacionDto & { saldoVisible?: true } {
  return d.saldoVisible !== false;
}

/** La cuenta de vacaciones sin las duodecimas (ADR-106), con los nombres del ERP. */
export interface CuentaVacaciones {
  /** Dias activos: lo ganado en las gestiones cumplidas, con los ajustes a favor. */
  diasActivos: number;
  gozados: number;
  /** Total dias: lo que queda de los dias activos, nunca negativo. */
  totalDias: number;
  /** Prestados o anticipo: lo gozado de mas; se descuenta al activarse la siguiente gestion. */
  prestados: number;
  /** Total dias menos Prestados: negativo si tiene dias prestados. */
  saldo: number;
}

/**
 * La cuenta de una persona (ADR-106), o null si no puede verla. Las duodecimas
 * no entran: no estan activas. Es la cuenta del ERP: con 30 dias activos y 32
 * gozados, Total dias 0, Prestados 2 y Saldo -2.
 */
export function saldoActivo(d: VacacionesDto): CuentaVacaciones | null {
  const r = d.resumen;
  if (r.totalDias === undefined || r.saldo === undefined) return null;
  const gozados = Math.round((r.tomados + r.tomadosPrevios) * 100) / 100;
  return {
    diasActivos: Math.round((r.saldo + gozados) * 100) / 100,
    gozados,
    totalDias: r.totalDias,
    prestados: r.adelanto ?? 0,
    saldo: r.saldo,
  };
}

export interface FilaTableroDto {
  empleadoId: number;
  pin: string;
  nombre: string;
  sucursal: string;
  area: string | null;
  areaColor: string | null;
  fotoUrl: string | null;
  cargo: string | null;
  fechaIngreso: string | null;
  antiguedad: { anios: number; meses: number } | null;
  ganados: number;
  tomados: number;
  ajustes: number;
  tomadosPrevios: number;
  ajustesAFavor: number;
  saldo: number;
  totalDias: number;
  adelanto: number;
  proporcionalEnCurso: number;
  saldoConDuodecimas: number;
  gestionesSinTomar: number;
  proximaGestion: { numero: number; cierra: string; dias: number } | null;
  deVacacionHoy: boolean;
  alertas: AlertaVacacion[];
}

export interface TableroDto {
  hoy: string;
  totales: {
    personas: number;
    diasPendientes: number;
    conAcumulacion: number;
    deVacacionHoy: number;
    sinFechaIngreso: number;
  };
  filas: FilaTableroDto[];
}

export interface PreviaDto {
  aplica: boolean;
  diasHabiles?: number;
  solapamientos?: string[];
  dias?: number;
  saldoActual?: number;
  saldoDespues?: number;
  periodo?: number;
  diasMediaJornadaDespues?: number;
  bloqueos?: string[];
  avisos?: string[];
}

export interface FilaImportadaDto {
  fila: number;
  id: string;
  sucursal: string;
  nombre: string;
  empleadoId: number | null;
  cambios: Record<string, { antes: unknown; despues: unknown }>;
  error: string | null;
}

export interface ImportacionDto {
  aplicado: boolean;
  resumen: {
    total: number;
    conCambios: number;
    sinCambios: number;
    noEncontrados: number;
    conError: number;
  };
  filas: FilaImportadaDto[];
}

/** Los que RR.HH. carga a mano (el canje lo trae el ERP). */
export const TIPO_AJUSTE: { value: Exclude<TipoAjuste, 'canje_descuento'>; label: string; resta: boolean }[] = [
  { value: 'tomada_previa', label: 'Días gozados sin fecha (crónica laboral u otro registro)', resta: true },
  { value: 'saldo_inicial', label: 'Saldo a favor con el que arranca', resta: false },
  { value: 'correccion', label: 'Corrección a favor (suma días)', resta: false },
  { value: 'compensacion', label: 'Días pagados al retiro', resta: true },
];

/** El documento que autorizo una vacacion (ADR-060). La colectiva la pone su comunicado. */
export type DocumentoVacacion = 'formulario' | 'colectiva' | 'cronica' | 'otro';
export const DOCUMENTOS: { value: DocumentoVacacion; label: string }[] = [
  { value: 'formulario', label: 'Formulario de solicitud de vacaciones' },
  { value: 'cronica', label: 'Crónica laboral' },
  { value: 'colectiva', label: 'Comunicado de vacaciones colectivas' },
  { value: 'otro', label: 'Otro documento' },
];

/** Una fila del detalle del kardex: una vacacion con fechas o unos dias registrados sin fecha. */
export interface FilaKardex {
  clave: string;
  gestion: FilaLibroDto | null;
  desde: string | null;
  hasta: string | null;
  reincorporacion: string | null;
  medioDia: boolean;
  /** Con signo: negativo resta (gozados), positivo suma. */
  dias: number;
  documento: string;
  detalle: string | null;
  permisoId: number | null;
  ajuste: AjusteDto | null;
}

/** El detalle del kardex en orden: por gestion y, dentro de ella, por fecha (lo sin fecha primero). */
export function filasKardex(d: Pick<VacacionesDto, 'consumos' | 'ajustes'> & { libro?: DetalleVacacionDto['libro'] }): FilaKardex[] {
  // Sin el libro (quien no ve su saldo, ADR-076) las filas quedan sin gestion.
  const fila = (n: number | null) => d.libro?.filas.find((f) => f.numero === n) ?? null;
  const lista: FilaKardex[] = [
    ...d.consumos.map((c) => ({
      clave: `p${c.id}`,
      gestion: fila(c.gestion),
      desde: c.desde,
      hasta: c.hasta,
      reincorporacion: c.reincorporacion,
      medioDia: c.medioDia,
      dias: -c.dias,
      documento: c.documento,
      detalle: c.colectiva ? `${c.colectiva}${c.documentoDetalle ? ` · ${c.documentoDetalle}` : ''}` : c.documentoDetalle,
      permisoId: c.id,
      ajuste: null,
    })),
    ...d.ajustes.map((a) => ({
      clave: `a${a.id}`,
      gestion: fila(a.gestionLibro),
      desde: null,
      hasta: null,
      reincorporacion: null,
      medioDia: false,
      dias: a.dias,
      documento: a.documento ?? TIPO_AJUSTE_LABEL[a.tipo],
      detalle: a.motivo,
      permisoId: null,
      ajuste: a,
    })),
  ];
  return lista.sort(
    (x, y) => (x.gestion?.numero ?? 0) - (y.gestion?.numero ?? 0) || (x.desde ?? '').localeCompare(y.desde ?? ''),
  );
}

export const TIPO_AJUSTE_LABEL: Record<TipoAjuste, string> = {
  ...(Object.fromEntries(TIPO_AJUSTE.map((t) => [t.value, t.label])) as Record<Exclude<TipoAjuste, 'canje_descuento'>, string>),
  canje_descuento: 'Canje por descuentos (acuerdo del ERP)',
};

export const CAMPO_IMPORTADO: Record<string, string> = {
  ci: 'CI',
  cargo: 'Cargo',
  fechaIngreso: 'Fecha de ingreso',
};

/** Texto corto de una alerta para la tabla y el detalle. */
export function textoAlerta(a: AlertaVacacion, fila?: { gestionesSinTomar: number }): string {
  switch (a) {
    case 'sin_fecha_ingreso':
      return 'Falta fecha de ingreso';
    case 'acumulacion':
      return `${fila?.gestionesSinTomar ?? 2} gestiones sin tomar`;
    case 'saldo_negativo':
      return 'Adelanto (saldo negativo)';
    case 'primer_anio':
      return 'Primer año en curso';
    case 'fraccionamiento':
      return 'Más de 3 períodos en la gestión';
    case 'medias_jornadas':
      return 'Tope de medias jornadas superado';
  }
}

export function severidadAlerta(a: AlertaVacacion): 'danger' | 'warn' | 'secondary' {
  if (a === 'acumulacion' || a === 'saldo_negativo') return 'danger';
  if (a === 'primer_anio') return 'secondary';
  return 'warn';
}

/** "4 anios 6 m" / "8 meses" */
export function textoAntiguedad(a: { anios: number; meses: number } | null): string {
  if (!a) return '—';
  if (a.anios === 0) return `${a.meses} ${a.meses === 1 ? 'mes' : 'meses'}`;
  return `${a.anios} ${a.anios === 1 ? 'año' : 'años'}${a.meses ? ` ${a.meses} m` : ''}`;
}

/** 12 -> "12", 12.5 -> "12,5", 18.63 -> "18,63" */
export function dias(n: number): string {
  return n.toLocaleString('es-BO', { maximumFractionDigits: 2 });
}

/** "1 año", "3 años" */
export function anios(n: number): string {
  return `${n} ${n === 1 ? 'año' : 'años'}`;
}

/** "2026-03-15" -> "15/03/2026" sin pasar por Date (evita el corrimiento de zona). */
export function fechaCorta(iso: string | null | undefined, conAnio = true): string {
  if (!iso) return '—';
  const d = iso.slice(8, 10);
  const m = iso.slice(5, 7);
  return conAnio ? `${d}/${m}/${iso.slice(0, 4)}` : `${d}/${m}`;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-03-15" -> "mar 2026" */
export function mesAnio(iso: string): string {
  return `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

export function iniciales(nombre: string): string {
  const partes = nombre.split(/[\s.]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
}
