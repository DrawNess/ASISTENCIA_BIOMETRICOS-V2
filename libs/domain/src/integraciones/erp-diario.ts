/**
 * El control diario al ERP (contrato E8, ADR-107): el dia de cada trabajador
 * tal como lo calculo la app, con todas sus marcas. El ERP solo lo guarda y lo
 * muestra (RRHH → Asistencia → Control diario); la Attendance de la fase 3,
 * los descuentos y la planilla no cambian. El contrato esta en el repo del
 * ERP: docs/ASISTENCIA_DIARIA.md.
 */
import { tipoLicenciaErp } from './erp-permisos';

export type RolMarcaErp =
  'check_in' | 'lunch_out' | 'lunch_in' | 'check_out' | 'leave_out' | 'leave_in';

/** El momento del ERP para cada evento del motor. */
const ROL_ERP: Record<string, RolMarcaErp> = {
  entrada_jornada: 'check_in',
  salida_descanso: 'lunch_out',
  entrada_descanso: 'lunch_in',
  salida_jornada: 'check_out',
  salida_permiso: 'leave_out',
  entrada_permiso: 'leave_in',
};

/** Donde dice el ERP que marco alguien desde el celular: no es una sucursal. */
export const SITIO_CELULAR = 'Fuera de la oficina';

/** Una marca del dia con lo que la app sabe de ella. */
export interface MarcaDelDia {
  /** 'HH:MM:SS', hora local. */
  hora: string;
  /** La sucursal del equipo; SITIO_CELULAR para el celular; null en una manual. */
  sitio: string | null;
  /** El alias del equipo, o el celular. */
  equipo: string | null;
  origen: 'biometrico' | 'manual' | 'api' | 'movil';
  /** Motivo y quien la cargo, en una marca manual. */
  motivo: string | null;
  creadoPor: string | null;
  /** El respaldo de una marca del celular (ADR-066). */
  movil: {
    estado: 'por_revisar' | 'aceptada' | 'rechazada';
    latitud: number;
    longitud: number;
    precisionM: number;
    /** Las alertas ya en palabras ("Ubicación simulada"). */
    alertas: string[];
    comentario: string | null;
    revisadoPor: string | null;
    /** 'YYYY-MM-DD HH:MM:SS', hora local. */
    revisadoEn: string | null;
    motivoRechazo: string | null;
  } | null;
}

/** Lo que el control diario usa del dia que calculo el motor para una ficha. */
export interface DiaCalculadoDiario {
  fecha: string;
  turnoNombre: string | null;
  laborable: boolean;
  feriadoNombre: string | null;
  /** Permiso de dia entero. */
  permiso: boolean;
  /** El tipo del permiso del dia, entero o parcial. */
  permisoTipo: string | null;
  permisoParcial: { desde: string; hasta: string; mitad: 'manana' | 'tarde' | null } | null;
  asignaciones: Array<{ rol: string; esperado: string; marca: string | null }>;
  huerfanas: string[];
  retrasoMin: number;
  saleTempranoMin: number;
  saleTempranoAlmuerzoMin: number;
  regresoTardeAlmuerzoMin: number;
  horasTrabajadas: number;
  horasEsperadas: number;
  horasFaltantes: number;
  extrasHoras: number;
  revisar: boolean;
  /** Las marcas que uso el motor (asignadas y sueltas) y las rechazadas del celular, con sus datos. */
  marcas: MarcaDelDia[];
}

export interface MarcaDiarioErp {
  time: string;
  role: RolMarcaErp | null;
  expected: string | null;
  site: string | null;
  device: string | null;
  source: MarcaDelDia['origen'];
  /** Huella, cara o tarjeta: la app solo guarda el codigo del equipo, asi que va null. */
  verify: string | null;
  reason: string | null;
  created_by: string | null;
  mobile_state: 'por_revisar' | 'aceptada' | 'rechazada' | null;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  alerts: string[];
  comment: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  reject_reason: string | null;
}

export interface DiaDiarioErp {
  employee: string;
  attendance_date: string;
  working_day: boolean;
  holiday: string | null;
  compensation: boolean;
  leave_type: string | null;
  partial_leave: string | null;
  shift_name: string | null;
  schedule_text: string | null;
  marked_at: string | null;
  check_in: string | null;
  lunch_out: string | null;
  lunch_in: string | null;
  check_out: string | null;
  other_marks: string[];
  marks: MarcaDiarioErp[];
  late_minutes: number;
  early_minutes: number;
  lunch_early_minutes: number;
  lunch_late_minutes: number;
  worked_hours: number;
  expected_hours: number;
  missing_hours: number;
  overtime_hours: number;
  review: boolean;
}

/** El contrato acepta hasta 50 marcas por dia. */
const MAX_MARCAS = 50;
const MAX_ALERTAS = 20;

/**
 * La fila del ERP para una persona y un dia. Si la persona tiene varias fichas
 * en la app, va una sola fila: los numeros salen de la ficha con mas marcas, y
 * las marcas de las otras van en `marks` y en `other_marks`, sin momento.
 */
export function diaDiarioErp(erpEmpleado: string, dias: DiaCalculadoDiario[]): DiaDiarioErp {
  const validas = (d: DiaCalculadoDiario) =>
    d.marcas.filter((m) => m.movil?.estado !== 'rechazada').length;
  const base = dias.reduce((a, b) => (validas(b) > validas(a) ? b : a), dias[0]!);

  // Cada hora asignada por el motor, con su momento y lo que esperaba el horario.
  const porHora = new Map<string, Array<{ rol: RolMarcaErp | null; esperado: string }>>();
  for (const a of base.asignaciones) {
    if (!a.marca) continue;
    const lista = porHora.get(a.marca) ?? [];
    lista.push({ rol: ROL_ERP[a.rol] ?? null, esperado: a.esperado });
    porHora.set(a.marca, lista);
  }
  const otras: string[] = [...base.huerfanas];
  const marcas: MarcaDiarioErp[] = [];
  for (const d of dias) {
    for (const m of d.marcas) {
      const asignada =
        d === base && m.movil?.estado !== 'rechazada' ? porHora.get(m.hora)?.shift() : undefined;
      if (d !== base && m.movil?.estado !== 'rechazada') otras.push(m.hora);
      marcas.push(marcaErp(m, asignada?.rol ?? null, asignada?.esperado ?? null));
    }
  }
  marcas.sort((a, b) => a.time.localeCompare(b.time));

  const momento = (rol: RolMarcaErp) => marcas.find((m) => m.role === rol)?.time ?? null;
  const primera = marcas.find((m) => m.mobile_state !== 'rechazada');
  const tipo = base.permisoTipo;
  const etiqueta = tipo === 'compensacion' ? 'Compensación' : tipo ? tipoLicenciaErp(tipo) : null;
  const p = base.permisoParcial;

  return {
    employee: erpEmpleado,
    attendance_date: base.fecha,
    working_day: base.laborable,
    holiday: base.feriadoNombre,
    compensation: tipo === 'compensacion',
    leave_type: base.permiso && tipo ? tipoLicenciaErp(tipo) : null,
    partial_leave:
      p && etiqueta
        ? `${p.desde}–${p.hasta} · ${etiqueta}${p.mitad ? ` (medio día, ${p.mitad === 'manana' ? 'mañana' : 'tarde'})` : ''}`
        : null,
    shift_name: base.turnoNombre,
    schedule_text: horarioTexto(base.asignaciones),
    marked_at: primera?.site ?? null,
    check_in: momento('check_in'),
    lunch_out: momento('lunch_out'),
    lunch_in: momento('lunch_in'),
    check_out: momento('check_out'),
    other_marks: [...new Set(otras)].sort(),
    marks: marcas.slice(0, MAX_MARCAS),
    late_minutes: minutos(base.retrasoMin),
    early_minutes: minutos(base.saleTempranoMin),
    lunch_early_minutes: minutos(base.saleTempranoAlmuerzoMin),
    lunch_late_minutes: minutos(base.regresoTardeAlmuerzoMin),
    worked_hours: horas(base.horasTrabajadas),
    expected_hours: horas(base.horasEsperadas),
    missing_hours: horas(base.horasFaltantes),
    overtime_hours: horas(base.extrasHoras),
    review: base.revisar,
  };
}

function marcaErp(
  m: MarcaDelDia,
  rol: RolMarcaErp | null,
  esperado: string | null,
): MarcaDiarioErp {
  const c = m.movil;
  return {
    time: m.hora,
    role: rol,
    expected: esperado,
    site: m.sitio,
    device: m.equipo,
    source: m.origen,
    verify: null,
    reason: m.motivo,
    created_by: m.creadoPor,
    mobile_state: c?.estado ?? null,
    latitude: c?.latitud ?? null,
    longitude: c?.longitud ?? null,
    accuracy_m: c ? Math.round(c.precisionM) : null,
    alerts: (c?.alertas ?? []).slice(0, MAX_ALERTAS),
    comment: c?.comentario ?? null,
    reviewed_by: c?.revisadoPor ?? null,
    reviewed_at: c?.revisadoEn ?? null,
    reject_reason: c?.motivoRechazo ?? null,
  };
}

/** "08:40–13:00 / 14:00–18:30": el horario del dia, sin la salida y el regreso de un permiso por horas. */
function horarioTexto(asignaciones: DiaCalculadoDiario['asignaciones']): string | null {
  const tramos: string[] = [];
  let desde: string | null = null;
  for (const a of asignaciones) {
    if (a.rol === 'entrada_jornada' || a.rol === 'entrada_descanso') desde = a.esperado;
    else if ((a.rol === 'salida_descanso' || a.rol === 'salida_jornada') && desde) {
      tramos.push(`${desde}–${a.esperado}`);
      desde = null;
    }
  }
  return tramos.length ? tramos.join(' / ') : null;
}

const minutos = (n: number) => Math.max(0, Math.round(n));
/** Entre 0 y 24, con dos decimales, como pide el contrato. */
const horas = (n: number) => Math.min(24, Math.max(0, Math.round(n * 100) / 100));
