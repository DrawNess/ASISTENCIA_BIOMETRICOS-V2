/**
 * El dia calculado de la app como asistencia del ERP (ADR-050).
 *
 * El dia lo calcula nuestro motor; al ERP va el resultado como Attendance
 * confirmada: Present (con entrada, salida, horas, retraso y salida
 * temprana) o Absent. No van los dias de descanso o feriado sin marcas (los
 * cubre la lista de feriados del ERP) ni los dias con permiso aprobado: esos
 * los marca la licencia (fase 4), y el ERP rechaza una licencia sobre un dia
 * que ya tiene asistencia.
 */

/** Lo que hace falta de un dia del motor (ReportesService.construir). */
export interface DiaParaErp {
  /** 'YYYY-MM-DD' */
  fecha: string;
  laborable: boolean;
  feriado: boolean;
  permiso: boolean;
  nMarcas: number;
  /** Hora local 'HH:MM:SS' de la entrada y la salida de la jornada, si se asignaron. */
  entrada: string | null;
  salida: string | null;
  /** Todas las marcas del dia, 'HH:MM:SS' (asignadas y huerfanas). */
  marcas: string[];
  horasTrabajadas: number;
  retrasoMin: number;
  saleTempranoMin: number;
}

export type MotivoOmitir = 'permiso' | 'feriado' | 'descanso';

export type AsistenciaErp =
  | { status: 'Omitir'; motivo: MotivoOmitir }
  | { status: 'Absent' }
  | {
      status: 'Present';
      /** 'YYYY-MM-DD HH:MM:SS' en la hora local, como la guarda el ERP */
      in_time: string;
      out_time: string | null;
      working_hours: number;
      late_entry: 0 | 1;
      early_exit: 0 | 1;
    };

function sumarUnDia(fecha: string): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Que va al ERP por un dia de una ficha. */
export function asistenciaDelDia(d: DiaParaErp): AsistenciaErp {
  if (d.permiso) return { status: 'Omitir', motivo: 'permiso' };
  const marcas = [...d.marcas].sort();
  if (d.nMarcas === 0 || marcas.length === 0) {
    if (d.laborable && !d.feriado) return { status: 'Absent' };
    return { status: 'Omitir', motivo: d.feriado ? 'feriado' : 'descanso' };
  }
  const entrada = d.entrada ?? marcas[0]!;
  const salida = d.salida ?? (marcas.length > 1 ? marcas[marcas.length - 1]! : null);
  // Turno nocturno: la salida es de la madrugada siguiente.
  const fechaSalida = salida !== null && salida < entrada ? sumarUnDia(d.fecha) : d.fecha;
  return {
    status: 'Present',
    in_time: `${d.fecha} ${entrada}`,
    out_time: salida !== null && salida !== entrada ? `${fechaSalida} ${salida}` : null,
    working_hours: Math.round(d.horasTrabajadas * 100) / 100,
    late_entry: d.laborable && d.retrasoMin > 0 ? 1 : 0,
    early_exit: d.laborable && d.saleTempranoMin > 0 ? 1 : 0,
  };
}

/**
 * Una persona del ERP con varias fichas (una por sucursal donde se enrolo)
 * tiene un solo dia en el ERP. Un permiso en cualquiera de sus fichas cubre
 * el dia; si trabajo en alguna, esta presente (la primera entrada, la ultima
 * salida y la suma de horas); si no, ausente si en alguna debia trabajar.
 */
export function combinarDias(dias: AsistenciaErp[]): AsistenciaErp {
  if (dias.length === 0) return { status: 'Omitir', motivo: 'descanso' };
  if (dias.length === 1) return dias[0]!;
  const permiso = dias.find((d) => d.status === 'Omitir' && d.motivo === 'permiso');
  if (permiso) return permiso;
  const presentes = dias.filter((d): d is Extract<AsistenciaErp, { status: 'Present' }> => d.status === 'Present');
  if (presentes.length) {
    const primera = presentes.reduce((a, b) => (b.in_time < a.in_time ? b : a));
    const conSalida = presentes.filter((d) => d.out_time !== null);
    const ultima = conSalida.length ? conSalida.reduce((a, b) => (b.out_time! > a.out_time! ? b : a)) : null;
    return {
      status: 'Present',
      in_time: primera.in_time,
      out_time: ultima?.out_time ?? null,
      working_hours: Math.round(presentes.reduce((s, d) => s + d.working_hours, 0) * 100) / 100,
      late_entry: primera.late_entry,
      early_exit: ultima?.early_exit ?? 0,
    };
  }
  if (dias.some((d) => d.status === 'Absent')) return { status: 'Absent' };
  return dias[0]!;
}

/** Lo que se manda de un dia, en texto: si cambia, el dia cambio y hay que reemplazarlo en el ERP. */
export function huellaAsistencia(a: AsistenciaErp): string {
  return JSON.stringify(a);
}

/** Por que un dia no va al ERP por la persona (no por el dia en si). */
export type MotivoFueraDelErp = 'antes_del_ingreso' | 'inactivo_en_el_erp' | 'despues_de_la_baja';

/** Lo que se mira de la persona del ERP para decidir si recibe un dia. */
export interface PersonaErpDelDia {
  status: string | null;
  date_of_joining: string | null;
  relieving_date: string | null;
}

/**
 * Si el dia no va al ERP por la persona: antes de su ingreso; si esta
 * Inactive (el ERP le rechaza cualquier movimiento); o despues de su fecha
 * de salida. Una baja queda Left con fecha de salida y el ERP le sigue
 * aceptando dias: el corte lo hace la app. Antes de la salida si van.
 */
export function fueraDelErp(persona: PersonaErpDelDia | undefined, fecha: string): MotivoFueraDelErp | null {
  if (persona?.date_of_joining && fecha < persona.date_of_joining) return 'antes_del_ingreso';
  if (!persona || persona.status === 'Inactive') return 'inactivo_en_el_erp';
  if (persona.relieving_date && fecha > persona.relieving_date) return 'despues_de_la_baja';
  return null;
}
