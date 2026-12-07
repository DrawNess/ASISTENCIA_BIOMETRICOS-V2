/**
 * Finiquito estimado (fase 7, ADR-058): lo que la empresa le tendria que
 * pagar a una persona si renuncia hoy. Es la base del tope de adelantos y
 * prestamos: lo que una persona debe nunca pasa de esto, asi la deuda se
 * descuenta del finiquito y la empresa no pierde.
 *
 * El peor caso para la empresa es la renuncia: el desahucio (3 sueldos) solo
 * va en un despido y no entra. Base legal (Bolivia), A VALIDAR POR
 * CONTABILIDAD antes de usarlo:
 * - indemnizacion: un sueldo por anio, los meses en doceavos y los dias en
 *   360 avos; desde los 90 dias de trabajo, tambien en retiro voluntario;
 * - aguinaldo: duodecimas del anio, si trabajo mas de 3 meses en el anio;
 * - vacaciones: las que le corresponden y no tomo, mas las duodecimas de la
 *   gestion en curso (las calcula la app, ADR-022), al haber diario;
 * - sueldo del mes ya trabajado, menos los aportes del trabajador.
 * "Sueldo" es el total ganado (basico + bono de antiguedad): el promedio de
 * las 3 ultimas boletas del ERP o, mientras no haya 3, el actual
 * (`sueldoBase`, en adelantos).
 */
import { antiguedad } from '../kardex/kardex';

export interface ReglasFiniquito {
  /** Desde cuantos dias de trabajo hay indemnizacion. */
  diasMinIndemnizacion: number;
  /** Mas de cuantos meses en el anio para tener aguinaldo. */
  mesesMinAguinaldo: number;
  /** Cuantos sueldos como maximo de deuda (adelantos + prestamos). */
  topeSueldos: number;
  /** Dias del mes comercial: el haber diario es el sueldo / 30. */
  diasMes: number;
}

export const REGLAS_FINIQUITO: ReglasFiniquito = {
  diasMinIndemnizacion: 90,
  mesesMinAguinaldo: 3,
  topeSueldos: 3,
  diasMes: 30,
};

export interface EntradaFiniquito {
  fechaIngreso: string | null;
  /** Fecha del calculo (YYYY-MM-DD, en la zona de la empresa). */
  hoy: string;
  /** Sueldo mensual: total ganado (basico + bono de antiguedad). */
  sueldo: number | null;
  /** De donde sale el sueldo: el promedio de 3 boletas o el actual (por defecto). */
  baseSueldo?: 'boletas' | 'actual';
  /** Aportes del trabajador, en %, para el sueldo del mes (AFP y solidario). */
  aportesTrabajador: number;
  /** Saldo de vacaciones de la app (dias; negativo si tomo de mas). */
  vacacionesPendientes: number;
  /** Duodecimas de la gestion en curso (dias). */
  vacacionesProporcional: number;
  reglas?: Partial<ReglasFiniquito>;
}

export type ClaveConceptoFiniquito = 'indemnizacion' | 'aguinaldo' | 'vacaciones' | 'sueldo_mes';

export interface ConceptoFiniquito {
  clave: ClaveConceptoFiniquito;
  nombre: string;
  /** Como se llego al monto, en palabras. */
  detalle: string;
  monto: number;
}

export type AvisoFiniquito =
  | 'sin_sueldo'
  | 'sueldo_actual'
  | 'sueldo_promedio'
  | 'sin_indemnizacion'
  | 'sin_aguinaldo'
  | 'vacaciones_de_mas';

export const AVISOS_FINIQUITO: Record<AvisoFiniquito, string> = {
  sin_sueldo: 'No hay sueldo cargado: los montos quedan en cero hasta que se cargue en el ERP',
  sueldo_actual: 'Usa el sueldo actual: el ERP todavía no tiene 3 boletas de pago para sacar el promedio',
  sueldo_promedio: 'Usa el promedio del total ganado de las 3 últimas boletas del ERP',
  sin_indemnizacion: 'Todavía no cumplió 90 días: no le corresponde indemnización',
  sin_aguinaldo: 'Trabajó 3 meses o menos este año: no le corresponde aguinaldo',
  vacaciones_de_mas: 'Tomó más vacaciones de las que le corresponden: se descuentan del finiquito',
};

export interface FiniquitoEstimado {
  fecha: string;
  fechaIngreso: string;
  /** Tiempo de servicio. */
  antiguedad: { anios: number; meses: number; dias: number; texto: string };
  sueldo: number;
  conceptos: ConceptoFiniquito[];
  total: number;
  /** El maximo que puede deber: el menor entre `topeSueldos` sueldos y el finiquito. */
  tope: number;
  /** El tope del prestamo con `topeIndemnizacion` (2026-12-07): el menor entre `topeSueldos` sueldos y la indemnizacion. */
  topeIndemnizacion: number;
  avisos: AvisoFiniquito[];
}

const centavos = (n: number) => Math.round(n * 100 + Number.EPSILON * Math.sign(n)) / 100;
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
const n2 = (x: number) => x.toLocaleString('es-BO', { maximumFractionDigits: 2 });
const plural = (x: number, uno: string, varios: string) => `${n2(x)} ${x === 1 ? uno : varios}`;

/** Sin fecha de ingreso no hay finiquito que calcular: null. */
export function finiquitoEstimado(e: EntradaFiniquito): FiniquitoEstimado | null {
  const r = { ...REGLAS_FINIQUITO, ...e.reglas };
  const tiempo = antiguedad(e.fechaIngreso, e.hoy);
  if (!e.fechaIngreso || !tiempo) return null;
  const avisos: AvisoFiniquito[] = [];
  const sueldo = e.sueldo && e.sueldo > 0 ? e.sueldo : 0;
  if (!sueldo) avisos.push('sin_sueldo');
  else avisos.push(e.baseSueldo === 'boletas' ? 'sueldo_promedio' : 'sueldo_actual');
  const diario = sueldo / r.diasMes;

  // Indemnizacion: un sueldo por anio; meses en doceavos y dias en 360 avos.
  const trabajados = diasEntre(e.fechaIngreso, e.hoy);
  const anios = tiempo.anios + tiempo.meses / 12 + tiempo.dias / 360;
  const conIndemnizacion = trabajados >= r.diasMinIndemnizacion;
  if (!conIndemnizacion) avisos.push('sin_indemnizacion');
  const indemnizacion: ConceptoFiniquito = {
    clave: 'indemnizacion',
    nombre: 'Indemnización',
    detalle: conIndemnizacion ? `${tiempo.texto} de servicio` : 'Menos de 90 días de trabajo',
    monto: conIndemnizacion ? centavos(sueldo * anios) : 0,
  };

  // Aguinaldo: duodecimas del anio, desde el 1 de enero o el ingreso.
  const inicioAnio = `${e.hoy.slice(0, 4)}-01-01`;
  const desde = e.fechaIngreso > inicioAnio ? e.fechaIngreso : inicioAnio;
  const enElAnio = antiguedad(desde, e.hoy) ?? { anios: 0, meses: 0, dias: 0, texto: '' };
  const mesesAnio = enElAnio.anios * 12 + enElAnio.meses + enElAnio.dias / 30;
  const conAguinaldo = mesesAnio > r.mesesMinAguinaldo;
  if (!conAguinaldo) avisos.push('sin_aguinaldo');
  const aguinaldo: ConceptoFiniquito = {
    clave: 'aguinaldo',
    nombre: 'Aguinaldo proporcional',
    detalle: `${plural(Math.round(mesesAnio * 100) / 100, 'mes', 'meses')} trabajados este año, en doceavos`,
    monto: conAguinaldo ? centavos((sueldo * Math.min(mesesAnio, 12)) / 12) : 0,
  };

  // Vacaciones: lo que le corresponde y no tomo, mas las duodecimas en curso.
  const diasVacacion = Math.round((e.vacacionesPendientes + e.vacacionesProporcional) * 100) / 100;
  if (e.vacacionesPendientes < 0) avisos.push('vacaciones_de_mas');
  const vacaciones: ConceptoFiniquito = {
    clave: 'vacaciones',
    nombre: 'Vacaciones',
    detalle: `${plural(e.vacacionesPendientes, 'día pendiente', 'días pendientes')} y ${plural(e.vacacionesProporcional, 'día', 'días')} de la gestión en curso`,
    monto: centavos(diario * diasVacacion),
  };

  // Sueldo del mes ya trabajado (desde el 1 o el ingreso), menos aportes del trabajador.
  const inicioMes = `${e.hoy.slice(0, 7)}-01`;
  const diasMes = Math.min(r.diasMes, diasEntre(e.fechaIngreso > inicioMes ? e.fechaIngreso : inicioMes, e.hoy) + 1);
  const sueldoMes: ConceptoFiniquito = {
    clave: 'sueldo_mes',
    nombre: 'Sueldo del mes',
    detalle: `${plural(diasMes, 'día trabajado', 'días trabajados')}, menos ${n2(e.aportesTrabajador)} % de aportes`,
    monto: centavos(diario * diasMes * (1 - e.aportesTrabajador / 100)),
  };

  const conceptos = [indemnizacion, aguinaldo, vacaciones, sueldoMes];
  const total = centavos(conceptos.reduce((s, c) => s + c.monto, 0));
  return {
    fecha: e.hoy,
    fechaIngreso: e.fechaIngreso,
    antiguedad: tiempo,
    sueldo,
    conceptos,
    total,
    tope: centavos(Math.min(r.topeSueldos * sueldo, Math.max(0, total))),
    topeIndemnizacion: centavos(Math.min(r.topeSueldos * sueldo, indemnizacion.monto)),
    avisos,
  };
}
