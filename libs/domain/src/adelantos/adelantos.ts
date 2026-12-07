/**
 * Adelantos de sueldo (fase 7b, ADR-059): cuanto puede pedir una persona y
 * cuanto debe. Lo que debe nunca pasa del tope del finiquito (ADR-058): el
 * menor entre 3 sueldos y lo que la empresa le pagaria si renuncia hoy. Asi,
 * si se va, la deuda se descuenta del finiquito y la empresa no pierde.
 */

export interface ReglasAdelanto {
  /** Desde cuantos dias de trabajo puede pedir (los mismos de la indemnizacion). */
  diasMinimos: number;
  /** Cuantas boletas se promedian para el sueldo base. */
  boletasPromedio: number;
  /** Un prestamo se paga en hasta tantas cuotas mensuales (ADR-062). */
  cuotasMaximas: number;
}

export const REGLAS_ADELANTO: ReglasAdelanto = { diasMinimos: 90, boletasPromedio: 3, cuotasMaximas: 12 };

export type EstadoAdelanto = 'solicitado' | 'aprobado' | 'pagado' | 'descontado' | 'rechazado' | 'cancelado' | 'anulado';

export const ESTADOS_ADELANTO: Record<EstadoAdelanto, string> = {
  solicitado: 'Pedido, espera a RR.HH.',
  aprobado: 'Aprobado, falta pagar',
  pagado: 'Pagado, falta descontar',
  descontado: 'Descontado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
  anulado: 'Anulado en el ERP',
};

/**
 * El estado en palabras, con lo que dijo el ERP mientras falta pagar (ADR-068).
 * Lo aprobado por RR.HH. va directo a Tesoreria (ADR-101): ya en el ERP, espera
 * su pago, salvo que Tesoreria lo observe o lo rechace. Sin ERP, el de siempre.
 */
export function estadoAdelantoTexto(estado: EstadoAdelanto, contabilidad?: string | null): string {
  if (estado === 'aprobado' && contabilidad === 'Observado') return 'Observado por Tesorería';
  if (estado === 'aprobado' && contabilidad) return 'Espera a Tesorería';
  if (estado === 'anulado' && contabilidad === 'Rechazado') return 'Rechazado por Tesorería';
  return ESTADOS_ADELANTO[estado];
}

/** Los que cuentan como deuda: ya aprobados y sin descontar del todo. */
export const ESTADOS_CON_DEUDA: readonly EstadoAdelanto[] = ['aprobado', 'pagado'];

const centavos = (n: number) => Math.round(n * 100 + Number.EPSILON * Math.sign(n)) / 100;
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
const sumarDias = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/**
 * El sueldo base del tope y del finiquito: el promedio de las ultimas 3
 * boletas (lo que usa la ley para el finiquito). Mientras el ERP no tenga 3
 * boletas, el sueldo actual. `boletas`: total ganado de cada una, de la mas
 * nueva a la mas vieja.
 */
export function sueldoBase(
  boletas: readonly number[],
  actual: number | null,
  n = REGLAS_ADELANTO.boletasPromedio,
): { sueldo: number | null; base: 'boletas' | 'actual' } {
  const ultimas = boletas.filter((b) => b > 0).slice(0, n);
  if (ultimas.length >= n) return { sueldo: centavos(ultimas.reduce((s, b) => s + b, 0) / n), base: 'boletas' };
  return { sueldo: actual && actual > 0 ? actual : null, base: 'actual' };
}

export interface AdelantoParaDeuda {
  estado: EstadoAdelanto;
  monto: number;
  /** Lo ya descontado del sueldo o devuelto. */
  devuelto: number;
}

/**
 * Lo que debe (aprobado o pagado, menos lo ya descontado) y lo que esta en
 * tramite (pedido, todavia sin aprobar). Las dos cosas cuentan para el tope:
 * si no, dos pedidos a la vez podrian pasarlo.
 */
export function deudaAdelantos(lista: readonly AdelantoParaDeuda[]): { debe: number; enTramite: number } {
  let debe = 0;
  let enTramite = 0;
  for (const a of lista) {
    if (ESTADOS_CON_DEUDA.includes(a.estado)) debe += Math.max(0, a.monto - a.devuelto);
    else if (a.estado === 'solicitado') enTramite += a.monto;
  }
  return { debe: centavos(debe), enTramite: centavos(enTramite) };
}

export type MotivoSinAdelanto = 'sin_ingreso' | 'antiguedad' | 'sin_sueldo' | 'sin_saldo';

export const MOTIVOS_SIN_ADELANTO: Record<MotivoSinAdelanto, string> = {
  sin_ingreso: 'Tu ficha no tiene fecha de ingreso: la tiene que cargar RR.HH.',
  antiguedad: 'Se puede pedir desde los 90 días de trabajo',
  sin_sueldo: 'No hay sueldo cargado en el ERP: lo tiene que cargar RR.HH.',
  sin_saldo: 'Ya llegaste al tope: lo que debes y lo que pediste suman lo máximo que se puede deber',
};

export interface EntradaLimite {
  fechaIngreso: string | null;
  hoy: string;
  sueldo: number;
  /** El tope del finiquito estimado (ADR-058). */
  tope: number;
  debe: number;
  enTramite: number;
  reglas?: Partial<ReglasAdelanto>;
}

export interface LimiteAdelanto {
  tope: number;
  debe: number;
  enTramite: number;
  /** Lo que todavia puede pedir: el tope menos lo que debe y lo que esta en tramite. */
  disponible: number;
  puede: boolean;
  motivo: MotivoSinAdelanto | null;
  /** Con poca antiguedad: desde que dia puede pedir. */
  desde: string | null;
}

export function limiteAdelanto(e: EntradaLimite): LimiteAdelanto {
  const r = { ...REGLAS_ADELANTO, ...e.reglas };
  const disponible = Math.max(0, centavos(e.tope - e.debe - e.enTramite));
  const base = { tope: e.tope, debe: e.debe, enTramite: e.enTramite, disponible, desde: null };
  if (!e.fechaIngreso) return { ...base, disponible: 0, puede: false, motivo: 'sin_ingreso' };
  if (diasEntre(e.fechaIngreso, e.hoy) < r.diasMinimos) {
    return { ...base, disponible: 0, puede: false, motivo: 'antiguedad', desde: sumarDias(e.fechaIngreso, r.diasMinimos) };
  }
  if (!(e.sueldo > 0)) return { ...base, disponible: 0, puede: false, motivo: 'sin_sueldo' };
  if (disponible <= 0) return { ...base, puede: false, motivo: 'sin_saldo' };
  return { ...base, puede: true, motivo: null };
}

/** Un pedido entra si no pasa lo disponible (al centavo). */
export function dentroDelLimite(monto: number, limite: Pick<LimiteAdelanto, 'puede' | 'disponible'>): boolean {
  return limite.puede && monto > 0 && centavos(monto) <= limite.disponible;
}

/**
 * Prestamos (ADR-062): un adelanto que se descuenta en cuotas mensuales
 * iguales, al centavo. La ultima se lleva lo que sobre del redondeo.
 */
export function planDeCuotas(monto: number, cuotas: number): { cuota: number; ultima: number } {
  const n = Math.max(1, Math.floor(cuotas));
  const cuota = centavos(monto / n);
  return { cuota, ultima: centavos(monto - cuota * (n - 1)) };
}

export interface CuotaDelMes {
  /** Lo que se descuenta este mes (0 si ya no queda nada). */
  monto: number;
  /** Que cuota es: 1, 2... */
  numero: number;
}

/**
 * La cuota de este mes: un adelanto de una cuota se descuenta entero; un
 * prestamo, su cuota, y la ultima lo que falte. `programado` es lo ya mandado
 * a la planilla en otros meses y `meses` en cuantos; `devuelto`, lo que el
 * ERP ya da por devuelto (cuenta lo que sea mayor, para no descontar de mas).
 */
export function cuotaDelMes(p: { monto: number; cuotas: number; programado: number; meses: number; devuelto: number }): CuotaDelMes {
  const queda = centavos(p.monto - Math.max(p.programado, p.devuelto));
  const numero = p.meses + 1;
  if (queda <= 0) return { monto: 0, numero };
  if (p.cuotas <= 1) return { monto: queda, numero: 1 };
  const { cuota } = planDeCuotas(p.monto, p.cuotas);
  return { monto: numero >= p.cuotas ? queda : Math.min(cuota, queda), numero };
}

// ---------------------------------------------------------------- reglas de RR.HH. (ADR-074)

/**
 * Las reglas que RR.HH. configura para anticipos y prestamos (ADR-074). Se
 * suman al tope del finiquito (ADR-059), no lo reemplazan. `activas` apagado
 * deja todo como siempre: la pantalla existe pero no manda.
 */
export interface ReglasFinanzas {
  activas: boolean;
  anticipo: {
    abierto: boolean;
    /** Dias del mes en que se puede pedir (1..31, ambos incluidos). */
    diaDesde: number;
    diaHasta: number;
    /** Cuantos anticipos por mes (los cancelados y rechazados no cuentan). */
    porMes: number;
    antiguedadDias: number;
    /** Maximo como % del sueldo, y tope en Bs; null = sin ese limite. */
    pctSueldo: number | null;
    topeBs: number | null;
  };
  prestamo: {
    abierto: boolean;
    cuotasMaximas: number;
    antiguedadDias: number;
    /** La cuota mensual no pasa este % del sueldo; null = sin limite. */
    cuotaPctSueldo: number | null;
    maxBs: number | null;
    /** No se puede pedir otro hasta terminar de pagar el que esta en curso. */
    unoActivo: boolean;
    /**
     * El tope del prestamo es la indemnizacion por tiempo de servicio (el menor entre
     * 3 sueldos y la indemnizacion), no el finiquito entero (2026-12-07). El anticipo no cambia.
     */
    topeIndemnizacion: boolean;
    /** Sin sancion escrita en estos meses (la fecha la publica el ERP); null = no se revisa (2026-12-07). */
    sinSancionMeses: number | null;
  };
  /** Lo que ve la persona cuando un tipo esta cerrado. */
  mensajeBloqueo: string;
  /** Personas que no pueden pedir, con el motivo (p. ej. en periodo de prueba). */
  bloqueados: Array<{ empleadoId: number; motivo: string }>;
}

export const REGLAS_FINANZAS_POR_DEFECTO: ReglasFinanzas = {
  activas: false,
  anticipo: { abierto: true, diaDesde: 1, diaHasta: 31, porMes: 1, antiguedadDias: 90, pctSueldo: null, topeBs: null },
  prestamo: { abierto: true, cuotasMaximas: 12, antiguedadDias: 90, cuotaPctSueldo: null, maxBs: null, unoActivo: false, topeIndemnizacion: false, sinSancionMeses: null },
  mensajeBloqueo: '',
  bloqueados: [],
};

export interface EntradaElegibilidad {
  reglas: ReglasFinanzas;
  empleadoId: number;
  hoy: string;
  fechaIngreso: string | null;
  sueldo: number | null;
  /** Lo que deja el tope del finiquito (ADR-059). */
  disponibleFiniquito: number;
  /** Anticipos (de una cuota) pedidos este mes que no se cancelaron ni rechazaron. */
  anticiposDelMes: number;
  /** Hay un prestamo en curso (pedido, aprobado o pagado sin descontar del todo). */
  prestamoActivo: boolean;
  /** Lo que deja el tope de la indemnizacion (el menor entre 3 sueldos y la indemnizacion), para `topeIndemnizacion`. */
  disponibleIndemnizacion?: number;
  /** La fecha de la ultima sancion escrita que publica el ERP (AAAA-MM-DD), o null. */
  sancion?: string | null;
}

export interface ElegibilidadTipo {
  permitido: boolean;
  /** Por que no, en palabras para la persona. */
  motivo: string | null;
  /** Hasta cuanto puede pedir (el menor de los topes que apliquen). */
  maxBs: number;
}

export interface Elegibilidad {
  /** Si las reglas de RR.HH. estan mandando (si no, solo el tope del finiquito). */
  conReglas: boolean;
  anticipo: ElegibilidadTipo & { diaDesde: number; diaHasta: number };
  prestamo: ElegibilidadTipo & { cuotasMaximas: number; cuotaMaxBs: number | null; topeIndemnizacion: boolean };
}

const bsTexto = (n: number) => `Bs ${Math.round(n).toLocaleString('es-BO')}`;

/**
 * Que puede pedir una persona hoy segun las reglas de RR.HH. (ADR-074), ademas
 * del tope del finiquito. Con las reglas apagadas vale solo el tope.
 */
export function elegibilidadFinanzas(e: EntradaElegibilidad): Elegibilidad {
  const r = e.reglas;
  const dia = Number(e.hoy.slice(8, 10));
  const antiguedad = e.fechaIngreso ? diasEntre(e.fechaIngreso, e.hoy) : null;
  const bloqueo = r.bloqueados.find((b) => b.empleadoId === e.empleadoId);
  const base = { conReglas: r.activas };
  if (!r.activas) {
    return {
      ...base,
      anticipo: { permitido: e.disponibleFiniquito > 0, motivo: null, maxBs: e.disponibleFiniquito, diaDesde: 1, diaHasta: 31 },
      prestamo: { permitido: e.disponibleFiniquito > 0, motivo: null, maxBs: e.disponibleFiniquito, cuotasMaximas: REGLAS_ADELANTO.cuotasMaximas, cuotaMaxBs: null, topeIndemnizacion: false },
    };
  }
  const cerrado = (t: string) => r.mensajeBloqueo.trim() || `RR.HH. no está recibiendo solicitudes de ${t} por ahora.`;

  // Anticipo
  let a: ElegibilidadTipo = { permitido: true, motivo: null, maxBs: e.disponibleFiniquito };
  if (bloqueo) a = { ...a, permitido: false, motivo: bloqueo.motivo || 'RR.HH. no te habilitó por ahora.' };
  else if (!r.anticipo.abierto) a = { ...a, permitido: false, motivo: cerrado('anticipo') };
  else if (antiguedad !== null && antiguedad < r.anticipo.antiguedadDias) a = { ...a, permitido: false, motivo: `Se puede pedir desde los ${r.anticipo.antiguedadDias} días de trabajo: desde el ${fechaCorta(sumarDias(e.fechaIngreso!, r.anticipo.antiguedadDias))}.` };
  else if (dia < r.anticipo.diaDesde || dia > r.anticipo.diaHasta) a = { ...a, permitido: false, motivo: `Puedes pedir anticipos del ${r.anticipo.diaDesde} al ${r.anticipo.diaHasta} de cada mes.` };
  else if (e.anticiposDelMes >= r.anticipo.porMes) a = { ...a, permitido: false, motivo: r.anticipo.porMes === 1 ? 'Ya pediste tu anticipo de este mes.' : `Ya pediste los ${r.anticipo.porMes} anticipos de este mes.` };
  const topesA = [e.disponibleFiniquito];
  if (r.anticipo.pctSueldo !== null && e.sueldo) topesA.push(centavos((e.sueldo * r.anticipo.pctSueldo) / 100));
  if (r.anticipo.topeBs !== null) topesA.push(r.anticipo.topeBs);
  a = { ...a, maxBs: Math.max(0, Math.min(...topesA)) };
  if (a.permitido && a.maxBs <= 0) a = { ...a, permitido: false, motivo: 'Con lo que ya debes y lo que pediste, pasas el tope.' };

  // Prestamo: con `topeIndemnizacion`, el tope es la indemnizacion y no el finiquito entero (2026-12-07).
  const disponibleP = r.prestamo.topeIndemnizacion ? (e.disponibleIndemnizacion ?? 0) : e.disponibleFiniquito;
  const sinSancionDesde = r.prestamo.sinSancionMeses && e.sancion ? mesesDespues(e.sancion, r.prestamo.sinSancionMeses) : null;
  let p: ElegibilidadTipo = { permitido: true, motivo: null, maxBs: disponibleP };
  if (bloqueo) p = { ...p, permitido: false, motivo: bloqueo.motivo || 'RR.HH. no te habilitó por ahora.' };
  else if (!r.prestamo.abierto) p = { ...p, permitido: false, motivo: cerrado('préstamo') };
  else if (antiguedad !== null && antiguedad < r.prestamo.antiguedadDias) p = { ...p, permitido: false, motivo: `Se puede pedir desde los ${r.prestamo.antiguedadDias} días de trabajo: desde el ${fechaCorta(sumarDias(e.fechaIngreso!, r.prestamo.antiguedadDias))}.` };
  else if (sinSancionDesde && sinSancionDesde > e.hoy) p = { ...p, permitido: false, motivo: `Tienes una sanción escrita vigente: podrás pedir un préstamo desde el ${fechaCorta(sinSancionDesde)}.` };
  else if (r.prestamo.unoActivo && e.prestamoActivo) p = { ...p, permitido: false, motivo: 'Tienes un préstamo en curso: se puede pedir otro cuando termines de pagarlo.' };
  const topesP = [disponibleP];
  if (r.prestamo.maxBs !== null) topesP.push(r.prestamo.maxBs);
  p = { ...p, maxBs: Math.max(0, Math.min(...topesP)) };
  if (p.permitido && p.maxBs <= 0) p = { ...p, permitido: false, motivo: 'Con lo que ya debes y lo que pediste, pasas el tope.' };
  const cuotaMaxBs = r.prestamo.cuotaPctSueldo !== null && e.sueldo ? centavos((e.sueldo * r.prestamo.cuotaPctSueldo) / 100) : null;

  return {
    ...base,
    anticipo: { ...a, diaDesde: r.anticipo.diaDesde, diaHasta: r.anticipo.diaHasta },
    prestamo: { ...p, cuotasMaximas: Math.max(1, Math.min(r.prestamo.cuotasMaximas, 36)), cuotaMaxBs, topeIndemnizacion: r.prestamo.topeIndemnizacion },
  };
}

/** El motivo por el que un pedido concreto no entra en las reglas (ya con la elegibilidad calculada), o null. */
export function motivoPedidoFinanzas(el: Elegibilidad, monto: number, cuotas: number): string | null {
  const t = cuotas > 1 ? el.prestamo : el.anticipo;
  if (!t.permitido) return t.motivo ?? 'Por ahora no puedes pedir.';
  if (centavos(monto) > t.maxBs) return `El máximo es ${bsTexto(t.maxBs)}.`;
  if (cuotas > 1) {
    if (cuotas > el.prestamo.cuotasMaximas) return `Hasta ${el.prestamo.cuotasMaximas} cuotas.`;
    const cuota = planDeCuotas(monto, cuotas).cuota;
    if (el.prestamo.cuotaMaxBs !== null && cuota > el.prestamo.cuotaMaxBs) {
      return `La cuota no puede pasar ${bsTexto(el.prestamo.cuotaMaxBs)} al mes. Sube el número de cuotas.`;
    }
  }
  return null;
}

/** n meses despues de una fecha AAAA-MM-DD; si el dia no existe en ese mes, el ultimo. */
function mesesDespues(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + n;
  const a2 = Math.floor(total / 12);
  const m2 = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(a2, m2, 0)).getUTCDate();
  return `${a2}-${String(m2).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
