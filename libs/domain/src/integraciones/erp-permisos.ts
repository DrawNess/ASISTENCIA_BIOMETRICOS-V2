/**
 * Los permisos aprobados de la app como licencias del ERP (ADR-051).
 *
 * El flujo y el saldo viven en la app; al ERP va cada permiso aprobado como
 * Leave Application aprobada, con un tipo de licencia en espanol. Los tipos
 * con goce y la vacacion permiten saldo negativo en el ERP: el saldo lo
 * lleva la app (ADR-046, decision 9). El ERP cuenta los dias con su lista de
 * feriados, que se arma con los feriados de la app y los dias libres.
 */

export interface TipoLicenciaErp {
  nombre: string;
  /** Sin goce (is_lwp): no tiene saldo en el ERP. */
  sinGoce: boolean;
}

/** Los tipos de licencia que la app deja en el ERP. */
export const TIPOS_LICENCIA_ERP: TipoLicenciaErp[] = [
  { nombre: 'Vacación', sinGoce: false },
  { nombre: 'Permiso con goce', sinGoce: false },
  { nombre: 'Permiso sin goce', sinGoce: true },
  { nombre: 'Licencia médica', sinGoce: false },
  { nombre: 'Otro permiso', sinGoce: false },
  // Medio dia de cumpleanos (ADR-128): con goce, aparte para que RR.HH. lo vea separado.
  { nombre: 'Permiso por cumpleaños', sinGoce: false },
];

const TIPO: Record<string, string> = {
  vacacion: 'Vacación',
  a_cuenta_vacacion: 'Vacación',
  permiso_goce: 'Permiso con goce',
  permiso_sin_goce: 'Permiso sin goce',
  licencia_medica: 'Licencia médica',
  // Se paga normal (ADR-107): en el ERP es un permiso con goce; el control diario dice que es compensacion.
  compensacion: 'Permiso con goce',
  cumpleanos: 'Permiso por cumpleaños',
  otro: 'Otro permiso',
};

/** El tipo de licencia del ERP para un tipo de permiso de la app. */
export function tipoLicenciaErp(tipo: string): string {
  return TIPO[tipo] ?? 'Otro permiso';
}

export interface PermisoParaErp {
  id: number;
  tipo: string;
  /** 'YYYY-MM-DD' */
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  motivo: string;
  /** 'YYYY-MM-DD' en que quedo aprobado. */
  aprobado: string;
  /**
   * El documento que autorizo una vacacion registrada por RRHH o colectiva
   * (ADR-060), para que el ERP lo diga. No entra en la huella: sumarlo no
   * anula ni vuelve a mandar las licencias que ya estan.
   */
  documento?: string | null;
}

export interface LicenciaErp {
  leave_type: string;
  from_date: string;
  to_date: string;
  half_day: 0 | 1;
  half_day_date?: string;
  posting_date: string;
  description: string;
}

export function licenciaParaErp(p: PermisoParaErp): LicenciaErp {
  return {
    leave_type: tipoLicenciaErp(p.tipo),
    from_date: p.fechaDesde,
    to_date: p.fechaHasta,
    half_day: p.medioDia ? 1 : 0,
    ...(p.medioDia ? { half_day_date: p.fechaDesde } : {}),
    posting_date: p.aprobado,
    description: `${p.tipo === 'compensacion' ? 'Compensación: ' : ''}${p.motivo.trim()}${p.documento ? ` · ${p.documento.trim()}` : ''} · Permiso ${p.id} de la app de asistencia`.slice(0, 500),
  };
}

/** Lo que define la licencia: si cambia (fechas, tipo, medio dia), se anula y se manda de nuevo. */
export function huellaLicencia(l: LicenciaErp): string {
  return JSON.stringify([l.leave_type, l.from_date, l.to_date, l.half_day, l.half_day_date ?? null]);
}

export type TipoLista = 'lunes_sabado' | 'lunes_viernes';

/** 'Lunes a sábado 2026' */
export function nombreListaFeriados(tipo: TipoLista, anio: number): string {
  return `${tipo === 'lunes_sabado' ? 'Lunes a sábado' : 'Lunes a viernes'} ${anio}`;
}

export interface FeriadoErp {
  holiday_date: string;
  description: string;
  weekly_off: 0 | 1;
}

const NOMBRE_DIA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/**
 * Los dias libres y feriados de un ano, como los guarda una lista de feriados
 * del ERP: los domingos (y los sabados, si la lista es de lunes a viernes)
 * mas los feriados de la app. Un feriado que cae en dia libre queda una sola
 * vez, con su nombre.
 */
export function feriadosDelAnio(anio: number, tipo: TipoLista, feriados: Array<{ fecha: string; nombre: string }>): FeriadoErp[] {
  const libres = tipo === 'lunes_sabado' ? [0] : [0, 6];
  const porFecha = new Map<string, FeriadoErp>();
  for (let d = new Date(Date.UTC(anio, 0, 1)); d.getUTCFullYear() === anio; d.setUTCDate(d.getUTCDate() + 1)) {
    if (libres.includes(d.getUTCDay())) {
      const f = d.toISOString().slice(0, 10);
      porFecha.set(f, { holiday_date: f, description: NOMBRE_DIA[d.getUTCDay()]!, weekly_off: 1 });
    }
  }
  for (const f of feriados) {
    if (!f.fecha.startsWith(`${anio}-`)) continue;
    const previo = porFecha.get(f.fecha);
    porFecha.set(f.fecha, { holiday_date: f.fecha, description: f.nombre.trim() || 'Feriado', weekly_off: previo ? 1 : 0 });
  }
  return [...porFecha.values()].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
}

/** Si dos listas de feriados tienen los mismos dias con la misma descripcion. */
export function mismosFeriados(a: FeriadoErp[], b: Array<{ holiday_date: string; description: string }>): boolean {
  const clave = (x: { holiday_date: string; description: string }) => `${x.holiday_date}|${x.description.replace(/<[^>]+>/g, '').trim()}`;
  const sa = new Set(a.map(clave));
  const sb = new Set(b.map(clave));
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

/**
 * Cuantos dias de un permiso cuenta el ERP con la lista de feriados de la
 * persona: los que no son dia libre ni feriado. Si da 0, el ERP rechaza la
 * licencia ("no es necesario que las solicite"): el permiso no va.
 */
export function diasQueCuentaElErp(desde: string, hasta: string, tipo: TipoLista, feriados: Array<{ fecha: string; nombre: string }>): number {
  const libres = tipo === 'lunes_sabado' ? [0] : [0, 6];
  const feriado = new Set(feriados.map((f) => f.fecha));
  let n = 0;
  for (let d = new Date(`${desde}T00:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
    if (!libres.includes(d.getUTCDay()) && !feriado.has(d.toISOString().slice(0, 10))) n++;
  }
  return n;
}
