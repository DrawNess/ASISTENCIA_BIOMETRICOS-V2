import { horaParaErp } from '../integraciones/erp-marcas';

/**
 * El permiso en palabras (ADR-109): el recorrido con quien y cuando, lo que
 * sigue para quien lo pidio y la hoja RR.HH.-F-01 para descargar en PDF. Es
 * lo mismo que arma la pagina del permiso en la web (permiso-detalle.ts), en
 * un solo lugar para la API y la app: la app lo muestra tal cual y la API
 * arma el PDF con esto.
 */

export interface PersonaDoc {
  nombreCompleto: string | null;
  email: string;
}

type Instante = Date | string;

export interface PermisoParaDocumento {
  id: number;
  tipo: string;
  tipoPedido: string | null;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
  /** Donde se corto: 'visto_bueno', 'jefe' o 'rrhh'. */
  etapaRechazo: string | null;
  rechazoMotivo: string | null;
  creado: Instante;
  fechaDesde: Instante;
  fechaHasta: Instante;
  medioDia: boolean;
  mitad: string | null;
  horaDesde: string | null;
  horaHasta: string | null;
  minutos: number | null;
  diasHabiles: number | null;
  motivo: string;
  /** 'pendiente', 'dado' o null (no lleva visto bueno), como lo da la API (ADR-097). */
  vistoBueno: string | null;
  vistoBuenoVia: string | null;
  vistoBuenoPor: PersonaDoc | null;
  vistoBuenoEn: Instante | null;
  aprobadoJefePor: PersonaDoc | null;
  aprobadoJefeEn: Instante | null;
  /** El cargo de quien aprobo desde mas arriba en la cadena, si no fue el jefe anotado. */
  aprobadoJefeCargo?: string | null;
  confirmadoPor: PersonaDoc | null;
  confirmadoEn: Instante | null;
  aprobadoRrhhPor: PersonaDoc | null;
  aprobadoRrhhEn: Instante | null;
  hojaFirmada: { subido: Instante; subidoPor: PersonaDoc } | null;
  solicitadoPor: PersonaDoc;
  empleado: { nombre: string; pin: string; sucursal: { nombre: string; codigo: string } };
  cadena: {
    area: { nombre: string } | null;
    jefes: PersonaDoc[];
    /** El cargo que aprueba la etapa 1: "Jefe de Comercial". */
    etapa: string | null;
    rrhh: PersonaDoc[];
    vistoBueno: { etapa: string | null; personas: PersonaDoc[] } | null;
  };
  correcciones?: Array<{
    cuando: Instante;
    por: PersonaDoc | null;
    razon: string;
    cambios: Array<{ campo: string; antes: unknown; despues: unknown }>;
  }>;
  /** Cancelada porque RR.HH. la elimino (2026-12-09): quien, cuando y por que. */
  eliminacion?: { cuando: Instante; por: PersonaDoc | null; razon: string } | null;
}

export type EstadoHito = 'hecho' | 'actual' | 'pendiente' | 'cortado';

/** Un escalon del recorrido. `cuando` va en ISO; `quien`, con los nombres separados por " · ". */
export interface HitoPermiso {
  clave: 'enviada' | 'visto' | 'jefe' | 'rrhh' | 'hoja' | 'registro' | 'cancelado';
  titulo: string;
  quien: string | null;
  cuando: string | null;
  estado: EstadoHito;
  detalle: string | null;
}

/** Lo que sigue, para quien lo pidio. `tuyo`: le toca a el (firmar y enviar la hoja). */
export interface SiguientePaso {
  clave: 'visto' | 'jefe' | 'rrhh' | 'hoja' | 'registro' | 'listo' | 'rechazado' | 'cancelado';
  texto: string;
  tuyo: boolean;
}

/** El nombre formal de cada tipo, con tildes (formulario y hoja impresa). */
export const NOMBRE_TIPO_FORMAL: Record<string, string> = {
  vacacion: 'Vacación',
  permiso_goce: 'Permiso con goce de haber',
  permiso_sin_goce: 'Permiso sin goce de haber',
  a_cuenta_vacacion: 'A cuenta de vacación',
  licencia_medica: 'Licencia médica',
  compensacion: 'Compensación',
  cumpleanos: 'Medio día de cumpleaños',
  otro: 'Otro',
  permiso: 'Permiso (por calificar)',
};

const ETIQUETA_CAMPO: Record<string, string> = {
  tipo: 'Tipo de permiso',
  fechaDesde: 'Desde',
  fechaHasta: 'Hasta',
  medioDia: 'Medio día',
  mitad: 'Mitad del día',
  horaDesde: 'Sale a las',
  horaHasta: 'Vuelve a las',
  minutos: 'Tiempo del horario',
  motivo: 'Motivo',
};

// ---------- Palabras y fechas ----------

const UNIDADES = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const DIEZ_A_VEINTINUEVE = [
  'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiún', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** 4 -> "cuatro", 21 -> "veintiún", 100 -> "cien" (para "4 (cuatro) días", hasta 999). */
export function enLetras(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 999) return String(n);
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  let texto = '';
  if (resto >= 10 && resto < 30) texto = DIEZ_A_VEINTINUEVE[resto - 10]!;
  else if (resto >= 30) texto = DECENAS[Math.floor(resto / 10)]! + (resto % 10 ? ` y ${UNIDADES[resto % 10]}` : '');
  else texto = UNIDADES[resto]!;
  return [CENTENAS[c], texto].filter(Boolean).join(' ');
}

/** "4 (cuatro) días", "1 (un) día", "Medio día" */
export function duracionFormal(dias: number): string {
  if (dias === 0.5) return 'Medio día';
  return `${dias} (${enLetras(dias)}) ${dias === 1 ? 'día' : 'días'}`;
}

/** "2 (dos) horas y 30 (treinta) minutos": un permiso por horas en la hoja (ADR-096). */
export function horasFormal(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  // "Hora" es femenino: "1 (una) hora"; "un" queda para "1 (un) minuto".
  const horas = h ? `${h} (${h === 1 ? 'una' : enLetras(h)}) ${h === 1 ? 'hora' : 'horas'}` : '';
  const mins = m ? `${m} (${enLetras(m)}) ${m === 1 ? 'minuto' : 'minutos'}` : '';
  return [horas, mins].filter(Boolean).join(' y ') || '0 minutos';
}

/** "1 h 30 min", "45 min": lo corto, como textoHoras de la web. */
function horasCortas(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

const DIAS_LARGOS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** El dia de un permiso (fecha sin hora) como YYYY-MM-DD. */
function dia(x: Instante): string {
  return typeof x === 'string' ? x.slice(0, 10) : x.toISOString().slice(0, 10);
}

/** "Domingo 27/09/2026" (un dia sin hora) */
export function diaLargo(fecha: Instante): string {
  const [a, m, d] = dia(fecha).split('-').map(Number) as [number, number, number];
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${DIAS_LARGOS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${dos(d)}/${dos(m)}/${a}`;
}

/** "26/09/2026" de un momento, en la hora de la empresa. */
export function fechaCortaEn(instante: Instante, zona: string): string {
  const [a, m, d] = horaParaErp(new Date(instante), zona).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** "26/09/2026 12:21" de un momento, en la hora de la empresa. */
export function fechaHoraEn(instante: Instante, zona: string): string {
  return `${fechaCortaEn(instante, zona)} ${horaParaErp(new Date(instante), zona).slice(11, 16)}`;
}

function iso(x: Instante | null | undefined): string | null {
  if (x === null || x === undefined) return null;
  return typeof x === 'string' ? x : x.toISOString();
}

/** Nombre de una cuenta: el completo o, si no tiene, el correo. */
export function nombreDe(u: PersonaDoc | null | undefined): string {
  if (!u) return '';
  return u.nombreCompleto?.trim() || u.email;
}

/** "MONICA RUIZ · Victor Manuel" -> "Monica Ruiz · Victor Manuel": solo los nombres guardados en mayusculas. */
export function nombreParaHoja(texto: string): string {
  return texto.replace(/[^·/]+/g, (n) =>
    n === n.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{2}/.test(n)
      ? n.toLowerCase().replace(/(^|\s)(\S)/g, (_, esp: string, l: string) => esp + l.toUpperCase())
      : n,
  );
}

/** "Ana, Beto y Carla" */
function enLista(nombres: string[], y = 'y'): string {
  const n = nombres.filter(Boolean);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} ${y} ${n.at(-1)}` : (n[0] ?? '');
}

// ---------- El recorrido ----------

const esperaVistoBueno = (p: PermisoParaDocumento) => p.estado === 'solicitado' && p.vistoBueno === 'pendiente';

function tituloJefe(p: PermisoParaDocumento): string {
  return p.aprobadoJefeCargo ?? p.cadena.etapa ?? 'Jefe de área';
}

/**
 * El recorrido de la solicitud, escalon por escalon, como la pagina del
 * permiso en la web: enviada, visto bueno de la sede (si lo lleva), jefe,
 * confirmacion de RR.HH., hoja firmada y registro (ADR-097, 099, 100).
 */
export function recorridoPermiso(p: PermisoParaDocumento): HitoPermiso[] {
  // Los nombres guardados en mayusculas salen como nombre propio, como en la web.
  return recorridoTalCual(p).map((h) => ({ ...h, quien: h.quien ? nombreParaHoja(h.quien) : null }));
}

function recorridoTalCual(p: PermisoParaDocumento): HitoPermiso[] {
  // Sin nadie que aprobara la etapa 1 (ni quedo alguien que la aprobo), pasa directo a RR.HH.
  const sinJefe = p.cadena.jefes.length === 0 && !p.aprobadoJefePor;
  const rechazadoEnVisto = p.estado === 'rechazado' && p.etapaRechazo === 'visto_bueno';
  const rechazadoEnJefe = p.estado === 'rechazado' && p.etapaRechazo === 'jefe';
  const rechazadoEnRrhh = p.estado === 'rechazado' && p.etapaRechazo === 'rrhh';
  const pasoJefe = p.estado === 'aprobado_jefe' || p.estado === 'aprobado';
  // Mientras espera el visto bueno (o si no lo dieron), el jefe y RR.HH. no llegan a verla.
  const antesDelJefe = esperaVistoBueno(p) || rechazadoEnVisto;
  const motivoRechazo = p.rechazoMotivo ?? null;

  const hitos: HitoPermiso[] = [
    { clave: 'enviada', titulo: 'Solicitud enviada', quien: nombreDe(p.solicitadoPor), cuando: iso(p.creado), estado: 'hecho', detalle: null },
  ];

  if (p.estado === 'cancelado') {
    const el = p.eliminacion;
    hitos.push(
      el
        ? { clave: 'cancelado', titulo: 'Eliminada por RR.HH.', quien: nombreDe(el.por) || null, cuando: iso(el.cuando), estado: 'cortado', detalle: el.razon || null }
        : { clave: 'cancelado', titulo: 'Cancelada por el solicitante', quien: nombreDe(p.solicitadoPor), cuando: null, estado: 'cortado', detalle: null },
    );
    return hitos;
  }

  // Visto bueno de quien coordina la sede, antes del jefe (ADR-097).
  const vb = p.cadena.vistoBueno;
  if (vb || rechazadoEnVisto) {
    hitos.push({
      clave: 'visto',
      titulo: `Visto bueno · ${vb?.etapa ?? p.vistoBuenoVia ?? 'la sede'}`,
      quien: p.vistoBuenoPor ? nombreDe(p.vistoBuenoPor) : (vb?.personas ?? []).map(nombreDe).join(' · ') || null,
      cuando: iso(p.vistoBuenoEn),
      estado: rechazadoEnVisto ? 'cortado' : esperaVistoBueno(p) ? 'actual' : 'hecho',
      detalle: rechazadoEnVisto ? motivoRechazo : null,
    });
  }

  if (sinJefe) {
    hitos.push({
      clave: 'jefe',
      titulo: tituloJefe(p),
      quien: null,
      cuando: null,
      estado: 'hecho',
      detalle: 'Nadie arriba con usuario para aprobar: pasa directo a RR.HH.',
    });
  } else {
    hitos.push({
      clave: 'jefe',
      titulo: tituloJefe(p),
      quien: p.aprobadoJefePor ? nombreDe(p.aprobadoJefePor) : p.cadena.jefes.map(nombreDe).join(' · ') || null,
      cuando: iso(p.aprobadoJefeEn),
      estado: rechazadoEnJefe ? 'cortado' : pasoJefe ? 'hecho' : p.estado === 'solicitado' && !antesDelJefe ? 'actual' : 'pendiente',
      // Aprobado por el jefe ya vale en la asistencia (ADR-099).
      detalle: rechazadoEnJefe ? motivoRechazo : pasoJefe ? 'Desde aquí vale en la asistencia' : null,
    });
  }

  // Registrado antes de que RR.HH. confirmara (ADR-100): un solo paso de RR.HH.
  if (p.estado === 'aprobado' && !p.confirmadoEn) {
    hitos.push({
      clave: 'registro',
      titulo: 'Registro de RR.HH.',
      quien: p.aprobadoRrhhPor ? nombreDe(p.aprobadoRrhhPor) : null,
      cuando: iso(p.aprobadoRrhhEn),
      estado: 'hecho',
      detalle: null,
    });
    return hitos;
  }

  // RR.HH. confirma, el solicitante envia la hoja firmada y RR.HH. la registra (ADR-100).
  const confirmado = !!p.confirmadoEn;
  const rechazadoAlConfirmar = rechazadoEnRrhh && !confirmado;
  const rechazadoAlRegistrar = rechazadoEnRrhh && confirmado;
  const deRrhh = p.cadena.rrhh.map(nombreDe).join(' · ') || null;
  hitos.push({
    clave: 'rrhh',
    titulo: 'Confirmación de RR.HH.',
    quien: p.confirmadoPor ? nombreDe(p.confirmadoPor) : rechazadoAlConfirmar && p.aprobadoRrhhPor ? nombreDe(p.aprobadoRrhhPor) : deRrhh,
    cuando: iso(p.confirmadoEn) ?? (rechazadoAlConfirmar ? iso(p.aprobadoRrhhEn) : null),
    estado: rechazadoAlConfirmar
      ? 'cortado'
      : confirmado
        ? 'hecho'
        : rechazadoEnJefe || antesDelJefe
          ? 'pendiente'
          : pasoJefe || sinJefe
            ? 'actual'
            : 'pendiente',
    detalle: rechazadoAlConfirmar ? motivoRechazo : null,
  });
  if (p.estado === 'rechazado' && !rechazadoAlRegistrar) return hitos;

  const hoja = p.hojaFirmada ?? null;
  hitos.push({
    clave: 'hoja',
    titulo: 'Hoja firmada',
    quien: nombreDe(hoja ? hoja.subidoPor : p.solicitadoPor),
    cuando: iso(hoja?.subido),
    estado: hoja || p.estado === 'aprobado' ? 'hecho' : confirmado && p.estado === 'aprobado_jefe' ? 'actual' : 'pendiente',
    // Registrada sin la hoja de la app: RR.HH. la tenia en papel.
    detalle: !hoja && p.estado === 'aprobado' ? 'En papel' : null,
  });
  hitos.push({
    clave: 'registro',
    titulo: 'Registro de RR.HH.',
    quien: p.aprobadoRrhhPor ? nombreDe(p.aprobadoRrhhPor) : deRrhh,
    cuando: iso(p.aprobadoRrhhEn),
    estado: rechazadoAlRegistrar ? 'cortado' : p.estado === 'aprobado' ? 'hecho' : hoja && p.estado === 'aprobado_jefe' ? 'actual' : 'pendiente',
    detalle: rechazadoAlRegistrar ? motivoRechazo : null,
  });
  return hitos;
}

// ---------- Las firmas y lo que sigue ----------

export interface FirmaHoja {
  rol: string;
  nombre: string;
  /** "Fecha: 26/09/2026" o la linea en blanco para firmar a mano. */
  fecha: string;
}

/**
 * Los casilleros de firma de la hoja. Si una etapa ya se resolvio va el
 * nombre y la fecha impresos; si no, queda el casillero en blanco.
 */
export function firmasPermiso(p: PermisoParaDocumento, zona: string): FirmaHoja[] {
  const f = (d: Instante | null): string => `Fecha: ${d ? fechaCortaEn(d, zona) : '____ / ____ / ________'}`;
  const casilleros: FirmaHoja[] = [{ rol: 'Solicitante', nombre: p.empleado.nombre, fecha: f(p.creado) }];
  // El visto bueno de la sede va antes del jefe, si el cargo lo pide (ADR-097).
  if (p.cadena.vistoBueno || p.vistoBuenoPor) {
    casilleros.push({
      rol: `Vo. Bo. ${p.cadena.vistoBueno?.etapa ?? p.vistoBuenoVia ?? ''}`.trim(),
      nombre: nombreParaHoja(p.vistoBuenoPor ? nombreDe(p.vistoBuenoPor) : (p.cadena.vistoBueno?.personas ?? []).map(nombreDe).join(' / ')),
      fecha: f(p.vistoBuenoEn),
    });
  }
  // Sin jefe de area esa firma no existe: no se imprime un casillero que nadie va a firmar.
  if (p.cadena.jefes.length > 0 || p.aprobadoJefePor) {
    casilleros.push({
      // "Jefe de Administración y Finanzas" -> "Jefe de Adm. y Finanzas", como el formato de RR.HH.
      rol: tituloJefe(p).replace(/Administraci[oó]n/g, 'Adm.'),
      nombre: nombreParaHoja(p.aprobadoJefePor ? nombreDe(p.aprobadoJefePor) : p.cadena.jefes.map(nombreDe).join(' / ')),
      fecha: f(p.aprobadoJefeEn),
    });
  }
  // RR.HH. firma tambien (ADR-100): quien confirmo, con la fecha de la confirmacion.
  const rrhh = p.confirmadoPor ?? p.aprobadoRrhhPor;
  casilleros.push({
    rol: 'Recursos Humanos',
    nombre: nombreParaHoja(rrhh ? nombreDe(rrhh) : p.cadena.rrhh.map(nombreDe).join(' / ')),
    fecha: f(p.confirmadoEn ?? p.aprobadoRrhhEn),
  });
  return casilleros;
}

/** Quienes firman la hoja ademas del solicitante y RR.HH.: "Ana López y Beto Ríos". */
function otrosFirmantes(p: PermisoParaDocumento, zona: string): string {
  return enLista(
    firmasPermiso(p, zona)
      .filter((f) => f.rol !== 'Solicitante' && f.rol !== 'Recursos Humanos' && f.nombre)
      .map((f) => f.nombre),
  );
}

/** "María López (Jefe de Comercial)", "Ana o Beto (Encargado de Almacén)". */
function quienesCon(personas: PersonaDoc[], cargo: string | null): string {
  const nombres = enLista(personas.map((x) => nombreParaHoja(nombreDe(x))), 'o');
  if (!nombres) return cargo ?? '';
  return cargo ? `${nombres} (${cargo})` : nombres;
}

/** RR.HH. con su nombre si es una sola persona: "RR.HH. (Mónica Ruiz)". */
function rrhhCon(p: PermisoParaDocumento): string {
  return p.cadena.rrhh.length === 1 ? `RR.HH. (${nombreParaHoja(nombreDe(p.cadena.rrhh[0]))})` : 'RR.HH.';
}

/**
 * Lo que sigue, dicho para quien pidio la solicitud: a quien le toca y que
 * hace falta. Es lo que faltaba en la app: la gente pedia y no sabia quien
 * tenia que aprobar ni que hacer despues.
 */
export function siguientePaso(p: PermisoParaDocumento, zona: string): SiguientePaso {
  if (p.estado === 'cancelado') {
    return { clave: 'cancelado', texto: p.eliminacion ? 'RR.HH. la eliminó: no cuenta.' : 'La cancelaste: no sigue.', tuyo: false };
  }
  if (p.estado === 'rechazado') {
    const quien =
      p.etapaRechazo === 'visto_bueno'
        ? nombreDe(p.vistoBuenoPor) || 'el visto bueno de la sede'
        : p.etapaRechazo === 'jefe'
          ? nombreDe(p.aprobadoJefePor) || 'tu jefe'
          : nombreDe(p.aprobadoRrhhPor) || 'RR.HH.';
    return {
      clave: 'rechazado',
      texto: `La rechazó ${nombreParaHoja(quien)}${p.rechazoMotivo ? `: «${p.rechazoMotivo}»` : '.'} Si hace falta, haz una nueva.`,
      tuyo: false,
    };
  }
  if (p.estado === 'aprobado') {
    const cuando = p.aprobadoRrhhEn ? ` el ${fechaCortaEn(p.aprobadoRrhhEn, zona)}` : '';
    return { clave: 'listo', texto: `Lista: RR.HH. la registró${cuando}. No tienes que hacer nada más.`, tuyo: false };
  }
  const jefe = quienesCon(p.cadena.jefes, p.cadena.etapa);
  if (esperaVistoBueno(p)) {
    const vb = p.cadena.vistoBueno;
    const despues = jefe ? ` Después pasa a ${jefe}.` : ' Después pasa a RR.HH.';
    return { clave: 'visto', texto: `Espera el visto bueno de ${quienesCon(vb?.personas ?? [], vb?.etapa ?? p.vistoBuenoVia)}.${despues}`, tuyo: false };
  }
  if (p.estado === 'solicitado') {
    if (p.cadena.jefes.length > 0) return { clave: 'jefe', texto: `Espera la aprobación de ${jefe}.`, tuyo: false };
    return { clave: 'rrhh', texto: `Espera que ${rrhhCon(p)} la confirme.`, tuyo: false };
  }
  // aprobado_jefe: vale en la asistencia; RR.HH. confirma, se firma la hoja y RR.HH. la registra (ADR-100).
  if (!p.confirmadoEn) {
    const aprobo = p.aprobadoJefePor ? `${nombreParaHoja(nombreDe(p.aprobadoJefePor))} la aprobó y ya vale en tu asistencia. ` : '';
    return { clave: 'rrhh', texto: `${aprobo}Falta que ${rrhhCon(p)} la confirme.`, tuyo: false };
  }
  if (!p.hojaFirmada) {
    const otros = otrosFirmantes(p, zona);
    return {
      clave: 'hoja',
      texto: `Te toca a ti: descarga la hoja, fírmala${otros ? `, hazla firmar por ${otros}` : ''} y envía una foto clara o el PDF.`,
      tuyo: true,
    };
  }
  return { clave: 'registro', texto: `Enviaste la hoja firmada. Falta que ${rrhhCon(p)} la registre.`, tuyo: false };
}

// ---------- La hoja RR.HH.-F-01 ----------

export interface FilaCuadro {
  n: number;
  etapa: string;
  responsable: string;
  cuando: string;
  resultado: string;
  fuerte: boolean;
}

export interface HojaPermiso {
  folio: string;
  fechaSolicitud: string;
  horaSolicitud: string;
  estado: string;
  trabajador: { nombre: string; registro: string; sucursal: string; area: string };
  tipo: string;
  /** "(calificado por RR.HH. al aprobar; solicitado como permiso)" o null. */
  notaTipo: string | null;
  desde: string;
  hasta: string;
  duracion: string;
  saldo: string;
  motivo: string;
  presentado: string;
  correcciones: Array<{ cuando: string; responsable: string; cambios: string[]; razon: string }>;
  cuadro: FilaCuadro[];
  rechazo: string | null;
  firmas: FirmaHoja[];
  impreso: string;
}

/** "OFICINA_CENTRAL" -> "Oficina Central" */
export function nombreSucursalHoja(nombre: string | undefined | null, codigo: string): string {
  if (!nombre) return codigo;
  return nombre
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join(' ');
}

/** El estado que dice el papel: antes de que RR.HH. confirme es un borrador (ADR-100). */
export function estadoHoja(p: PermisoParaDocumento): string {
  if (esperaVistoBueno(p)) return 'Esperando el visto bueno';
  if (p.estado === 'aprobado_jefe') return p.confirmadoEn ? 'Confirmado' : 'Aprobado · por confirmar en RR.HH.';
  if (p.estado === 'aprobado') return 'Registrado';
  if (p.estado === 'solicitado' && p.cadena.jefes.length === 0) return 'Por confirmar en RR.HH.';
  return { solicitado: 'Esperando al jefe de área', rechazado: 'Rechazado', cancelado: 'Cancelado' }[p.estado];
}

function valorCampo(campo: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (campo === 'tipo') return NOMBRE_TIPO_FORMAL[String(v)] ?? String(v);
  if (campo === 'medioDia') return v ? 'Sí' : 'No';
  if (campo === 'mitad') return v === 'manana' ? 'Por la mañana' : v === 'tarde' ? 'Por la tarde' : String(v);
  if (campo === 'minutos') return horasCortas(Number(v));
  if (campo === 'fechaDesde' || campo === 'fechaHasta') {
    const s = String(v);
    return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  }
  return String(v);
}

/**
 * La hoja RR.HH.-F-01, lista para pintar: lo mismo que imprime la web
 * (permiso-detalle.html, .hoja-permiso). `saldo` lo calcula quien la arma,
 * con la previa de vacaciones.
 */
export function hojaPermiso(p: PermisoParaDocumento, opciones: { zona: string; ahora: Date; saldo: string }): HojaPermiso {
  const { zona } = opciones;
  const creado = horaParaErp(new Date(p.creado), zona);
  const folio = String(p.id).padStart(6, '0');
  const tipoCorregido = (p.correcciones ?? []).flatMap((c) => c.cambios).find((x) => x.campo === 'tipo');
  const notaTipo = tipoCorregido
    ? `(rectificado por RR.HH.; solicitado como ${NOMBRE_TIPO_FORMAL[String(tipoCorregido.antes)] ?? String(tipoCorregido.antes)})`
    : p.tipoPedido === 'permiso' && p.tipo !== 'permiso'
      ? '(calificado por RR.HH. al aprobar; solicitado como permiso)'
      : null;

  // Por horas (ADR-096): las de su horario que cubre, en letras.
  let duracion: string;
  if (p.horaDesde) {
    duracion = p.minutos ? `${horasFormal(p.minutos)} (de ${p.horaDesde} a ${p.horaHasta})` : `De ${p.horaDesde} a ${p.horaHasta}`;
  } else {
    const corridos = Math.round((Date.parse(dia(p.fechaHasta)) - Date.parse(dia(p.fechaDesde))) / 86_400_000) + 1;
    const h = p.diasHabiles;
    const base =
      h === null
        ? duracionFormal(p.medioDia && corridos === 1 ? 0.5 : corridos)
        : h === 0.5
          ? duracionFormal(0.5)
          : `${duracionFormal(h)} ${h === 1 ? 'hábil' : 'hábiles'}`;
    duracion = p.medioDia && p.mitad ? `${base} (${p.mitad === 'manana' ? 'por la mañana' : 'por la tarde'})` : base;
  }

  // El cuadro de tramite: sin la fila de la hoja ni la del registro pendiente,
  // que es lo que se hace con ese mismo papel (ADR-100).
  const cuadro = recorridoPermiso(p)
    .filter((h) => h.clave !== 'hoja' && !(h.clave === 'registro' && h.estado !== 'hecho' && h.estado !== 'cortado'))
    .map((h, i): FilaCuadro => {
      const directo = h.clave === 'jefe' && !h.quien;
      const etapas: Record<HitoPermiso['clave'], string> = {
        enviada: 'Solicitud enviada',
        visto: h.titulo,
        jefe: h.titulo,
        rrhh: 'Recursos Humanos (confirmación)',
        hoja: 'Hoja firmada',
        registro: 'Recursos Humanos (registro y archivo)',
        cancelado: 'Cancelado por el solicitante',
      };
      let resultado = 'Pendiente';
      if (h.clave === 'enviada') resultado = 'Enviada';
      else if (directo) resultado = 'Directo a RR.HH.';
      else if (h.estado === 'cortado') resultado = h.clave === 'cancelado' ? 'Cancelado' : 'Rechazado';
      else if (h.estado === 'hecho') resultado = h.clave === 'registro' ? 'Registrado' : h.clave === 'rrhh' ? 'Confirmado' : 'Conforme';
      else if (h.estado === 'actual') resultado = h.clave === 'rrhh' ? 'Por confirmar' : 'En revisión';
      return {
        n: i + 1,
        etapa: etapas[h.clave],
        responsable: h.quien ? nombreParaHoja(h.quien) : '—',
        cuando: h.cuando && !directo ? fechaHoraEn(h.cuando, zona) : '—',
        resultado,
        fuerte: (h.clave === 'registro' || h.clave === 'rrhh') && h.estado === 'hecho',
      };
    });

  return {
    folio,
    fechaSolicitud: `${creado.slice(8, 10)}/${creado.slice(5, 7)}/${creado.slice(0, 4)}`,
    horaSolicitud: creado.slice(11, 16),
    estado: estadoHoja(p),
    trabajador: {
      nombre: p.empleado.nombre,
      registro: p.empleado.pin,
      sucursal: nombreSucursalHoja(p.empleado.sucursal.nombre, p.empleado.sucursal.codigo),
      area: p.cadena.area?.nombre ?? 'Sin área asignada',
    },
    tipo: NOMBRE_TIPO_FORMAL[p.tipo] ?? p.tipo,
    notaTipo,
    desde: `${diaLargo(p.fechaDesde)}${p.horaDesde ? `, ${p.horaDesde}` : ''}`,
    hasta: `${diaLargo(p.fechaHasta)}${p.horaHasta ? `, ${p.horaHasta}` : ''}`,
    duracion,
    saldo: opciones.saldo,
    motivo: p.motivo,
    presentado: `Presentado por: ${nombreDe(p.solicitadoPor)}, el ${creado.slice(8, 10)}/${creado.slice(5, 7)}/${creado.slice(0, 4)} a las ${creado.slice(11, 16)}.`,
    correcciones: (p.correcciones ?? []).map((c) => ({
      cuando: fechaHoraEn(c.cuando, zona),
      responsable: nombreDe(c.por),
      cambios: c.cambios.map((x) => `${ETIQUETA_CAMPO[x.campo] ?? x.campo}: ${valorCampo(x.campo, x.antes)} → ${valorCampo(x.campo, x.despues)}`),
      razon: c.razon,
    })),
    cuadro,
    rechazo: p.rechazoMotivo ? `Fundamento del rechazo: ${p.rechazoMotivo}` : null,
    firmas: firmasPermiso(p, zona),
    impreso: `Impreso el ${fechaHoraEn(opciones.ahora, zona).replace(' ', ' a las ')}`,
  };
}
