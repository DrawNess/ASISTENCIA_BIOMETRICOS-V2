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
  /**
   * Miniatura de la foto de perfil (JPEG de 96 px como data URL), para que el login
   * la muestre sin sesión (2026-10-23): /empleados/:id/foto pide sesión.
   */
  foto?: string | null;
  /** La URL de la foto con la que se hizo la miniatura: si cambia, se vuelve a hacer. */
  fotoUrl?: string | null;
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
  const todas = cuentasRecientes();
  const previa = todas.find((c) => c.email === email);
  const resto = todas.filter((c) => c.email !== email);
  guardar(
    [
      // la miniatura de la foto se conserva; sincronizarFotoCuenta la renueva si cambió
      { email, nombre: cuenta.nombre?.trim() || '', usada: new Date().toISOString(), foto: previa?.foto ?? null, fotoUrl: previa?.fotoUrl ?? null },
      ...resto,
    ].slice(0, MAXIMO),
  );
}

/**
 * Mantiene al día la miniatura de la foto de una cuenta recordada. Se llama con
 * sesión (al entrar y al cargar el shell): solo vuelve a bajar la foto si su URL
 * cambió (la URL lleva ?v= con la versión), y la guarda chiquita en localStorage.
 */
export async function sincronizarFotoCuenta(u: { email: string; fotoUrl?: string | null } | null | undefined): Promise<void> {
  if (!u) return;
  const email = u.email.trim().toLowerCase();
  const cuenta = cuentasRecientes().find((c) => c.email === email);
  const actual = u.fotoUrl ?? null;
  if (!cuenta || (cuenta.fotoUrl ?? null) === actual) return;
  const foto = actual ? await miniatura(actual) : null;
  guardar(cuentasRecientes().map((c) => (c.email === email ? { ...c, foto, fotoUrl: actual } : c)));
}

/** La foto, recortada al cuadrado y en 96 px, como data URL JPEG (unos 3 KB). */
async function miniatura(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) return null;
    const imagen = await createImageBitmap(await r.blob());
    const LADO = 96;
    const lienzo = document.createElement('canvas');
    lienzo.width = LADO;
    lienzo.height = LADO;
    const ctx = lienzo.getContext('2d');
    if (!ctx) return null;
    const lado = Math.min(imagen.width, imagen.height);
    ctx.drawImage(imagen, (imagen.width - lado) / 2, (imagen.height - lado) / 2, lado, lado, 0, 0, LADO, LADO);
    imagen.close();
    return lienzo.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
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
