/**
 * Los dias con tolerancia que pone RR.HH. en el ERP (ADR-134), en RRHH → Configuracion →
 * Tolerancias, como los publica `integration_tolerance_days`. Son los mismos que pone
 * RR.HH. en la app (/tolerancias): un paro, una marcha. El ERP manda todos los que no
 * estan anulados, tambien los pasados, con las personas ya resueltas; uno que deja de
 * venir deja de valer (la app reemplaza su copia entera). Se leen con la integracion
 * prendida, sin depender de «Tomar los ajustes de asistencia del ERP».
 */

export interface ToleranciaDiaErp {
  /** El del ERP ('TD-00001'): estable. */
  id: string;
  /** 'AAAA-MM-DD', los dos incluidos. */
  desde: string;
  hasta: string;
  motivo: string;
  /** null = todo el dia sin atrasos */
  minutos: number | null;
  /** Las unidades y las areas del ERP (dato para mostrar); vacias con `empleados` vacia = toda la empresa. */
  unidades: string[];
  areas: string[];
  /** Los codigos del ERP de quienes la tienen ('HR-EMP-00001'). Vacia con `unidades` vacia = todos. */
  empleados: string[];
  creadoPor: string | null;
}

export interface ToleranciasDiaErp {
  version: string;
  generado: string | null;
  tolerancias: ToleranciaDiaErp[];
}

export type LecturaToleranciasDiaErp =
  | { ok: true; sinCambios: true; version: string }
  | { ok: true; sinCambios: false; tolerancias: ToleranciasDiaErp }
  | { ok: false; error: string };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

class Invalido extends Error {}

function texto(v: unknown, donde: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Invalido(`${donde}: falta`);
  return v.trim();
}
function textoONulo(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
function fecha(v: unknown, donde: string): string {
  const s = typeof v === 'string' ? v.trim().slice(0, 10) : '';
  if (!FECHA.test(s)) throw new Invalido(`${donde}: no es una fecha (${String(v)})`);
  return s;
}
function lista(v: unknown, donde: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Invalido(`${donde}: se esperaba una lista`);
  return v;
}

/** Lee la respuesta del ERP. Una respuesta mal formada no se toma: sigue la copia anterior. */
export function leerToleranciasDiaErp(v: unknown): LecturaToleranciasDiaErp {
  try {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Invalido('la respuesta no es un objeto');
    const m = v as Record<string, unknown>;
    const version = texto(m.version, 'version');
    if (m.unchanged === true || m.unchanged === 1) return { ok: true, sinCambios: true, version };
    const tolerancias = lista(m.tolerance_days, 'tolerance_days').map((x, i): ToleranciaDiaErp => {
      if (!x || typeof x !== 'object') throw new Invalido(`tolerance_days[${i}]: no es un objeto`);
      const o = x as Record<string, unknown>;
      const id = texto(o.id, `tolerance_days[${i}].id`);
      const d = `tolerance_days ${id}`;
      const desde = fecha(o.date_from, `${d}.date_from`);
      const hasta = fecha(o.date_to ?? o.date_from, `${d}.date_to`);
      if (hasta < desde) throw new Invalido(`${d}: termina antes de empezar`);
      let minutos: number | null = null;
      if (o.minutes !== null && o.minutes !== undefined && o.minutes !== '') {
        const n = Number(o.minutes);
        if (!Number.isInteger(n) || n < 1 || n > 24 * 60) throw new Invalido(`${d}.minutes: no son minutos (${String(o.minutes)})`);
        minutos = n;
      }
      return {
        id,
        desde,
        hasta,
        motivo: textoONulo(o.reason) ?? 'Tolerancia',
        minutos,
        unidades: lista(o.units, `${d}.units`).map((u) => String(u)),
        areas: lista(o.areas, `${d}.areas`).map((a) => String(a)),
        empleados: [...new Set(lista(o.employees, `${d}.employees`).map((e) => texto(e, `${d}.employees`)))],
        creadoPor: textoONulo(o.created_by),
      };
    });
    if (new Set(tolerancias.map((t) => t.id)).size !== tolerancias.length) throw new Invalido('tolerance_days: hay un id repetido');
    return { ok: true, sinCambios: false, tolerancias: { version, generado: textoONulo(m.generated_at), tolerancias } };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    throw e;
  }
}
