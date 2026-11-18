/**
 * Saldo de vacaciones (ADR-022). Funcion pura: recibe la fecha de ingreso,
 * los permisos aprobados que descuentan vacacion (ya traducidos a dias
 * habiles por el calendario de la persona) y los ajustes manuales de RRHH,
 * y devuelve gestion por gestion lo ganado, lo tomado y el saldo.
 *
 * Base legal (Bolivia): LGT art. 44 (mod. DS 3150) — el derecho nace al
 * cumplir un anio continuo; escala 15 / 20 / 30 dias habiles segun
 * antiguedad. DS 224 art. 33 (mod. DS 4709) — acumulacion permitida,
 * fraccionamiento en hasta 3 periodos por gestion, medias jornadas hasta 5
 * dias por gestion, compensacion en dinero solo al retiro.
 *
 * Nada de esto se guarda: se recalcula cada vez, igual que las faltas.
 */

export interface EscalaTramo {
  /** Anios cumplidos desde los que aplica el tramo. */
  desdeAnios: number;
  dias: number;
}

/** Escala boliviana; la gestion que cierra al cumplir 5 (o 10) anios ya da el tramo nuevo. */
export const ESCALA_BOLIVIA: EscalaTramo[] = [
  { desdeAnios: 1, dias: 15 },
  { desdeAnios: 5, dias: 20 },
  { desdeAnios: 10, dias: 30 },
];

export interface ConsumoVacacion {
  id: number;
  desde: string;
  hasta: string;
  medioDia: boolean;
  tipo: 'vacacion' | 'a_cuenta_vacacion';
  /** Dias habiles del rango segun el calendario de la persona (sin feriados ni descansos). */
  diasHabiles: number;
  /**
   * Vacacion colectiva (la decide la empresa, ADR-060): descuenta igual, pero
   * no cuenta como un periodo del trabajador para el fraccionamiento.
   */
  colectiva?: boolean;
}

export interface AjusteVacacion {
  id: number;
  /** Gestion a la que pertenece (1 = primer anio); null si RRHH no la asigno. */
  gestion: number | null;
  /** Con signo: negativo consume, positivo suma. */
  dias: number;
  tipo: string;
  motivo: string;
  creado: string;
}

export interface ReglasVacacion {
  escala: EscalaTramo[];
  /** Con estas gestiones enteras sin tomar (o mas) se avisa a RRHH. */
  alertaGestiones: number;
  /** Fraccionamiento maximo por gestion (DS 4709: 3). */
  maxPeriodos: number;
  /** Tope de dias usados en medias jornadas por gestion (DS 4709: 5). */
  maxDiasMediaJornada: number;
}

export const REGLAS_DEFAULT: ReglasVacacion = {
  escala: ESCALA_BOLIVIA,
  alertaGestiones: 2,
  maxPeriodos: 3,
  maxDiasMediaJornada: 5,
};

export interface EntradaSaldo {
  fechaIngreso: string | null;
  /** Fecha de calculo (YYYY-MM-DD). */
  hoy: string;
  consumos: ConsumoVacacion[];
  ajustes: AjusteVacacion[];
  reglas?: Partial<ReglasVacacion>;
}

export interface GestionVacacion {
  numero: number;
  desde: string;
  /** Aniversario que la cierra (exclusivo). */
  hasta: string;
  /** El ultimo dia de la gestion: el anterior al aniversario (como se escribe en el kardex). */
  ultimoDia: string;
  /** Anios cumplidos al cerrar. */
  antiguedad: number;
  /** Dias que otorga (o va a otorgar, si esta en curso). */
  ganados: number;
  cerrada: boolean;
  /** Consumido por permisos que ARRANCAN en esta gestion. */
  tomados: number;
  /** Periodos (permisos) usados en esta gestion: fraccionamiento. */
  periodos: number;
  /** Dias consumidos en medias jornadas dentro de esta gestion. */
  diasMediaJornada: number;
  /** Suma con signo de los ajustes asignados a esta gestion. */
  ajustes: number;
  /**
   * Dias de ESTA gestion ya consumidos. Los dias tomados se descuentan de la
   * gestion mas antigua primero (FIFO), asi cada tarjeta dice "usados X,
   * quedan Y" y la suma de "quedan" es el saldo.
   */
  usados: number;
  quedan: number;
}

export type AlertaVacacion =
  | 'sin_fecha_ingreso'
  | 'acumulacion'
  | 'saldo_negativo'
  | 'primer_anio'
  | 'fraccionamiento'
  | 'medias_jornadas';

export interface ResumenVacaciones {
  fechaIngreso: string | null;
  antiguedad: { anios: number; meses: number } | null;
  /** Gestiones cerradas, en orden. */
  gestiones: GestionVacacion[];
  /** La gestion abierta hoy (null sin fecha de ingreso). */
  enCurso: GestionVacacion | null;
  ganados: number;
  /** Dias descontados por permisos del sistema (vacacion / a cuenta). */
  tomados: number;
  /** Suma con signo de todos los ajustes. */
  ajustes: number;
  /** Dias tomados fuera del sistema (ajustes negativos, en positivo). */
  tomadosPrevios: number;
  /** Dias sumados a mano (saldo inicial, correcciones a favor). */
  ajustesAFavor: number;
  /** Saldo inicial sin gestion asignada, como bloque propio de la linea de tiempo. */
  inicial: { ganados: number; usados: number; quedan: number } | null;
  /**
   * Prestados o anticipo: lo tomado por encima de lo ganado (saldo negativo, en
   * positivo). Se descuenta solo al activarse la gestion siguiente.
   */
  adelanto: number;
  /**
   * Dias activos (lo ganado en las gestiones cumplidas, con los ajustes) menos
   * lo gozado. Es Total dias menos Prestados: negativo si tiene dias prestados.
   */
  saldo: number;
  /**
   * Total dias (ADR-106, la misma cuenta que el ERP): lo que le queda de los
   * dias activos. Nunca es negativo (lo tomado de mas va en `adelanto`) y no
   * lleva las duodecimas, que no estan activas hasta cumplir la gestion.
   */
  totalDias: number;
  /** Cuantas gestiones enteras (contando desde la ultima) siguen sin usarse. */
  gestionesSinTomar: number;
  /**
   * Duodecimas de la gestion en curso al dia de hoy: dias de la escala / 12
   * por los meses y dias trabajados (los dias, en 30 avos). Es lo que se
   * pagaria al retiro hoy.
   */
  proporcionalEnCurso: number;
  /**
   * El saldo con las duodecimas de la gestion en curso, como el kardex de RRHH
   * (ADR-060). Solo va en el kardex y el acta, con su desglose (ADR-106).
   */
  saldoConDuodecimas: number;
  alertas: AlertaVacacion[];
}

export function diasDeConsumo(c: Pick<ConsumoVacacion, 'medioDia' | 'diasHabiles'>): number {
  // El medio dia solo tiene sentido en un permiso de un dia (igual que en la ficha). Si ese dia
  // ya no es habil (un asueto de dia completo que se aprobo despues, ADR-123), no gasta nada.
  if (c.diasHabiles <= 0) return 0;
  return c.medioDia && c.diasHabiles <= 1 ? 0.5 : c.diasHabiles;
}

export function diasPorAntiguedad(anios: number, escala: EscalaTramo[]): number {
  let dias = 0;
  for (const tramo of [...escala].sort((a, b) => a.desdeAnios - b.desdeAnios)) {
    if (anios >= tramo.desdeAnios) dias = tramo.dias;
  }
  return dias;
}

export function calcularSaldoVacaciones(entrada: EntradaSaldo): ResumenVacaciones {
  const reglas: ReglasVacacion = { ...REGLAS_DEFAULT, ...entrada.reglas };
  const vacio: ResumenVacaciones = {
    fechaIngreso: entrada.fechaIngreso,
    antiguedad: null,
    gestiones: [],
    enCurso: null,
    ganados: 0,
    tomados: 0,
    ajustes: 0,
    tomadosPrevios: 0,
    ajustesAFavor: 0,
    inicial: null,
    adelanto: 0,
    saldo: 0,
    totalDias: 0,
    gestionesSinTomar: 0,
    proporcionalEnCurso: 0,
    saldoConDuodecimas: 0,
    alertas: [],
  };
  if (!entrada.fechaIngreso || entrada.fechaIngreso > entrada.hoy) {
    return { ...vacio, alertas: ['sin_fecha_ingreso'] };
  }

  const ingreso = entrada.fechaIngreso;
  const hoy = entrada.hoy;

  // Todas las gestiones desde el ingreso hasta la que contiene a hoy.
  const todas: GestionVacacion[] = [];
  for (let n = 1; ; n++) {
    const desde = sumarAnios(ingreso, n - 1);
    const hasta = sumarAnios(ingreso, n);
    const cerrada = hasta <= hoy;
    todas.push({
      numero: n,
      desde,
      hasta,
      ultimoDia: sumarDias(hasta, -1),
      antiguedad: n,
      ganados: diasPorAntiguedad(n, reglas.escala),
      cerrada,
      tomados: 0,
      periodos: 0,
      diasMediaJornada: 0,
      ajustes: 0,
      usados: 0,
      quedan: 0,
    });
    if (!cerrada) break;
  }
  const porNumero = new Map(todas.map((g) => [g.numero, g]));
  const numeroDe = (fecha: string): number => {
    const g = todas.find((x) => fecha >= x.desde && fecha < x.hasta);
    if (g) return g.numero;
    // Permiso aprobado para una gestion futura: se cuenta igual en el total.
    return todas.length + 1;
  };

  let tomados = 0;
  for (const c of entrada.consumos) {
    const dias = diasDeConsumo(c);
    tomados += dias;
    const g = porNumero.get(numeroDe(c.desde));
    if (!g) continue;
    g.tomados += dias;
    if (!c.colectiva) g.periodos += 1;
    if (c.medioDia && c.diasHabiles === 1) g.diasMediaJornada += 0.5;
  }

  let ajustes = 0;
  let tomadosPrevios = 0;
  let ajustesAFavor = 0;
  let inicialSinAsignar = 0;
  let negativosSinAsignar = 0;
  for (const a of entrada.ajustes) {
    ajustes += a.dias;
    if (a.dias < 0) tomadosPrevios += -a.dias;
    else ajustesAFavor += a.dias;
    const g = a.gestion !== null ? porNumero.get(a.gestion) : undefined;
    if (g) g.ajustes += a.dias;
    else if (a.dias > 0) inicialSinAsignar += a.dias;
    else negativosSinAsignar += -a.dias;
  }

  const cerradas = todas.filter((g) => g.cerrada);
  const enCurso = todas.find((g) => !g.cerrada) ?? null;
  const ganados = cerradas.reduce((s, g) => s + g.ganados, 0);

  // Reparto de lo consumido, de la gestion mas antigua a la mas nueva. Los
  // ajustes con gestion asignada se descuentan (o suman) ahi mismo; el resto
  // (permisos y ajustes sin gestion) llena las gestiones en orden.
  const inicial =
    inicialSinAsignar > 0 ? { ganados: inicialSinAsignar, usados: 0, quedan: inicialSinAsignar } : null;
  let pool = tomados + negativosSinAsignar;
  for (const g of todas) {
    const capacidad = (g.cerrada ? g.ganados : 0) + Math.max(0, g.ajustes);
    const asignado = Math.max(0, -g.ajustes);
    g.usados = Math.min(capacidad, asignado);
    pool += asignado - g.usados; // lo asignado que no cabe sigue al reparto
    g.quedan = capacidad - g.usados;
  }
  if (inicial) {
    const toma = Math.min(inicial.quedan, pool);
    inicial.usados = toma;
    inicial.quedan = redondear(inicial.quedan - toma);
    pool -= toma;
  }
  for (const g of todas) {
    const toma = Math.min(g.quedan, pool);
    g.usados = redondear(g.usados + toma);
    g.quedan = redondear(g.quedan - toma);
    pool -= toma;
  }
  const adelanto = redondear(Math.max(0, pool));
  const saldo = redondear(ganados - tomados + ajustes);

  // Gestiones enteras sin tomar, contando desde la mas reciente hacia atras.
  let resto = saldo;
  let gestionesSinTomar = 0;
  for (const g of [...cerradas].reverse()) {
    if (g.ganados > 0 && resto >= g.ganados) {
      gestionesSinTomar++;
      resto -= g.ganados;
    } else break;
  }

  const alertas: AlertaVacacion[] = [];
  if (cerradas.length === 0) alertas.push('primer_anio');
  if (gestionesSinTomar >= reglas.alertaGestiones) alertas.push('acumulacion');
  if (saldo < 0) alertas.push('saldo_negativo');
  if (enCurso && enCurso.periodos > reglas.maxPeriodos) alertas.push('fraccionamiento');
  if (enCurso && enCurso.diasMediaJornada > reglas.maxDiasMediaJornada) {
    alertas.push('medias_jornadas');
  }

  const proporcionalEnCurso = enCurso ? duodecimas(enCurso.ganados, enCurso.desde, hoy) : 0;

  return {
    fechaIngreso: ingreso,
    antiguedad: antiguedadEntre(ingreso, hoy),
    gestiones: cerradas,
    enCurso,
    ganados,
    tomados: redondear(tomados),
    ajustes: redondear(ajustes),
    tomadosPrevios: redondear(tomadosPrevios),
    ajustesAFavor: redondear(ajustesAFavor),
    inicial,
    adelanto,
    saldo,
    totalDias: Math.max(0, saldo),
    gestionesSinTomar,
    proporcionalEnCurso,
    saldoConDuodecimas: redondear2(saldo + proporcionalEnCurso),
    alertas,
  };
}

/**
 * Duodecimas de una gestion a una fecha: dias de la escala / 12 por los meses
 * cumplidos, mas los dias sueltos en 30 avos. Del 01/03 al 28/09 son 6 meses
 * y 27 dias: 15 / 12 x 6,9 = 8,63.
 */
export function duodecimas(diasEscala: number, desde: string, hoy: string): number {
  if (hoy <= desde) return 0;
  const meses = mesesCompletos(desde, hoy);
  const dias = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${sumarMeses(desde, meses)}T00:00:00Z`)) / 86_400_000);
  return redondear2((diasEscala / 12) * (meses + dias / 30));
}

/**
 * Lo que una solicitud nueva haria con el saldo: dias que consume, saldo
 * resultante, numero de periodo en la gestion y topes que pisa. Se usa
 * antes de enviar (para avisar) y al crear (para frenar).
 */
export interface PreviaSolicitud {
  dias: number;
  saldoActual: number;
  /** Dias de otras vacaciones pedidas y todavia sin aprobar: cuentan para el saldo (ADR-063). */
  enTramite: number;
  saldoDespues: number;
  periodo: number;
  /** Periodos que permite la ley por gestion (DS 4709: 3): de ahi para arriba lo autoriza RR.HH. */
  maxPeriodos: number;
  diasMediaJornadaDespues: number;
  /** Lo que impide enviar. */
  bloqueos: string[];
  /** Lo que se puede enviar pero RRHH tiene que mirar. */
  avisos: string[];
}

export function previaSolicitud(
  resumen: ResumenVacaciones,
  solicitud: { desde: string; medioDia: boolean; diasHabiles: number },
  opciones: {
    permitirAdelanto: boolean;
    reglas?: Partial<ReglasVacacion>;
    /** Dias de otras vacaciones en tramite (pedidas, sin aprobar todavia). */
    enTramite?: number;
    /**
     * Lo mas pronto que se puede salir, por la anticipacion (ADR-063); null = sin anticipacion.
     * `corridos`: los dias son de calendario (7 = una semana, decision del usuario del 18/11).
     */
    primerDia?: { fecha: string; diasHabiles: number; corridos?: boolean } | null;
    /** Quien pide la marca como excepcion (urgente): no frena, la decide su jefe o RR.HH. (18/11). */
    excepcion?: boolean;
    /** Quien pide no puede ver su saldo (ADR-076): los textos dicen que no alcanza, no cuantos dias tiene. */
    sinSaldo?: boolean;
  },
): PreviaSolicitud {
  const reglas: ReglasVacacion = { ...REGLAS_DEFAULT, ...opciones.reglas };
  const dias = diasDeConsumo(solicitud);
  const enTramite = redondear(opciones.enTramite ?? 0);
  const bloqueos: string[] = [];
  const avisos: string[] = [];
  const saldoDespues = redondear(resumen.saldo - enTramite - dias);

  if (!resumen.fechaIngreso) {
    bloqueos.push('Tu ficha no tiene fecha de ingreso: RR.HH. tiene que cargarla antes.');
  }
  if (dias === 0) bloqueos.push('El rango no incluye ningun dia habil.');
  // Las vacaciones se planifican: el jefe tiene que poder prever el reemplazo (ADR-063). Con
  // menos anticipacion solo como excepcion, que decide el jefe o RR.HH. (2026-11-18).
  if (opciones.primerDia && solicitud.desde < opciones.primerDia.fecha) {
    const p = opciones.primerDia;
    const plazo = `${p.diasHabiles} ${p.corridos ? 'días' : 'días hábiles'} de anticipación`;
    if (opciones.excepcion) avisos.push(`Pedida como excepción, con menos de ${plazo}: la decide su jefe o RR.HH.`);
    else bloqueos.push(`Las vacaciones se piden con ${plazo}: lo más pronto es el ${corta(p.fecha)}. Si es urgente, pídela como excepción.`);
  }

  const enCurso =
    resumen.enCurso && solicitud.desde >= resumen.enCurso.desde && solicitud.desde < resumen.enCurso.hasta
      ? resumen.enCurso
      : null;
  const periodo = (enCurso?.periodos ?? 0) + 1;
  const diasMediaJornadaDespues = redondear(
    (enCurso?.diasMediaJornada ?? 0) + (solicitud.medioDia && solicitud.diasHabiles <= 1 ? 0.5 : 0),
  );

  if (saldoDespues < 0 && resumen.fechaIngreso) {
    const tienes = Math.max(0, redondear(resumen.saldo - enTramite));
    const tramite = enTramite > 0 ? ` (ya pediste ${fmt(enTramite)} que esperan aprobación)` : '';
    // Lo prestado lo autoriza RR.HH. al confirmar la solicitud, con el flujo de siempre (ADR-106).
    if (opciones.sinSaldo) {
      // Sin ver el saldo, se dice que no alcanza, nunca cuanto hay (ADR-076).
      if (opciones.permitirAdelanto) {
        avisos.push(
          `Pides más días de los que tienes disponibles${tramite}: los que falten serían prestados o anticipo, que RR.HH. autoriza al confirmar tu solicitud.`,
        );
      } else {
        bloqueos.push(`Pides más días de los que tienes disponibles${tramite}. Cuántos te quedan, lo informa RR.HH.`);
      }
    } else if (opciones.permitirAdelanto) {
      avisos.push(
        `Pides ${fmt(dias)} días y tienes ${fmt(tienes)}${tramite}: ${fmt(Math.min(dias, -saldoDespues))} serían prestados o anticipo. RR.HH. los autoriza al confirmar tu solicitud, y se descuentan al activarse tu siguiente gestión.`,
      );
    } else {
      bloqueos.push(`Pides ${fmt(dias)} días y tienes ${fmt(tienes)} disponibles${tramite}.`);
    }
  }
  if (periodo > reglas.maxPeriodos) {
    avisos.push(
      `Sería el período ${periodo} de esta gestión; la ley permite ${reglas.maxPeriodos}. RR.HH. lo autoriza al confirmar tu solicitud.`,
    );
  }
  if (diasMediaJornadaDespues > reglas.maxDiasMediaJornada) {
    bloqueos.push(
      `Ya usaste el tope de ${reglas.maxDiasMediaJornada} dias en medias jornadas de esta gestion.`,
    );
  }

  return {
    dias,
    saldoActual: resumen.saldo,
    enTramite,
    saldoDespues,
    periodo,
    maxPeriodos: reglas.maxPeriodos,
    diasMediaJornadaDespues,
    bloqueos,
    avisos,
  };
}

// ---------- fechas (todo en YYYY-MM-DD, sin zona horaria) ----------

function partes(iso: string): [number, number, number] {
  const [a, m, d] = iso.split('-').map(Number);
  return [a ?? 0, m ?? 1, d ?? 1];
}

function aIso(a: number, m: number, d: number): string {
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function ultimoDia(a: number, m: number): number {
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/** Aniversario n anios despues; un 29 de febrero cae en 28 los anios no bisiestos. */
export function sumarAnios(iso: string, n: number): string {
  const [a, m, d] = partes(iso);
  return aIso(a + n, m, Math.min(d, ultimoDia(a + n, m)));
}

function mesesCompletos(desde: string, hasta: string): number {
  const [a1, m1, d1] = partes(desde);
  const [a2, m2, d2] = partes(hasta);
  let meses = (a2 - a1) * 12 + (m2 - m1);
  if (d2 < d1) meses -= 1;
  return Math.max(0, meses);
}

function antiguedadEntre(desde: string, hasta: string): { anios: number; meses: number } {
  const total = mesesCompletos(desde, hasta);
  return { anios: Math.floor(total / 12), meses: total % 12 };
}

function redondear(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Las duodecimas van con dos decimales, como en el kardex de RRHH. */
function redondear2(n: number): number {
  return Math.round(n * 100 + Number.EPSILON * Math.sign(n)) / 100;
}

export function sumarDias(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** n meses despues; si el dia no existe en ese mes, cae en el ultimo. */
function sumarMeses(iso: string, n: number): string {
  const [a, m, d] = partes(iso);
  const total = a * 12 + (m - 1) + n;
  const a2 = Math.floor(total / 12);
  const m2 = (total % 12) + 1;
  return aIso(a2, m2, Math.min(d, ultimoDia(a2, m2)));
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
}

/** 'mie 14/10' para los mensajes. */
/**
 * Las vacaciones se toman por dias completos: ni medio dia ni unas horas
 * (decision del usuario, 2026-11-18). Lo que ya se aprobo de medio dia antes
 * queda como esta y sigue contando medio dia.
 */
export const VACACION_DIAS_COMPLETOS = 'Las vacaciones se toman por días completos: elige el día entero.';

function corta(iso: string): string {
  const [a, m, d] = partes(iso);
  const dia = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  return `${dia} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
