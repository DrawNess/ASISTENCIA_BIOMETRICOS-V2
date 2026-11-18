/**
 * Las vacaciones colectivas que aprueba Gerencia General en el ERP (2026-11-18), como las
 * publica `gemmatex_inventory.rrhh.collective_vacation.integration_collective_vacations`.
 *
 * Vienen solo las aprobadas, tambien las pasadas (las de 2026 llegan como regularizacion).
 * Una aprobada no cambia: para corregirla se anula y se crea otra con otro id. La que deja
 * de venir se anulo, y la app anula lo que creo por ella. Las personas vienen fijadas al
 * aprobar. A diferencia del asueto, la colectiva SI gasta vacacion.
 */

export interface ColectivaErp {
  /** 'VC-00001': estable, nunca se reutiliza. */
  id: string;
  nombre: string;
  detalle: string | null;
  /** 'AAAA-MM-DD', los dos incluidos. */
  desde: string;
  hasta: string;
  regularizacion: boolean;
  empleados: string[];
  aprobadoPor: string | null;
  aprobadoEn: string | null;
}

export interface ReglasColectivasErp {
  cuentaComoVacacion: boolean;
  /** Sin saldo: 'loan' = lo que falta queda como prestamo. */
  sinSaldo: string;
  saltaFeriados: boolean;
  saltaAsuetos: boolean;
  saltaDiasLibres: boolean;
  /** A quien ya tiene una licencia ese dia no se le crea otra. */
  saltaLicenciasExistentes: boolean;
  /** Quien marco ese dia trabajo: no lleva vacacion. */
  saltaDiasTrabajados: boolean;
}

export interface ColectivasErp {
  version: string;
  generado: string | null;
  reglas: ReglasColectivasErp;
  colectivas: ColectivaErp[];
}

export type LecturaColectivas =
  | { ok: true; sinCambios: true; version: string }
  | { ok: true; sinCambios: false; colectivas: ColectivasErp }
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
function siONo(v: unknown, porDefecto: boolean): boolean {
  if (v === undefined || v === null) return porDefecto;
  return v === true || v === 1 || v === '1' || v === 'true';
}

/** Lee la respuesta del ERP. Una respuesta mal formada no se toma: sigue la copia anterior. */
export function leerColectivasErp(v: unknown): LecturaColectivas {
  try {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Invalido('la respuesta no es un objeto');
    const m = v as Record<string, unknown>;
    const version = texto(m.version, 'version');
    if (m.unchanged === true || m.unchanged === 1) return { ok: true, sinCambios: true, version };
    const r = (m.rules && typeof m.rules === 'object' ? m.rules : {}) as Record<string, unknown>;
    const lista = m.collective_vacations ?? [];
    if (!Array.isArray(lista)) throw new Invalido('collective_vacations: se esperaba una lista');
    const colectivas = lista.map((x, i): ColectivaErp => {
      if (!x || typeof x !== 'object') throw new Invalido(`collective_vacations[${i}]: no es un objeto`);
      const o = x as Record<string, unknown>;
      const id = texto(o.id, `collective_vacations[${i}].id`);
      const desde = fecha(o.date_from, `${id}.date_from`);
      const hasta = fecha(o.date_to ?? o.date_from, `${id}.date_to`);
      if (hasta < desde) throw new Invalido(`${id}: termina antes de empezar`);
      const empleados = o.employees ?? [];
      if (!Array.isArray(empleados)) throw new Invalido(`${id}.employees: se esperaba una lista`);
      return {
        id,
        nombre: textoONulo(o.name) ?? 'Vacación colectiva',
        detalle: textoONulo(o.detail),
        desde,
        hasta,
        regularizacion: siONo(o.regularization, false),
        empleados: [...new Set(empleados.map((e) => texto(e, `${id}.employees`)))],
        aprobadoPor: textoONulo(o.approved_by),
        aprobadoEn: textoONulo(o.approved_at),
      };
    });
    if (new Set(colectivas.map((c) => c.id)).size !== colectivas.length) throw new Invalido('collective_vacations: hay un id repetido');
    return {
      ok: true,
      sinCambios: false,
      colectivas: {
        version,
        generado: textoONulo(m.generated_at),
        reglas: {
          cuentaComoVacacion: siONo(r.counts_as_vacation, true),
          sinSaldo: textoONulo(r.without_balance) ?? 'loan',
          saltaFeriados: siONo(r.skip_holidays, true),
          saltaAsuetos: siONo(r.skip_asuetos, true),
          saltaDiasLibres: siONo(r.skip_rest_days, true),
          saltaLicenciasExistentes: siONo(r.skip_existing_leave, true),
          saltaDiasTrabajados: siONo(r.skip_worked_days, true),
        },
        colectivas,
      },
    };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    throw e;
  }
}
