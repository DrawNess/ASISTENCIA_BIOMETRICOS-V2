/**
 * Los asuetos que aprueba RR.HH. en el Calendario del ERP (2026-11-18), como los
 * publica `gemmatex_inventory.rrhh.asueto_integration.integration_asuetos`.
 *
 * El ERP manda TODOS los aprobados, tambien los pasados, con las personas fijadas
 * al aprobar. Uno que deja de venir (anulado, rechazado, borrado) deja de valer:
 * la app reemplaza su copia entera. Se lee aunque la app no tome los demas
 * ajustes del ERP y no fija su fecha de corte.
 *
 * Reglas del usuario (vienen en `rules` y la app las aplica):
 * - un feriado el mismo dia manda sobre el asueto (quien trabaje cobra el recargo);
 * - un asueto dentro de unas vacaciones no consume ese dia de vacacion.
 */

export interface AsuetoErp {
  /** El del Calendario del ERP ('CAL-00001'): estable. */
  id: string;
  nombre: string;
  /** El motivo o detalle para mostrarle a la persona. */
  detalle: string | null;
  /** Decretado por el Gobierno (no lo aprueba RR.HH.). */
  oficial: boolean;
  /** 'AAAA-MM-DD', los dos incluidos. */
  desde: string;
  hasta: string;
  diaCompleto: boolean;
  /** 'HH:MM' cuando no es de dia completo. */
  horaDesde: string | null;
  horaHasta: string | null;
  /** Las unidades del ERP a las que se aplico (vacia = todas); es dato, las personas ya vienen resueltas. */
  unidades: string[];
  audiencia: string | null;
  /** Los codigos del ERP de quienes lo tienen ('HR-EMP-00001'). */
  empleados: string[];
  aprobadoPor: string | null;
  aprobadoEn: string | null;
}

export interface ReglasAsuetosErp {
  /** Si el mismo dia hay feriado, manda el feriado. */
  feriadoSobreAsueto: boolean;
  /** Un asueto dentro de unas vacaciones no consume ese dia. */
  asuetoConservaVacacion: boolean;
}

export interface AsuetosErp {
  version: string;
  generado: string | null;
  reglas: ReglasAsuetosErp;
  asuetos: AsuetoErp[];
}

export type LecturaAsuetos = { ok: true; sinCambios: true; version: string } | { ok: true; sinCambios: false; asuetos: AsuetosErp } | { ok: false; error: string };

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
function fecha(v: unknown, donde: string): string {
  const s = typeof v === 'string' ? v.trim().slice(0, 10) : '';
  if (!FECHA.test(s)) throw new Invalido(`${donde}: no es una fecha (${String(v)})`);
  return s;
}
function hora(v: unknown, donde: string): string | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim().slice(0, 5);
  if (!HORA.test(s)) throw new Invalido(`${donde}: no es una hora (${String(v)})`);
  return s;
}
function siONo(v: unknown, porDefecto: boolean): boolean {
  if (v === undefined || v === null) return porDefecto;
  return v === true || v === 1 || v === '1' || v === 'true';
}
function lista(v: unknown, donde: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Invalido(`${donde}: se esperaba una lista`);
  return v;
}

/** Lee la respuesta del ERP. Una respuesta mal formada no se toma: sigue la copia anterior. */
export function leerAsuetosErp(v: unknown): LecturaAsuetos {
  try {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Invalido('la respuesta no es un objeto');
    const m = v as Record<string, unknown>;
    const version = texto(m.version, 'version');
    if (m.unchanged === true || m.unchanged === 1) return { ok: true, sinCambios: true, version };
    const r = (m.rules && typeof m.rules === 'object' ? m.rules : {}) as Record<string, unknown>;
    const asuetos = lista(m.asuetos, 'asuetos').map((x, i): AsuetoErp => {
      if (!x || typeof x !== 'object') throw new Invalido(`asuetos[${i}]: no es un objeto`);
      const o = x as Record<string, unknown>;
      const id = texto(o.id, `asuetos[${i}].id`);
      const d = `asuetos ${id}`;
      const desde = fecha(o.date_from, `${d}.date_from`);
      const hasta = fecha(o.date_to ?? o.date_from, `${d}.date_to`);
      if (hasta < desde) throw new Invalido(`${d}: termina antes de empezar`);
      const diaCompleto = siONo(o.full_day, true);
      const horaDesde = diaCompleto ? null : hora(o.start_time, `${d}.start_time`);
      const horaHasta = diaCompleto ? null : hora(o.end_time, `${d}.end_time`);
      if (!diaCompleto && (!horaDesde || !horaHasta || horaHasta <= horaDesde)) throw new Invalido(`${d}: sin día completo hacen falta las dos horas`);
      return {
        id,
        nombre: textoONulo(o.name) ?? 'Asueto',
        detalle: textoONulo(o.detail),
        oficial: siONo(o.official, false),
        desde,
        hasta,
        diaCompleto,
        horaDesde,
        horaHasta,
        unidades: lista(o.units, `${d}.units`).map((u) => String(u)),
        audiencia: textoONulo(o.audience),
        empleados: [...new Set(lista(o.employees, `${d}.employees`).map((e) => texto(e, `${d}.employees`)))],
        aprobadoPor: textoONulo(o.approved_by),
        aprobadoEn: textoONulo(o.approved_at),
      };
    });
    if (new Set(asuetos.map((a) => a.id)).size !== asuetos.length) throw new Invalido('asuetos: hay un id repetido');
    return {
      ok: true,
      sinCambios: false,
      asuetos: {
        version,
        generado: textoONulo(m.generated_at),
        reglas: {
          feriadoSobreAsueto: siONo(r.holiday_over_asueto, true),
          asuetoConservaVacacion: siONo(r.asueto_keeps_vacation, true),
        },
        asuetos,
      },
    };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    throw e;
  }
}

/**
 * El asueto de una persona un dia, si tiene. Si tiene varios, el de dia
 * completo; si son todos por horas, el que empieza primero.
 */
export function indiceAsuetos(asuetos: readonly AsuetoErp[]): (empleado: string | null, fecha: string) => AsuetoErp | null {
  const porPersona = new Map<string, AsuetoErp[]>();
  for (const a of asuetos) for (const e of a.empleados) porPersona.set(e, [...(porPersona.get(e) ?? []), a]);
  return (empleado, f) => {
    if (!empleado) return null;
    const del = (porPersona.get(empleado) ?? []).filter((a) => a.desde <= f && a.hasta >= f);
    if (!del.length) return null;
    return del.find((a) => a.diaCompleto) ?? [...del].sort((a, b) => (a.horaDesde ?? '').localeCompare(b.horaDesde ?? ''))[0]!;
  };
}

/** Lo que cambia para cada persona entre dos copias: los asuetos nuevos o con otras fechas u horas. */
export function asuetosNuevosPorPersona(antes: readonly AsuetoErp[], ahora: readonly AsuetoErp[]): Map<string, AsuetoErp[]> {
  const huella = (a: AsuetoErp) => `${a.desde}|${a.hasta}|${a.diaCompleto}|${a.horaDesde}|${a.horaHasta}`;
  const previo = new Map(antes.map((a) => [a.id, a]));
  const salida = new Map<string, AsuetoErp[]>();
  for (const a of ahora) {
    const p = previo.get(a.id);
    const yaTenian = p && huella(p) === huella(a) ? new Set(p.empleados) : new Set<string>();
    for (const e of a.empleados) if (!yaTenian.has(e)) salida.set(e, [...(salida.get(e) ?? []), a]);
  }
  return salida;
}

/**
 * Los tramos de una vacacion sin sus dias de asueto (ADR-123): HRMS solo salta los
 * feriados de la lista de la empresa, asi que una vacacion que cruza un asueto de dia
 * completo se manda partida alrededor de el. Sin asuetos, el tramo entero; si todos
 * los dias son asueto, ninguno.
 */
export function tramosSinAsueto(desde: string, hasta: string, esAsueto: (fecha: string) => boolean): Array<{ desde: string; hasta: string }> {
  const tramos: Array<{ desde: string; hasta: string }> = [];
  let abierto: { desde: string; hasta: string } | null = null;
  for (let t = Date.parse(`${desde}T00:00:00Z`), fin = Date.parse(`${hasta}T00:00:00Z`); t <= fin; t += 86_400_000) {
    const f = new Date(t).toISOString().slice(0, 10);
    if (esAsueto(f)) {
      if (abierto) tramos.push(abierto);
      abierto = null;
    } else if (abierto) abierto.hasta = f;
    else abierto = { desde: f, hasta: f };
  }
  if (abierto) tramos.push(abierto);
  return tramos;
}
