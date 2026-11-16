/**
 * Los permisos de la app que define el ERP (ADR-119). La app tiene un catalogo
 * fijo y cada empresa guarda solo lo que difiere de fabrica; el ERP manda lo
 * mismo, tambien solo las diferencias, dentro de la copia de ajustes. De ahi
 * la app toma unicamente las claves que le deja gobernar (las «gobernadas»):
 * lo demas —el grupo Sistema y lo que tiene candado— sigue siendo suyo.
 *
 * Este archivo no conoce el catalogo (vive en @asistencia/shared): trabaja con
 * claves como texto y recibe de afuera cuales son las gobernadas.
 */

/** Un permiso prendido o apagado respecto de fabrica. */
export type CambiosPermisos = Record<string, boolean>;

/** Lo que manda el ERP: cambios por rol y excepciones por persona (codigo de empleado del ERP). */
export interface PermisosAppErp {
  roles: Record<string, CambiosPermisos>;
  personas: Record<string, CambiosPermisos>;
}

/** Los ajustes de permisos como los guarda la app: por rol y por id de usuario. */
export interface JuegoPermisos {
  roles: Record<string, CambiosPermisos | undefined>;
  usuarios: Record<string, CambiosPermisos | undefined>;
}

const MAX_CLAVE = 80;

/**
 * Lee el bloque `app_permissions` de la respuesta del ERP. null o ausente =
 * este ERP no define los permisos: rigen los de la app. Un rol o una clave que
 * la app no conoce no rompe nada (se filtran despues contra el catalogo); un
 * valor que no es si/no si, porque no se puede adivinar que quiso decir.
 * Devuelve el texto del error en vez de lanzar: quien llama decide.
 */
export function leerPermisosApp(v: unknown, roles: readonly string[]): { ok: true; permisos: PermisosAppErp | null } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, permisos: null };
  if (typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'app_permissions: no es un objeto' };
  const m = v as Record<string, unknown>;
  const salida: PermisosAppErp = { roles: {}, personas: {} };
  for (const [campo, destino, filtro] of [
    ['roles', salida.roles, (k: string) => roles.includes(k)],
    ['employees', salida.personas, (k: string) => k.trim().length > 0 && k.length <= 140],
  ] as const) {
    const grupo = m[campo];
    if (grupo === undefined || grupo === null) continue;
    if (typeof grupo !== 'object' || Array.isArray(grupo)) return { ok: false, error: `app_permissions.${campo}: no es un objeto` };
    for (const [quien, cambios] of Object.entries(grupo as Record<string, unknown>)) {
      if (!filtro(quien)) continue;
      if (cambios === null || typeof cambios !== 'object' || Array.isArray(cambios)) {
        return { ok: false, error: `app_permissions.${campo}.${quien}: no es un objeto` };
      }
      const limpio: CambiosPermisos = {};
      for (const [clave, valor] of Object.entries(cambios as Record<string, unknown>)) {
        if (clave.length === 0 || clave.length > MAX_CLAVE) continue;
        // Frappe guarda las casillas como 0 y 1.
        if (valor === true || valor === 1) limpio[clave] = true;
        else if (valor === false || valor === 0) limpio[clave] = false;
        else return { ok: false, error: `app_permissions.${campo}.${quien}.${clave}: tiene que ser verdadero o falso` };
      }
      if (Object.keys(limpio).length > 0) destino[quien.trim()] = limpio;
    }
  }
  return { ok: true, permisos: salida };
}

function soloLas(cambios: CambiosPermisos | undefined, pasa: (clave: string) => boolean): CambiosPermisos {
  return Object.fromEntries(Object.entries(cambios ?? {}).filter(([clave]) => pasa(clave)));
}

/**
 * Los ajustes que rigen cuando el ERP define los permisos: de las claves
 * gobernadas vale SOLO lo del ERP (lo que la app tenia guardado para esas
 * claves no se borra, queda dormido hasta que el ERP devuelva el control); del
 * resto vale lo de la app.
 */
export function mezclarPermisos(propios: JuegoPermisos, delErp: JuegoPermisos, gobernadas: ReadonlySet<string>): JuegoPermisos {
  const mezclar = (a: JuegoPermisos['roles'], b: JuegoPermisos['roles']): Record<string, CambiosPermisos> => {
    const salida: Record<string, CambiosPermisos> = {};
    for (const quien of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const junto = { ...soloLas(a[quien], (c) => !gobernadas.has(c)), ...soloLas(b[quien], (c) => gobernadas.has(c)) };
      if (Object.keys(junto).length > 0) salida[quien] = junto;
    }
    return salida;
  };
  return { roles: mezclar(propios.roles, delErp.roles), usuarios: mezclar(propios.usuarios, delErp.usuarios) };
}

/**
 * Lo que se guarda cuando alguien edita los permisos en la app mientras rige
 * el ERP: de lo que mando la pantalla solo entran las claves que NO gobierna
 * el ERP; las gobernadas quedan como la app las tenia guardadas.
 */
export function guardarSinLasDelErp(entrada: JuegoPermisos, guardado: JuegoPermisos, gobernadas: ReadonlySet<string>): JuegoPermisos {
  return mezclarPermisos(entrada, guardado, gobernadas);
}

/** Las excepciones del ERP llegan por codigo de empleado: se pasan al id de usuario de cada cuenta de esa persona. */
export function personasAUsuarios(personas: PermisosAppErp['personas'], usuariosDe: (codigo: string) => readonly number[]): JuegoPermisos['usuarios'] {
  const salida: Record<string, CambiosPermisos> = {};
  for (const [codigo, cambios] of Object.entries(personas)) {
    for (const id of usuariosDe(codigo)) salida[String(id)] = { ...(salida[String(id)] ?? {}), ...cambios };
  }
  return salida;
}
