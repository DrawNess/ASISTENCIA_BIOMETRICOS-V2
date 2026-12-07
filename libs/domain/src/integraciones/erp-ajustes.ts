import type { Bloque } from '../motor/tipos';
import type { ReglasSancion } from '../planilla/sanciones';
import type { ReglasHorasExtra } from '../horas-extra/horas-extra';
import type { ReglasFinanzas } from '../adelantos/adelantos';
import { leerPermisosApp, type PermisosAppErp } from './permisos-app';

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
  /** Su area en el organigrama del ERP (los mismos nombres de la app). Solo desde ADR-117. */
  area?: string | null;
  tramos: TramoHorarioErp[];
  /** Personal de confianza: en estos tramos no tiene falta, atraso ni descuento. */
  exento: Array<{ desde: string; hasta: string | null }>;
  banco: BancoHorasErp[];
  /**
   * Para los prestamos (2026-12-07), solo mientras alguna version de las reglas lo pida:
   * la indemnizacion si el ERP la calcula (null: la estima la app) y la fecha de la
   * ultima sancion escrita confirmada (null: ninguna en la ventana).
   */
  prestamo?: { indemnizacionBs: number | null; sancion: string | null };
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

/**
 * Una version fechada de un juego de reglas de las solicitudes (ADR-117).
 * `reglas` trae solo lo que el ERP mando: lo que falte lo pone la app con su
 * valor de fabrica. `sinAplicar` es lo que el ERP manda y la app no usa todavia.
 */
export interface VersionReglasErp<T> {
  /** null = rige hacia atras. */
  desde: string | null;
  reglas: T;
  sinAplicar: Record<string, unknown>;
}

export interface ReglasVacacionesErp {
  diasHabiles?: 'horario' | 'lunes_viernes';
  permitirAdelanto?: boolean;
  alertaGestiones?: number;
  cruceAlCumplir?: boolean;
  diasAnticipacion?: number;
  /** Los dias de anticipacion son de calendario (2026-11-18); sin el campo, habiles como antes. */
  anticipacionCorridos?: boolean;
}

/** Como `ReglasFinanzas`, pero los bloqueados vienen con el id del empleado en el ERP. */
export interface ReglasFinanzasErp {
  activas?: boolean;
  anticipo?: Partial<ReglasFinanzas['anticipo']>;
  prestamo?: Partial<ReglasFinanzas['prestamo']>;
  mensajeBloqueo?: string;
  bloqueados?: Array<{ empleado: string; motivo: string }>;
}

export interface ReglasHorasExtraErp extends Partial<ReglasHorasExtra> {
  /** La planilla del ERP rechaza el envio entero si una persona pasa de estas horas en el mes. null = sin tope. */
  maxHorasMes?: number | null;
}

export interface ReglasSolicitudesErp {
  vacaciones: Array<VersionReglasErp<ReglasVacacionesErp>>;
  finanzas: Array<VersionReglasErp<ReglasFinanzasErp>>;
  horasExtra: Array<VersionReglasErp<ReglasHorasExtraErp>>;
}

export type CategoriaDocumentoErp = 'reglamento' | 'politica' | 'procedimiento' | 'manual' | 'formulario' | 'otro';
export type RolAudienciaErp = 'trabajador' | 'jefe_area' | 'rrhh' | 'admin';

/** Un documento de la empresa publicado desde el ERP para la app (ADR-117). El archivo se pide aparte. */
export interface DocumentoErp {
  id: string;
  codigo: string | null;
  titulo: string;
  descripcion: string | null;
  categoria: CategoriaDocumentoErp;
  version: string | null;
  emitido: string | null;
  orden: number;
  /** Dejo de estar vigente o publicado: no se muestra, pero la app lo conserva. */
  archivado: boolean;
  /** Vacio = toda la empresa; varias condiciones se combinan con Y. */
  audiencia: { roles: RolAudienciaErp[]; cargos: string[]; unidades: string[]; areas: string[] };
  archivo: { nombre: string; tamano: number; sha256: string; mime: string } | null;
  modificado: string | null;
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
  /**
   * Las reglas de vacaciones, anticipos y prestamos, y horas extra (ADR-117).
   * null o ausente = este ERP no las manda: rigen las de la app. Dentro, un
   * juego con la lista vacia tambien sigue en la app.
   */
  reglasSolicitudes?: ReglasSolicitudesErp | null;
  /** La biblioteca de documentos (ADR-117). null o ausente = este ERP no la manda: rige la de la app. */
  documentos?: DocumentoErp[] | null;
  /**
   * Que puede hacer cada rol y cada persona en la app (ADR-119), solo lo que
   * difiere de fabrica. null o ausente = este ERP no los define: rigen los de la app.
   */
  permisosApp?: PermisosAppErp | null;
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

function booleano(v: unknown, donde: string): boolean {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  throw new Invalido(`${donde}: se esperaba si o no (${String(v)})`);
}
function numeroEn(v: unknown, donde: string, min: number, max: number, entero = false): number {
  const n = numero(v, donde, min);
  if (n > max || (entero && !Number.isInteger(n))) throw new Invalido(`${donde}: fuera de rango (${String(v)})`);
  return n;
}
const numeroONulo = (v: unknown, donde: string, min: number, max: number): number | null =>
  v === null || v === undefined || v === '' ? null : numeroEn(v, donde, min, max);
/** `employees[].loan` (2026-12-07): la indemnizacion del ERP (null: la estima la app) y la ultima sancion escrita. */
function prestamoDe(v: unknown, donde: string): { indemnizacionBs: number | null; sancion: string | null } {
  const o = objeto(v, donde);
  const sancion = o.sanction == null ? null : fecha(objeto(o.sanction, `${donde}.sanction`).date, `${donde}.sanction.date`);
  return { indemnizacionBs: numeroONulo(o.indemnity_bs, `${donde}.indemnity_bs`, 0, 100_000_000), sancion };
}
/** Deja pasar solo los campos que vinieron: lo que falta lo completa la app con su valor de fabrica. */
function campos<T extends object>(o: Record<string, unknown>, lectores: { [K in keyof T]-?: (v: unknown) => T[K] }): T {
  const r: Partial<T> = {};
  for (const k of Object.keys(lectores) as Array<keyof T & string>) {
    if (o[k] !== undefined) r[k] = lectores[k](o[k]);
  }
  return r as T;
}
const resto = (o: Record<string, unknown>, conocidas: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !conocidas.includes(k)));

function versiones<T>(v: unknown, donde: string, leer: (o: Record<string, unknown>, d: string) => { reglas: T; conocidas: string[] }): Array<VersionReglasErp<T>> {
  return lista(v, donde)
    .map((x, i) => {
      const o = objeto(x, `${donde}[${i}]`);
      const { reglas, conocidas } = leer(o, `${donde}[${i}]`);
      return { desde: fechaONula(o.from, `${donde}[${i}].from`), reglas, sinAplicar: resto(o, ['from', ...conocidas]) };
    })
    .sort(porDesde);
}

function leerReglasSolicitudes(v: unknown): ReglasSolicitudesErp | null {
  if (v === undefined || v === null) return null;
  const m = objeto(v, 'request_rules');
  const vacaciones = versiones<ReglasVacacionesErp>(m.vacation, 'request_rules.vacation', (o, d) => ({
    conocidas: ['diasHabiles', 'permitirAdelanto', 'alertaGestiones', 'cruceAlCumplir', 'diasAnticipacion', 'anticipacionCorridos'],
    reglas: campos<ReglasVacacionesErp>(o, {
      diasHabiles: (x) => {
        if (x !== 'horario' && x !== 'lunes_viernes') throw new Invalido(`${d}.diasHabiles: valor desconocido (${String(x)})`);
        return x;
      },
      permitirAdelanto: (x) => booleano(x, `${d}.permitirAdelanto`),
      alertaGestiones: (x) => numeroEn(x, `${d}.alertaGestiones`, 1, 10, true),
      cruceAlCumplir: (x) => booleano(x, `${d}.cruceAlCumplir`),
      diasAnticipacion: (x) => numeroEn(x, `${d}.diasAnticipacion`, 0, 30, true),
      anticipacionCorridos: (x) => booleano(x, `${d}.anticipacionCorridos`),
    }),
  }));
  const finanzas = versiones<ReglasFinanzasErp>(m.advance_and_loan, 'request_rules.advance_and_loan', (o, d) => ({
    conocidas: ['activas', 'anticipo', 'prestamo', 'mensajeBloqueo', 'bloqueados'],
    reglas: campos<ReglasFinanzasErp>(o, {
      activas: (x) => booleano(x, `${d}.activas`),
      anticipo: (x) =>
        campos<Partial<ReglasFinanzas['anticipo']>>(objeto(x, `${d}.anticipo`), {
          abierto: (y) => booleano(y, `${d}.anticipo.abierto`),
          diaDesde: (y) => numeroEn(y, `${d}.anticipo.diaDesde`, 1, 31, true),
          diaHasta: (y) => numeroEn(y, `${d}.anticipo.diaHasta`, 1, 31, true),
          porMes: (y) => numeroEn(y, `${d}.anticipo.porMes`, 1, 10, true),
          antiguedadDias: (y) => numeroEn(y, `${d}.anticipo.antiguedadDias`, 0, 3650, true),
          pctSueldo: (y) => numeroONulo(y, `${d}.anticipo.pctSueldo`, 1, 100),
          topeBs: (y) => numeroONulo(y, `${d}.anticipo.topeBs`, 0, 1_000_000),
        }),
      prestamo: (x) =>
        campos<Partial<ReglasFinanzas['prestamo']>>(objeto(x, `${d}.prestamo`), {
          abierto: (y) => booleano(y, `${d}.prestamo.abierto`),
          cuotasMaximas: (y) => numeroEn(y, `${d}.prestamo.cuotasMaximas`, 1, 36, true),
          antiguedadDias: (y) => numeroEn(y, `${d}.prestamo.antiguedadDias`, 0, 3650, true),
          cuotaPctSueldo: (y) => numeroONulo(y, `${d}.prestamo.cuotaPctSueldo`, 1, 100),
          maxBs: (y) => numeroONulo(y, `${d}.prestamo.maxBs`, 0, 1_000_000),
          unoActivo: (y) => booleano(y, `${d}.prestamo.unoActivo`),
          topeIndemnizacion: (y) => booleano(y, `${d}.prestamo.topeIndemnizacion`),
          sinSancionMeses: (y) => (y === null || y === undefined || y === '' ? null : numeroEn(y, `${d}.prestamo.sinSancionMeses`, 1, 60, true)),
        }),
      mensajeBloqueo: (x) => (typeof x === 'string' ? x.trim().slice(0, 300) : ''),
      bloqueados: (x) =>
        lista(x, `${d}.bloqueados`).map((b, j) => {
          const y = objeto(b, `${d}.bloqueados[${j}]`);
          return { empleado: texto(y.employee, `${d}.bloqueados[${j}].employee`), motivo: (textoONulo(y.motivo) ?? '').slice(0, 200) };
        }),
    }),
  }));
  const horasExtra = versiones<ReglasHorasExtraErp>(m.overtime, 'request_rules.overtime', (o, d) => ({
    conocidas: ['diasMes', 'horasDia', 'recargoExtra', 'recargoDescanso', 'topeDiaHoras', 'topeAplicaFestivos', 'topeAplicaSabado', 'minimoMin', 'redondeoMin', 'plazoDias', 'soloDespuesSalida', 'aprobacionJefe', 'max_month_hours'],
    reglas: {
      ...campos<Partial<ReglasHorasExtra>>(o, {
        diasMes: (x) => numeroEn(x, `${d}.diasMes`, 1, 31, true),
        horasDia: (x) => numeroEn(x, `${d}.horasDia`, 1, 24),
        recargoExtra: (x) => numeroEn(x, `${d}.recargoExtra`, 0, 300),
        recargoDescanso: (x) => numeroEn(x, `${d}.recargoDescanso`, 0, 300),
        topeDiaHoras: (x) => numeroEn(x, `${d}.topeDiaHoras`, 0, 16),
        topeAplicaFestivos: (x) => booleano(x, `${d}.topeAplicaFestivos`),
        topeAplicaSabado: (x) => booleano(x, `${d}.topeAplicaSabado`),
        minimoMin: (x) => numeroEn(x, `${d}.minimoMin`, 0, 240, true),
        redondeoMin: (x) => numeroEn(x, `${d}.redondeoMin`, 0, 60, true),
        plazoDias: (x) => numeroEn(x, `${d}.plazoDias`, 0, 365, true),
        soloDespuesSalida: (x) => booleano(x, `${d}.soloDespuesSalida`),
        aprobacionJefe: (x) => booleano(x, `${d}.aprobacionJefe`),
      }),
      ...(o.max_month_hours !== undefined ? { maxHorasMes: numeroONulo(o.max_month_hours, `${d}.max_month_hours`, 1, 744) } : {}),
    },
  }));
  return { vacaciones, finanzas, horasExtra };
}

const sinTildes = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const CATEGORIAS: CategoriaDocumentoErp[] = ['reglamento', 'politica', 'procedimiento', 'manual', 'formulario', 'otro'];
const ROLES: RolAudienciaErp[] = ['trabajador', 'jefe_area', 'rrhh', 'admin'];
const SHA256 = /^[0-9a-f]{64}$/;

function leerPermisos(v: unknown): PermisosAppErp | null {
  const r = leerPermisosApp(v, ROLES);
  if (!r.ok) throw new Invalido(r.error);
  return r.permisos;
}

function leerDocumentos(v: unknown): DocumentoErp[] | null {
  if (v === undefined || v === null) return null;
  const docs = lista(v, 'documents').map((x, i): DocumentoErp => {
    const o = objeto(x, `documents[${i}]`);
    const id = texto(o.id, `documents[${i}].id`);
    const d = `documents ${id}`;
    const categoria = CATEGORIAS.find((c) => c === sinTildes(typeof o.category === 'string' ? o.category : '')) ?? 'otro';
    const a = o.audience === undefined || o.audience === null ? {} : objeto(o.audience, `${d}.audience`);
    // Un rol que la app no conoce no se descarta: descartarlo abriria el documento a mas gente.
    const roles = lista(a.roles, `${d}.audience.roles`).map((r) => {
      const rol = ROLES.find((k) => k === r);
      if (!rol) throw new Invalido(`${d}: rol desconocido en la audiencia (${String(r)})`);
      return rol;
    });
    const textos = (l: unknown, cual: string): string[] => lista(l, `${d}.audience.${cual}`).map((t) => texto(t, `${d}.audience.${cual}`));
    const archivado = o.archived === true || o.archived === 1;
    let archivo: DocumentoErp['archivo'] = null;
    if (o.file !== undefined && o.file !== null) {
      const f = objeto(o.file, `${d}.file`);
      const sha256 = typeof f.sha256 === 'string' ? f.sha256.trim().toLowerCase() : '';
      if (!SHA256.test(sha256)) throw new Invalido(`${d}: el archivo no trae su sha256`);
      archivo = { nombre: textoONulo(f.name) ?? `${id}.pdf`, tamano: numero(f.size, `${d}.file.size`, 1), sha256, mime: textoONulo(f.mime) ?? 'application/pdf' };
    }
    if (!archivado && !archivo) throw new Invalido(`${d}: esta publicado y no trae archivo`);
    return {
      id,
      codigo: textoONulo(o.code),
      titulo: texto(o.title, `${d}.title`).slice(0, 160),
      descripcion: textoONulo(o.description)?.slice(0, 600) ?? null,
      categoria,
      version: textoONulo(o.version),
      emitido: fechaONula(o.issued, `${d}.issued`),
      orden: o.order === undefined || o.order === null ? 0 : Math.min(999, Math.round(numero(o.order, `${d}.order`))),
      archivado,
      audiencia: { roles, cargos: textos(a.designations, 'designations'), unidades: textos(a.units, 'units'), areas: textos(a.areas, 'areas') },
      archivo,
      modificado: textoONulo(o.modified),
    };
  });
  if (new Set(docs.map((x) => x.id)).size !== docs.length) throw new Invalido('documents: hay un id repetido');
  return docs;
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
        area: textoONulo(o.area),
        tramos,
        exento,
        banco,
        ...(o.loan != null ? { prestamo: prestamoDe(o.loan, `${empleado}.loan`) } : {}),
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
        reglasSolicitudes: leerReglasSolicitudes(m.request_rules),
        documentos: leerDocumentos(m.documents),
        permisosApp: leerPermisos(m.app_permissions),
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
  /** Las reglas de las solicitudes que rigen ese dia segun el ERP; null = ese juego lo decide la app (ADR-117). */
  reglasVacaciones(f: string): VersionReglasErp<ReglasVacacionesErp> | null;
  reglasFinanzas(f: string): VersionReglasErp<ReglasFinanzasErp> | null;
  reglasHorasExtra(f: string): VersionReglasErp<ReglasHorasExtraErp> | null;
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
    // Antes de la primera version con fecha, null: ese dia todavia rigen las reglas de la app.
    reglasVacaciones: (f) => vigente(ajustes.reglasSolicitudes?.vacaciones ?? [], f),
    reglasFinanzas: (f) => vigente(ajustes.reglasSolicitudes?.finanzas ?? [], f),
    reglasHorasExtra: (f) => vigente(ajustes.reglasSolicitudes?.horasExtra ?? [], f),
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
