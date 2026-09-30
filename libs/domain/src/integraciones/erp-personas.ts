/**
 * Emparejar las fichas de la app con los empleados de un ERP (ADR-047).
 *
 * No hay un dato común entre los dos sistemas: la ficha tiene el nombre corto
 * del biométrico ("Nombre.Apellido") y el ERP el nombre legal completo. Esto
 * propone parejas por nombre; siempre las confirma una persona de RRHH.
 * Varias fichas (una por sucursal donde se enroló la persona) pueden ir al
 * mismo empleado del ERP.
 */

export interface FichaParaEmparejar {
  empleadoId: number;
  /** Nombre corto del biométrico: "Juan.Perez", "Juan Carlos", "JuanPerez". */
  nombre: string;
}

export interface EmpleadoErp {
  /** Identificador del ERP ("HR-EMP-00001"). */
  id: string;
  /** Nombre legal completo ("JUAN CARLOS PEREZ MAMANI"). */
  nombre: string;
}

export type EstadoSugerencia = 'unica' | 'dudosa' | 'sin_pareja';

export interface Sugerencia {
  empleadoId: number;
  estado: EstadoSugerencia;
  /** La propuesta, si hay una sola (o quedó una por descarte). */
  sugerido: string | null;
  /** Candidatas con su puntaje (0 a 1), de mejor a peor. */
  candidatos: Array<{ id: string; puntaje: number }>;
  /** La propuesta salió por descarte: la otra candidata ya la tomó otra ficha. */
  porDescarte: boolean;
}

/** Minúsculas, sin tildes, en palabras de 2 letras o más. */
export function palabras(texto: string): string[] {
  return (texto ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((p) => p.length >= 2);
}

/** Parecido entre dos palabras, de 0 a 1 (1 - distancia de edición / largo). */
export function parecido(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  let previa = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const actual = [i];
    for (let j = 1; j <= n; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      actual[j] = Math.min(actual[j - 1]! + 1, previa[j]! + 1, previa[j - 1]! + costo);
    }
    previa = actual;
  }
  return 1 - previa[n]! / Math.max(m, n);
}

const UMBRAL_PALABRA = 0.8;

/** Qué tan bien aparece una palabra de la ficha entre las del ERP. */
function aparece(palabra: string, delErp: string[]): number {
  let mejor = 0;
  for (const p of delErp) mejor = Math.max(mejor, parecido(palabra, p));
  // Nombre pegado: "juanperez" = "juan" + "perez" (en orden, no necesariamente seguidas)
  for (let i = 0; i < delErp.length; i++) {
    for (let j = i + 1; j < delErp.length; j++) {
      if (palabra === delErp[i]! + delErp[j]!) return 1;
    }
  }
  return mejor >= UMBRAL_PALABRA ? mejor : 0;
}

/**
 * Puntaje de 0 a 1: todas las palabras de la ficha tienen que aparecer en el
 * nombre del ERP (exactas, con un error de tipeo o pegadas). Una que falte da 0.
 */
export function puntajeNombre(nombreFicha: string, nombreErp: string): number {
  const deLaFicha = palabras(nombreFicha);
  const delErp = palabras(nombreErp);
  if (!deLaFicha.length || !delErp.length) return 0;
  let suma = 0;
  for (const p of deLaFicha) {
    const v = aparece(p, delErp);
    if (v === 0) return 0;
    suma += v;
  }
  return Math.round((suma / deLaFicha.length) * 1000) / 1000;
}

const EMPATE = 0.01;

/**
 * Una sugerencia por ficha. Con una sola candidata (o una clara ganadora) es
 * "unica". Si empatan varias, se descartan las que otra ficha ya tomó como
 * única; si queda una, es "unica" por descarte. Si no, "dudosa".
 */
export function sugerirVinculos(fichas: FichaParaEmparejar[], erp: EmpleadoErp[]): Sugerencia[] {
  const base = fichas.map((f) => {
    const candidatos = erp
      .map((e) => ({ id: e.id, puntaje: puntajeNombre(f.nombre, e.nombre) }))
      .filter((c) => c.puntaje > 0)
      .sort((a, b) => b.puntaje - a.puntaje || a.id.localeCompare(b.id));
    const empatados = candidatos.filter((c) => c.puntaje >= (candidatos[0]?.puntaje ?? 0) - EMPATE);
    return { f, candidatos, empatados };
  });

  const tomadas = new Set(base.filter((b) => b.empatados.length === 1).map((b) => b.empatados[0]!.id));

  return base.map(({ f, candidatos, empatados }): Sugerencia => {
    if (!candidatos.length) {
      return { empleadoId: f.empleadoId, estado: 'sin_pareja', sugerido: null, candidatos, porDescarte: false };
    }
    if (empatados.length === 1) {
      return { empleadoId: f.empleadoId, estado: 'unica', sugerido: empatados[0]!.id, candidatos, porDescarte: false };
    }
    const libres = empatados.filter((c) => !tomadas.has(c.id));
    if (libres.length === 1) {
      return { empleadoId: f.empleadoId, estado: 'unica', sugerido: libres[0]!.id, candidatos, porDescarte: true };
    }
    return { empleadoId: f.empleadoId, estado: 'dudosa', sugerido: null, candidatos, porDescarte: false };
  });
}

// ---------- nombre completo ----------

/** Partículas que van pegadas al apellido que sigue ("de Gutierrez", "del Carpio"). */
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'vda', 'vda.']);

/**
 * "JUAN DE LA CRUZ" -> "Juan de la Cruz". En un apellido la partícula va en
 * minúscula aunque esté al principio ("de Gutierrez").
 */
export function nombrePropio(texto: string, esApellido = false): string {
  return (texto ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i) => {
      const min = p.toLocaleLowerCase('es');
      if ((i > 0 || esApellido) && PARTICULAS.has(min)) return min;
      return min.charAt(0).toLocaleUpperCase('es') + min.slice(1);
    })
    .join(' ');
}

export interface NombreSeparado {
  nombres: string | null;
  apellidoPaterno: string | null;
  apellidoMaterno: string | null;
}

/**
 * Separa un nombre legal completo (el ERP lo guarda todo junto) en nombres y
 * dos apellidos: las dos últimas partes son los apellidos y el resto los
 * nombres. Las partículas van con el apellido que sigue:
 * "ANA VALDEZ DE ROJAS" -> Ana · Valdez · de Rojas.
 * Es una propuesta: RRHH la ve en la vista previa antes de aplicarla.
 */
export function separarNombre(completo: string): NombreSeparado {
  const crudas = (completo ?? '').trim().split(/\s+/).filter(Boolean);
  const partes: string[] = [];
  let pendiente = '';
  for (const p of crudas) {
    if (PARTICULAS.has(p.toLocaleLowerCase('es'))) {
      pendiente = pendiente ? `${pendiente} ${p}` : p;
      continue;
    }
    partes.push(pendiente ? `${pendiente} ${p}` : p);
    pendiente = '';
  }
  if (pendiente) partes.push(pendiente);

  const n = (s: string | undefined) => (s ? nombrePropio(s) : null);
  const ap = (s: string | undefined) => (s ? nombrePropio(s, true) : null);
  if (partes.length === 0) return { nombres: null, apellidoPaterno: null, apellidoMaterno: null };
  if (partes.length === 1) return { nombres: n(partes[0]), apellidoPaterno: null, apellidoMaterno: null };
  if (partes.length === 2) return { nombres: n(partes[0]), apellidoPaterno: ap(partes[1]), apellidoMaterno: null };
  return {
    nombres: n(partes.slice(0, -2).join(' ')),
    apellidoPaterno: ap(partes[partes.length - 2]),
    apellidoMaterno: ap(partes[partes.length - 1]),
  };
}

// ---------- valores del ERP (Frappe HR) a los de la ficha ----------

const GENERO: Record<string, 'femenino' | 'masculino' | 'otro'> = {
  female: 'femenino',
  male: 'masculino',
  femenino: 'femenino',
  masculino: 'masculino',
};

export function generoDesdeErp(v: string | null | undefined): 'femenino' | 'masculino' | 'otro' | null {
  if (!v) return null;
  return GENERO[v.trim().toLowerCase()] ?? 'otro';
}

const ESTADO_CIVIL: Record<string, string> = {
  single: 'Soltero',
  married: 'Casado',
  divorced: 'Divorciado',
  widowed: 'Viudo',
};

export function estadoCivilDesdeErp(v: string | null | undefined): string | null {
  if (!v) return null;
  return ESTADO_CIVIL[v.trim().toLowerCase()] ?? null;
}

const CONTRATO: Record<string, string> = {
  'full-time': 'Indefinido',
  contract: 'Plazo fijo',
  piecework: 'Por obra',
  intern: 'Pasantia',
  apprentice: 'Pasantia',
};

export function tipoContratoDesdeErp(v: string | null | undefined): string | null {
  if (!v) return null;
  return CONTRATO[v.trim().toLowerCase()] ?? null;
}

/**
 * El cargo del ERP con el nombre que tiene en el catalogo del organigrama:
 * se compara sin mayusculas, tildes ni espacios de mas ("LIDER DE
 * TRANSFORMACION ORGANIZACIONAL" = "Lider de Transformacion Organizacional"
 * con tildes). null si el catalogo no lo tiene (ADR-052).
 */
export function cargoDelCatalogo(cargo: string | null | undefined, catalogo: string[]): string | null {
  const clave = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!cargo?.trim()) return null;
  const buscado = clave(cargo);
  return catalogo.find((c) => clave(c) === buscado) ?? null;
}
