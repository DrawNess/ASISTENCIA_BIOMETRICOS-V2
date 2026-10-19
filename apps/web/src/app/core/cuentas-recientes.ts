/**
 * Las cuentas con las que se entró desde este navegador (2026-10-19), para
 * "Cambiar de cuenta" y para que el login ofrezca entrar como alguna de
 * ellas escribiendo solo la contraseña. Solo el correo y el nombre: nada
 * sensible, y se pueden quitar una por una.
 */
export interface CuentaReciente {
  email: string;
  nombre: string;
  /** Cuándo entró por última vez (ISO). */
  usada: string;
}

const CLAVE = 'asistencia.cuentas';
const MAXIMO = 4;

export function cuentasRecientes(): CuentaReciente[] {
  try {
    const crudo = localStorage.getItem(CLAVE);
    const lista = crudo ? (JSON.parse(crudo) as unknown) : [];
    if (!Array.isArray(lista)) return [];
    return lista.filter((c): c is CuentaReciente => !!c && typeof c.email === 'string' && typeof c.nombre === 'string');
  } catch {
    return [];
  }
}

export function recordarCuenta(cuenta: { email: string; nombre: string | null | undefined }): void {
  const email = cuenta.email.trim().toLowerCase();
  const resto = cuentasRecientes().filter((c) => c.email !== email);
  guardar([{ email, nombre: cuenta.nombre?.trim() || '', usada: new Date().toISOString() }, ...resto].slice(0, MAXIMO));
}

export function olvidarCuenta(email: string): CuentaReciente[] {
  const lista = cuentasRecientes().filter((c) => c.email !== email);
  guardar(lista);
  return lista;
}

function guardar(lista: CuentaReciente[]): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(lista));
  } catch {
    // sin localStorage (modo privado estricto): no pasa nada, solo no se recuerda
  }
}
