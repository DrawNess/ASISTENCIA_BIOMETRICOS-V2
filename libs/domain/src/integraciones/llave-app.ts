/**
 * Llave para que otro sistema (el ERP) lea la app (ADR-118).
 *
 * Viaja en cada pedido, igual que la del ERP: `Authorization: token <clave>:<secreto>`.
 * No hay login ni sesion. La llave solo abre las rutas de `/integracion`, que son
 * de lectura, y de esas solo las de su lista de alcances.
 */

/** Lo que una llave puede leer. Lo que no esta en su lista responde 403. */
export const ALCANCES_LLAVE = [
  {
    clave: 'asistencia',
    label: 'Asistencia',
    descripcion: 'El reporte de asistencia por día: horario esperado, marcas, atrasos y faltas.',
  },
  {
    clave: 'personal',
    label: 'Personal',
    descripcion: 'La lista de personas: si está activa, su código del ERP, su correo corporativo y el biométrico donde marca. Sin más datos de la ficha.',
  },
  {
    clave: 'permisos',
    label: 'Permisos',
    descripcion: 'Las solicitudes de permiso y de vacación con su estado, sus fechas y quién las aprobó.',
  },
  {
    clave: 'adelantos',
    label: 'Anticipos y préstamos',
    descripcion: 'Las solicitudes de anticipo y de préstamo con su estado, sus montos y lo que debe cada persona.',
  },
  {
    clave: 'vacaciones',
    label: 'Saldos de vacaciones',
    descripcion: 'El saldo de vacaciones de cada persona y la cuenta previa de una solicitud.',
  },
  {
    clave: 'marcas_celular',
    label: 'Marcas del celular',
    descripcion: 'Una marca hecha con el celular: la hora, la ubicación, el comentario y la foto.',
  },
  {
    clave: 'horarios',
    label: 'Horarios y feriados',
    descripcion: 'Los horarios semanales con sus turnos y los feriados. Hace falta solo para la carga inicial del ERP.',
  },
] as const;

export type AlcanceLlave = (typeof ALCANCES_LLAVE)[number]['clave'];

const CLAVES_ALCANCE = new Set<string>(ALCANCES_LLAVE.map((a) => a.clave));

export function esAlcanceLlave(v: unknown): v is AlcanceLlave {
  return typeof v === 'string' && CLAVES_ALCANCE.has(v);
}

/** `asis_` y 24 hexadecimales: el nombre publico de la llave (se puede mostrar). */
export const CLAVE_LLAVE_RE = /^asis_[0-9a-f]{24}$/;
/** 32 bytes al azar en base64url (43 caracteres): solo se muestra al crearla. */
export const SECRETO_LLAVE_RE = /^[A-Za-z0-9_-]{43}$/;

export interface CabeceraLlave {
  clave: string;
  secreto: string;
}

/**
 * Lee `Authorization: token <clave>:<secreto>`. Devuelve null si no es
 * exactamente eso: otro esquema (Bearer, Basic), espacios de mas, o una clave
 * o un secreto con otra forma. Asi lo que no parece una llave ni se busca.
 */
export function leerCabeceraLlave(valor: unknown): CabeceraLlave | null {
  if (typeof valor !== 'string' || valor.length > 200) return null;
  const m = /^token ([^\s:]+):([^\s:]+)$/i.exec(valor);
  if (!m) return null;
  const [, clave, secreto] = m;
  if (!clave || !secreto || !CLAVE_LLAVE_RE.test(clave) || !SECRETO_LLAVE_RE.test(secreto)) return null;
  return { clave, secreto };
}

export type MotivoLlave = 'revocada' | 'vencida';

/** Por que una llave ya no vale en ese momento; null si vale. */
export function llaveSinEfecto(
  llave: { revocada: Date | null; expira: Date | null },
  ahora: Date,
): MotivoLlave | null {
  if (llave.revocada) return 'revocada';
  if (llave.expira && llave.expira.getTime() <= ahora.getTime()) return 'vencida';
  return null;
}

/**
 * Limite de pedidos por ventana fija, en memoria. `pasar` cuenta el pedido y
 * dice si entra; `segundosParaVolver` es para la cabecera Retry-After.
 */
export class LimiteDePedidos {
  private readonly cuentas = new Map<string, { n: number; hasta: number }>();

  constructor(
    private readonly maximo: number,
    private readonly ventanaMs: number,
  ) {}

  pasar(quien: string, ahora: number): boolean {
    const c = this.cuentas.get(quien);
    if (!c || c.hasta <= ahora) {
      if (this.cuentas.size > 5000) this.limpiar(ahora);
      this.cuentas.set(quien, { n: 1, hasta: ahora + this.ventanaMs });
      return true;
    }
    c.n += 1;
    return c.n <= this.maximo;
  }

  segundosParaVolver(quien: string, ahora: number): number {
    const c = this.cuentas.get(quien);
    return c && c.hasta > ahora ? Math.ceil((c.hasta - ahora) / 1000) : 0;
  }

  private limpiar(ahora: number): void {
    for (const [k, c] of this.cuentas) if (c.hasta <= ahora) this.cuentas.delete(k);
  }
}

/**
 * Que campos de una respuesta salen por la integracion: `true` deja el valor
 * entero; un objeto deja solo esas claves (y se aplica a cada elemento si el
 * valor es una lista).
 */
export type FormaLectura = true | { readonly [campo: string]: FormaLectura };

/**
 * Deja de `valor` solo lo que dice `forma`. Lo que el ERP no usa no viaja: asi
 * una respuesta que crece en la app (un campo nuevo de la ficha, por ejemplo)
 * no sale sola por la integracion.
 */
export function recortar(valor: unknown, forma: FormaLectura): unknown {
  if (forma === true || valor === null || valor === undefined) return valor;
  if (Array.isArray(valor)) return valor.map((v) => recortar(v, forma));
  // Un texto o un numero donde se esperaba un objeto (la sucursal viene a veces como nombre) pasa igual.
  if (typeof valor !== 'object') return valor;
  const origen = valor as Record<string, unknown>;
  const salida: Record<string, unknown> = {};
  for (const [campo, sub] of Object.entries(forma)) {
    if (campo in origen) salida[campo] = recortar(origen[campo], sub);
  }
  return salida;
}
