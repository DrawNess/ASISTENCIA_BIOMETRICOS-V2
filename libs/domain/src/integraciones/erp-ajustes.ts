import type { Bloque } from '../motor/tipos';
import type { ReglasSancion } from '../planilla/sanciones';

/**
 * Los ajustes de asistencia que se configuran en el ERP (ADR-116): horarios,
 * a quien le toca cada uno y desde cuando, banco de horas, personal de
 * confianza, tolerancia, feriados y reglas de descuento. La app los lee del ERP
 * (`rrhh.attendance_schedules.integration_settings`), guarda esta copia y
 * calcula con ella aunque el ERP no responda.
 *
 * Todo lleva fecha: el calculo es al vuelo, asi que un dato sin vigencia
 * cambiaria tambien los meses que ya se mandaron a la planilla.
 */
export interface HorarioErp {
  id: string;
  nombre: string;
  /** Los 7 dias, 0 = lunes. Sin bloques = descanso. */
  dias: Bloque[][];
}

export interface TramoHorarioErp {
  desde: string;
  hasta: string | null;
  horario: string;
  /** De donde salio en el ERP: Persona, Cargo, Unidad o Empresa. */
  origen: string | null;
}

/** Un cambio de horario pactado y aprobado por RR.HH. para unos dias. */
export interface BancoHorasErp {
  id: string;
  desde: string;
  hasta: string | null;
  diasSemana: number[];
  bloques: Bloque[];
  anulado: boolean;
}

export interface PersonaErp {
  /** 'HR-EMP-00017', el de `erp_vinculo.erp_empleado`. */
  empleado: string;
  activo: boolean;
  unidad: string | null;
  unidadNombre: string | null;
  cargo: string | null;
  tramos: TramoHorarioErp[];
  /** Personal de confianza: en estos tramos no tiene falta, atraso ni descuento. */
  exento: Array<{ desde: string; hasta: string | null }>;
  banco: BancoHorasErp[];
}

export interface ToleranciaErp {
  /** null = rige hacia atras. */
  desde: string | null;
  entradaMin: number;
  almuerzoMin: number;
  ventanaEntradaMin: number;
  ventanaAlmuerzoMin: number;
  ventanaSalidaMin: number;
}

export interface FeriadoAjusteErp {
  id: string;
  fecha: string;
  nombre: string;
  recargo: number;
  /** Vacio = toda la empresa; si no, solo las personas de esas unidades. */
  unidades: string[];
}

export interface ReglasErp {
  desde: string | null;
  minutosInasistencia: number;
  /** `hasta` null = sin tope. */
  escalaAtrasos: Array<{ hasta: number | null; dias: number }>;
  sancionMedioDia: number;
  sancionDia: number;
  /** Reglas que el ERP manda y la app todavia no aplica (omision de marca, reincidencia). */
  sinAplicar: Record<string, unknown>;
}

export interface AjustesErp {
  version: string;
  generado: string | null;
  compania: string | null;
  horarios: HorarioErp[];
  personas: PersonaErp[];
  tolerancias: ToleranciaErp[];
  feriados: FeriadoAjusteErp[];
  reglas: ReglasErp[];
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

class Invalido extends Error {}

function objeto(v: unknown, donde: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Invalido(`${donde}: se esperaba un objeto`);
  return v as Record<string, unknown>;
}
function lista(v: unknown, donde: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Invalido(`${donde}: se esperaba una lista`);
  return v;
}
function texto(v: unknown, donde: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Invalido(`${donde}: falta el texto`);
  return v.trim();
}
const textoONulo = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
function fecha(v: unknown, donde: string): string {
  if (typeof v !== 'string' || !FECHA.test(v)) throw new Invalido(`${donde}: fecha invalida (${String(v)})`);
  return v;
}
const fechaONula = (v: unknown, donde: string): string | null => (v === null || v === undefined || v === '' ? null : fecha(v, donde));
function numero(v: unknown, donde: string, min = 0): number {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min) throw new Invalido(`${donde}: numero invalido (${String(v)})`);
  return n;
}
function bloques(v: unknown, donde: string): Bloque[] {
  return lista(v, donde).map((b, i) => {
    const o = objeto(b, `${donde}[${i}]`);
    // El ERP manda 'HH:MM' o 'HH:MM:SS'; aca van siempre 'HH:MM'.
    const hora = (h: unknown, cual: string): string => {
      const s = typeof h === 'string' ? h.trim().slice(0, 5) : '';
      if (!HORA.test(s)) throw new Invalido(`${donde}[${i}].${cual}: hora invalida (${String(h)})`);
      return s;
    };
    const inicio = hora(o.start, 'start');
    const fin = hora(o.end, 'end');
    if (inicio === fin) throw new Invalido(`${donde}[${i}]: el bloque empieza y termina a la misma hora`);
    return { inicio, fin };
  });
}
function diaSemana(v: unknown, donde: string): number {
  const n = numero(v, donde);
  if (!Number.isInteger(n) || n > 6) throw new Invalido(`${donde}: dia de la semana invalido (${String(v)})`);
  return n;
}

/**
 * Lee la respuesta del ERP y la deja en la forma de la copia. Si algo no
 * cuadra (una hora mal escrita, un tramo que apunta a un horario que no vino)
 * se rechaza entera: la app sigue con la copia anterior y se lo dice al ERP.
 */
export function leerAjustesErp(crudo: unknown): { ok: true; ajustes: AjustesErp } | { ok: false; error: string } {
  try {
    const m = objeto(crudo, 'respuesta');
    const horarios: HorarioErp[] = lista(m.schedules, 'schedules').map((h, i) => {
      const o = objeto(h, `schedules[${i}]`);
      const id = texto(o.id, `schedules[${i}].id`);
      const dias: Bloque[][] = Array.from({ length: 7 }, () => []);
      for (const [j, d] of lista(o.days, `schedules[${i}].days`).entries()) {
        const dia = objeto(d, `schedules[${i}].days[${j}]`);
        const n = diaSemana(dia.day, `schedules[${i}].days[${j}].day`);
        dias[n] = dia.works === false ? [] : bloques(dia.blocks, `schedules[${i}].days[${j}].blocks`);
      }
      return { id, nombre: textoONulo(o.name) ?? id, dias };
    });
    const ids = new Set(horarios.map((h) => h.id));
    if (ids.size !== horarios.length) throw new Invalido('schedules: hay un id repetido');

    const personas: PersonaErp[] = lista(m.employees, 'employees').map((p, i) => {
      const o = objeto(p, `employees[${i}]`);
      const empleado = texto(o.employee, `employees[${i}].employee`);
      const tramos = lista(o.periods, `${empleado}.periods`)
        .map((t, j): TramoHorarioErp => {
          const x = objeto(t, `${empleado}.periods[${j}]`);
          const horario = texto(x.schedule, `${empleado}.periods[${j}].schedule`);
          if (!ids.has(horario)) throw new Invalido(`${empleado}: el tramo apunta al horario ${horario}, que no vino`);
          return {
            desde: fecha(x.from, `${empleado}.periods[${j}].from`),
            hasta: fechaONula(x.to, `${empleado}.periods[${j}].to`),
            horario,
            origen: textoONulo(x.source),
          };
        })
        .sort((a, b) => a.desde.localeCompare(b.desde));
      const exento = lista(o.exempt_periods, `${empleado}.exempt_periods`).map((t, j) => {
        const x = objeto(t, `${empleado}.exempt_periods[${j}]`);
        return { desde: fecha(x.from, `${empleado}.exempt_periods[${j}].from`), hasta: fechaONula(x.to, `${empleado}.exempt_periods[${j}].to`) };
      });
      const banco = lista(o.hour_bank, `${empleado}.hour_bank`).map((t, j): BancoHorasErp => {
        const x = objeto(t, `${empleado}.hour_bank[${j}]`);
        const b = bloques(x.blocks, `${empleado}.hour_bank[${j}].blocks`);
        if (b.length === 0) throw new Invalido(`${empleado}.hour_bank[${j}]: no trae horas`);
        return {
          id: texto(x.id, `${empleado}.hour_bank[${j}].id`),
          desde: fecha(x.from, `${empleado}.hour_bank[${j}].from`),
          hasta: fechaONula(x.to, `${empleado}.hour_bank[${j}].to`),
          diasSemana: lista(x.weekdays, `${empleado}.hour_bank[${j}].weekdays`).map((d) => diaSemana(d, `${empleado}.hour_bank[${j}].weekdays`)),
          bloques: b,
          anulado: x.status === 'Cancelled',
        };
      });
      return {
        empleado,
        activo: o.active !== false && o.active !== 0,
        unidad: textoONulo(o.unit),
        unidadNombre: textoONulo(o.unit_label),
        cargo: textoONulo(o.designation),
        tramos,
        exento,
        banco,
      };
    });

    const tolerancias = lista(m.tolerance, 'tolerance')
      .map((t, i): ToleranciaErp => {
        const o = objeto(t, `tolerance[${i}]`);
        return {
          desde: fechaONula(o.from, `tolerance[${i}].from`),
          entradaMin: numero(o.entry_minutes, `tolerance[${i}].entry_minutes`),
          almuerzoMin: numero(o.lunch_minutes, `tolerance[${i}].lunch_minutes`),
          ventanaEntradaMin: numero(o.entry_window, `tolerance[${i}].entry_window`, 1),
          ventanaAlmuerzoMin: numero(o.lunch_window, `tolerance[${i}].lunch_window`, 1),
          ventanaSalidaMin: numero(o.exit_window, `tolerance[${i}].exit_window`, 1),
        };
      })
      .sort(porDesde);

    const feriados = lista(m.holidays, 'holidays').map((f, i): FeriadoAjusteErp => {
      const o = objeto(f, `holidays[${i}]`);
      const dia = fecha(o.date, `holidays[${i}].date`);
      return {
        id: textoONulo(o.id) ?? dia,
        fecha: dia,
        nombre: textoONulo(o.name) ?? 'Feriado',
        recargo: o.surcharge === undefined || o.surcharge === null ? 2 : numero(o.surcharge, `holidays[${i}].surcharge`),
        unidades: lista(o.units, `holidays[${i}].units`).map((u) => texto(u, `holidays[${i}].units`)),
      };
    });

    const reglas = lista(m.rules, 'rules')
      .map((r, i): ReglasErp => {
        const o = objeto(r, `rules[${i}]`);
        const escalaAtrasos = lista(o.late_scale, `rules[${i}].late_scale`)
          .map((t, j) => {
            const x = objeto(t, `rules[${i}].late_scale[${j}]`);
            return {
              hasta: x.min_to === null || x.min_to === undefined ? null : numero(x.min_to, `rules[${i}].late_scale[${j}].min_to`),
              dias: numero(x.days, `rules[${i}].late_scale[${j}].days`),
            };
          })
          .sort((a, b) => (a.hasta ?? Infinity) - (b.hasta ?? Infinity));
        if (escalaAtrasos.length === 0) throw new Invalido(`rules[${i}].late_scale: la escala vino vacia`);
        const aplicadas = new Set(['from', 'absence_after', 'late_scale', 'half_absence_days', 'full_absence_days']);
        const sinAplicar = Object.fromEntries(Object.entries(o).filter(([k]) => !aplicadas.has(k)));
        return {
          desde: fechaONula(o.from, `rules[${i}].from`),
          minutosInasistencia: numero(o.absence_after, `rules[${i}].absence_after`),
          escalaAtrasos,
          sancionMedioDia: numero(o.half_absence_days, `rules[${i}].half_absence_days`),
          sancionDia: numero(o.full_absence_days, `rules[${i}].full_absence_days`),
          sinAplicar,
        };
      })
      .sort(porDesde);

    return {
      ok: true,
      ajustes: {
        version: texto(m.version, 'version'),
        generado: textoONulo(m.generated_at),
        compania: textoONulo(m.company),
        horarios,
        personas,
        tolerancias,
        feriados,
        reglas,
      },
    };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    throw e;
  }
}

function porDesde(a: { desde: string | null }, b: { desde: string | null }): number {
  return (a.desde ?? '').localeCompare(b.desde ?? '');
}

/** 0 = lunes .. 6 = domingo, como el ERP y el schema. */
function diaLunes0(f: string): number {
  return (new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7;
}

const dentro = (t: { desde: string; hasta: string | null }, f: string): boolean => t.desde <= f && (t.hasta === null || t.hasta >= f);

/** El ultimo de la lista que ya rige ese dia (la lista va de la mas antigua a la vigente). */
function vigente<T extends { desde: string | null }>(items: T[], f: string): T | null {
  let r: T | null = null;
  for (const it of items) if (it.desde === null || it.desde <= f) r = it;
  return r;
}

export interface HorarioDelDiaErp {
  /** El nombre del horario del ERP (para mostrarlo como el turno). */
  nombre: string;
  /** Sin bloques = ese dia no trabaja. */
  bloques: Bloque[];
  /** El banco de horas que cambio las horas del dia, si hubo. */
  banco: string | null;
}

export interface IndiceAjustesErp {
  readonly ajustes: AjustesErp;
  /**
   * El horario de una persona un dia segun el ERP, o null si el ERP no manda
   * ese dia (la persona no esta, no tiene tramos, o el dia es anterior a su
   * primer tramo): ahi vale la cadena de la app, como siempre.
   */
  horario(empleado: string | null, f: string): HorarioDelDiaErp | null;
  exento(empleado: string | null, f: string): boolean;
  /** El feriado de ese dia para la persona: los de toda la empresa y los de su unidad. */
  feriado(empleado: string | null, f: string): FeriadoAjusteErp | null;
  tolerancia(f: string): ToleranciaErp | null;
  reglas(f: string): ReglasErp | null;
  persona(empleado: string | null): PersonaErp | null;
}

export function indiceAjustesErp(ajustes: AjustesErp): IndiceAjustesErp {
  const horarios = new Map(ajustes.horarios.map((h) => [h.id, h]));
  const personas = new Map(ajustes.personas.map((p) => [p.empleado, p]));
  const feriadosPorFecha = new Map<string, FeriadoAjusteErp[]>();
  for (const f of ajustes.feriados) feriadosPorFecha.set(f.fecha, [...(feriadosPorFecha.get(f.fecha) ?? []), f]);
  const persona = (empleado: string | null): PersonaErp | null => (empleado ? (personas.get(empleado) ?? null) : null);

  return {
    ajustes,
    persona,
    horario(empleado, f) {
      const p = persona(empleado);
      const primero = p?.tramos[0];
      if (!p || !primero || f < primero.desde) return null;
      // Si dos tramos cubren el dia, manda el que empezo ultimo.
      const tramo = [...p.tramos].reverse().find((t) => dentro(t, f));
      const horario = tramo ? horarios.get(tramo.horario) : undefined;
      if (!horario) return { nombre: 'Sin horario', bloques: [], banco: null };
      const delDia = horario.dias[diaLunes0(f)] ?? [];
      // El banco de horas cambia las horas de un dia que se trabaja: no convierte un descanso en dia de trabajo.
      const banco =
        delDia.length > 0
          ? [...p.banco]
              .sort((a, b) => b.desde.localeCompare(a.desde))
              .find((b) => !b.anulado && dentro(b, f) && b.diasSemana.includes(diaLunes0(f)))
          : undefined;
      return { nombre: horario.nombre, bloques: banco ? banco.bloques : delDia, banco: banco?.id ?? null };
    },
    exento(empleado, f) {
      return persona(empleado)?.exento.some((t) => dentro(t, f)) ?? false;
    },
    feriado(empleado, f) {
      const delDia = feriadosPorFecha.get(f);
      if (!delDia) return null;
      const unidad = persona(empleado)?.unidad ?? null;
      return delDia.find((x) => x.unidades.length === 0) ?? delDia.find((x) => unidad !== null && x.unidades.includes(unidad)) ?? null;
    },
    tolerancia: (f) => vigente(ajustes.tolerancias, f),
    reglas: (f) => vigente(ajustes.reglas, f),
  };
}

/** Las reglas de descuento del ERP en la forma que usa `sancionesDelMes`. */
export function reglasSancionDeErp(r: ReglasErp): ReglasSancion {
  return {
    escalaAtrasos: r.escalaAtrasos.map((t) => ({ hasta: t.hasta ?? Number.POSITIVE_INFINITY, dias: t.dias })),
    minutosInasistencia: r.minutosInasistencia,
    sancionMedioDia: r.sancionMedioDia,
    sancionDia: r.sancionDia,
  };
}
