/**
 * Sueldo y aportes de la ficha del ERP (ADR-053, ADR-055): se leen al
 * momento y no se guardan; los ve la persona y el admin. Se calculan igual
 * que la app propia del ERP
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
