/**
 * Sueldo, aportes y otros datos de la ficha del ERP, ordenados para la app
 * (ADR-053). Los calcula igual que la app propia del ERP
 * (`gemmatex_inventory.worker_details.totals`): la base es salario basico +
 * bono de antiguedad; cada aporte habilitado es base x porcentaje, redondeado
 * al centavo. Son datos de referencia del ERP, no la planilla.
 */

export interface AporteErp {
  clave: string;
  nombre: string;
  /** Del trabajador (se descuenta) o del empleador. */
  de: 'trabajador' | 'empleador';
  porcentaje: number;
  aplica: boolean;
  monto: number;
}

export interface PlanillaErp {
  salarioBasico: number;
  bonoAntiguedad: number;
  /** Salario basico + bono. */
  totalGanado: number;
  aportes: AporteErp[];
  descuentosTrabajador: number;
  aportesEmpleador: number;
  /** Total ganado menos los aportes del trabajador. */
  liquidoReferencial: number;
}

/** Los aportes de la ficha del ERP, con sus porcentajes por defecto (Bolivia). */
export const APORTES_ERP: Array<{ clave: string; nombre: string; de: 'trabajador' | 'empleador'; porDefecto: number }> = [
  { clave: 'solidarity', nombre: 'Aporte solidario laboral', de: 'trabajador', porDefecto: 0.5 },
  { clave: 'labor', nombre: 'Aportes laborales (AFP)', de: 'trabajador', porDefecto: 12.21 },
  { clave: 'health', nombre: 'Caja de salud', de: 'empleador', porDefecto: 10 },
  { clave: 'housing', nombre: 'Pro-Vivienda', de: 'empleador', porDefecto: 2 },
  { clave: 'employer_solidarity', nombre: 'Fondo solidario patronal', de: 'empleador', porDefecto: 3 },
  { clave: 'risk', nombre: 'Riesgos profesionales', de: 'empleador', porDefecto: 1.71 },
];

const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const centavos = (bs: number) => Math.round(bs * 100 + 1e-9);

/** La planilla de referencia de un empleado del ERP (sus campos `custom_gx_*`). */
export function planillaDesdeErp(e: Record<string, unknown>): PlanillaErp {
  const salarioBasico = numero(e['custom_gx_basic_salary']);
  const bonoAntiguedad = numero(e['custom_gx_seniority_bonus']);
  const base = centavos(salarioBasico) + centavos(bonoAntiguedad);
  const aportes = APORTES_ERP.map((a) => {
    const crudo = e[`custom_gx_${a.clave}_rate`];
    const porcentaje = crudo === null || crudo === undefined || crudo === '' ? a.porDefecto : numero(crudo);
    const aplica = String(e[`custom_gx_${a.clave}_enabled`] ?? '0') === '1' || e[`custom_gx_${a.clave}_enabled`] === true;
    const monto = aplica ? Math.round((base * porcentaje) / 100 + 1e-9) / 100 : 0;
    return { clave: a.clave, nombre: a.nombre, de: a.de, porcentaje, aplica, monto };
  });
  const suma = (de: 'trabajador' | 'empleador') => centavos(aportes.filter((a) => a.de === de).reduce((s, a) => s + a.monto, 0));
  const descuentos = suma('trabajador');
  return {
    salarioBasico,
    bonoAntiguedad,
    totalGanado: base / 100,
    aportes,
    descuentosTrabajador: descuentos / 100,
    aportesEmpleador: suma('empleador') / 100,
    liquidoReferencial: (base - descuentos) / 100,
  };
}

/** El resto de la ficha del ERP que sirve en la app, en palabras. */
export interface OtrosDatosErp {
  estado: string;
  area: string | null;
  sucursalPrincipal: string | null;
  puedeVender: boolean;
  realizaCobranza: boolean;
  telefonos: string[];
  sip: string | null;
  fichaPendiente: boolean;
  observacionesDeCarga: string | null;
  notasKardex: string | null;
  baja: { motivo: string | null; fecha: string | null; notas: string | null } | null;
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * El kardex del ERP (FORM_RRHH_007 de la app propia) se guarda como JSON:
 * garante, emergencia, referencia, historiales, requisitos y observaciones.
 * Aca solo sus observaciones; si no es JSON, el texto tal cual.
 */
function notasDelKardex(v: unknown): string | null {
  const t = texto(v);
  if (!t) return null;
  try {
    const j = JSON.parse(t) as { notes?: unknown };
    return typeof j === 'object' && j !== null ? texto(j.notes) : t;
  } catch {
    return t;
  }
}
const si = (v: unknown) => v === 1 || v === true || v === '1';

const ESTADO: Record<string, string> = { Active: 'Activo', Inactive: 'Inactivo', Suspended: 'Suspendido', Left: 'Dado de baja' };

export function otrosDatosErp(e: Record<string, unknown>): OtrosDatosErp {
  const estado = typeof e['status'] === 'string' ? (ESTADO[e['status']] ?? e['status']) : 'Sin estado';
  const deBaja = e['status'] === 'Left' || !!texto(e['custom_gx_termination_reason']);
  return {
    estado,
    area: texto(e['custom_gx_area']),
    sucursalPrincipal: texto(e['custom_gx_main_warehouse']),
    puedeVender: si(e['custom_gx_can_sell']),
    realizaCobranza: si(e['custom_gx_can_collect']),
    telefonos: [texto(e['custom_gx_phone_2']), texto(e['custom_gx_phone_3'])].filter((t): t is string => !!t),
    sip: texto(e['custom_gx_sip']),
    fichaPendiente: si(e['custom_gx_worker_pending']),
    observacionesDeCarga: texto(e['custom_gx_worker_review']),
    notasKardex: notasDelKardex(e['custom_gx_kardex']),
    baja: deBaja
      ? {
          motivo: texto(e['custom_gx_termination_reason']),
          fecha: texto(e['relieving_date']),
          notas: texto(e['custom_gx_termination_notes']),
        }
      : null,
  };
}
