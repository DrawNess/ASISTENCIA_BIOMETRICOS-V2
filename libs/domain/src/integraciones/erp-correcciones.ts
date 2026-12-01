/**
 * Las correcciones de marca que hace RR.HH. en el ERP (ADR-136, `Gemmatex Attendance
 * Adjustment`), como las publica `integration_attendance_adjustments`: una por persona,
 * dia y lugar (la mas reciente no anulada). La app las aplica en su calculo para que el
 * ERP, los reportes y los descuentos vean la misma hora; si RR.HH. acomodo ese lugar en la
 * app despues, gana lo de la app. Una que deja de venir (anulada) deja de valer.
 */

export type LugarCorreccion = 'entrada' | 'salida_almuerzo' | 'entrada_almuerzo' | 'salida' | 'extra';

export interface CorreccionErp {
  /** El nombre del documento en el ERP (un hash): estable. */
  id: string;
  /** El codigo del ERP ('HR-EMP-00001'), o null si la persona no tiene ficha alla. */
  empleado: string | null;
  /** El id de la app, cuando la persona no tiene ficha en el ERP. */
  empleadoApp: number | null;
  nombre: string | null;
  fecha: string;
  lugar: LugarCorreccion;
  /** 'HH:MM' en los cuatro lugares de marca; null en 'extra'. */
  hora: string | null;
  /** Horas en 'extra'. */
  horas: number | null;
  motivo: string | null;
  nota: string | null;
  por: string | null;
  /** ISO con la zona del ERP (-04:00): para ver si gana la de la app o la del ERP. */
  en: string;
}

export interface CorreccionesErp {
  version: string;
  generado: string | null;
  correcciones: CorreccionErp[];
}

export type LecturaCorreccionesErp =
  | { ok: true; sinCambios: true; version: string }
  | { ok: true; sinCambios: false; correcciones: CorreccionesErp }
  | { ok: false; error: string };

/** El rol del horario de cada lugar (el primer almuerzo). */
export const ROL_DE_LUGAR: Record<Exclude<LugarCorreccion, 'extra'>, 'entrada_jornada' | 'salida_descanso' | 'entrada_descanso' | 'salida_jornada'> = {
  entrada: 'entrada_jornada',
  salida_almuerzo: 'salida_descanso',
  entrada_almuerzo: 'entrada_descanso',
  salida: 'salida_jornada',
};

const LUGARES: readonly LugarCorreccion[] = ['entrada', 'salida_almuerzo', 'entrada_almuerzo', 'salida', 'extra'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

class Invalido extends Error {}

function texto(v: unknown, donde: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Invalido(`${donde}: falta`);
  return v.trim();
}
function textoONulo(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** Lee la respuesta del ERP. Una respuesta mal formada no se toma: sigue la copia anterior. */
export function leerCorreccionesErp(v: unknown): LecturaCorreccionesErp {
  try {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Invalido('la respuesta no es un objeto');
    const m = v as Record<string, unknown>;
    const version = texto(m.version, 'version');
    if (m.unchanged === true || m.unchanged === 1) return { ok: true, sinCambios: true, version };
    if (m.adjustments !== undefined && !Array.isArray(m.adjustments)) throw new Invalido('adjustments: se esperaba una lista');
    const lista = (m.adjustments ?? []) as unknown[];
    const correcciones = lista.map((x, i): CorreccionErp => {
      if (!x || typeof x !== 'object') throw new Invalido(`adjustments[${i}]: no es un objeto`);
      const o = x as Record<string, unknown>;
      const id = texto(o.id, `adjustments[${i}].id`);
      const d = `adjustments ${id}`;
      const fecha = typeof o.date === 'string' ? o.date.slice(0, 10) : '';
      if (!FECHA.test(fecha)) throw new Invalido(`${d}.date: no es una fecha`);
      const lugar = o.slot as LugarCorreccion;
      if (!LUGARES.includes(lugar)) throw new Invalido(`${d}.slot: no se conoce (${String(o.slot)})`);
      const empleado = textoONulo(o.employee);
      const empleadoApp = typeof o.app_employee === 'number' && o.app_employee > 0 ? o.app_employee : Number(o.app_employee) > 0 ? Number(o.app_employee) : null;
      if (!empleado && !empleadoApp) throw new Invalido(`${d}: sin persona`);
      let hora: string | null = null;
      let horas: number | null = null;
      if (lugar === 'extra') {
        horas = Number(o.hours);
        if (!Number.isFinite(horas) || horas < 0 || horas > 16) throw new Invalido(`${d}.hours: van de 0 a 16`);
      } else {
        hora = typeof o.time === 'string' ? o.time.trim().slice(0, 5) : '';
        if (!HORA.test(hora)) throw new Invalido(`${d}.time: no es una hora`);
      }
      const en = texto(o.created_at, `${d}.created_at`);
      if (Number.isNaN(Date.parse(en))) throw new Invalido(`${d}.created_at: no es una fecha`);
      return {
        id,
        empleado,
        empleadoApp,
        nombre: textoONulo(o.employee_name),
        fecha,
        lugar,
        hora,
        horas,
        motivo: textoONulo(o.reason),
        nota: textoONulo(o.note),
        por: textoONulo(o.created_by),
        en,
      };
    });
    return { ok: true, sinCambios: false, correcciones: { version, generado: textoONulo(m.generated_at), correcciones } };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    throw e;
  }
}
