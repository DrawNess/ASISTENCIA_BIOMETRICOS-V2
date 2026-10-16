/**
 * La foto de perfil corporativa (EmpleadoFoto) se muestra por la ruta que guarda
 * la ficha en foto_url, con ?v= para que el navegador la renueve cuando cambia.
 * Estas piezas la suman a cualquier consulta: a un empleado (FICHA_FOTO) o a un
 * usuario por su empleado (EMPLEADO_FOTO, USUARIO_CON_FOTO y conFoto).
 */
export const FICHA_FOTO = { ficha: { select: { fotoUrl: true } } } as const;

export const EMPLEADO_FOTO = { empleado: { select: FICHA_FOTO } } as const;

/** Usuario con su foto, para autores, comentarios, invitados y asignados. */
export const USUARIO_CON_FOTO = { id: true, nombreCompleto: true, email: true, ...EMPLEADO_FOTO } as const;

type ConFicha = { ficha: { fotoUrl: string | null } | null } | null | undefined;

/** La foto de un empleado traido con FICHA_FOTO. */
export function fotoDeEmpleado(e: ConFicha): string | null {
  return e?.ficha?.fotoUrl ?? null;
}

/** La foto de un usuario traido con EMPLEADO_FOTO. */
export function fotoDeUsuario(u: { empleado?: ConFicha } | null | undefined): string | null {
  return fotoDeEmpleado(u?.empleado);
}

/** Un usuario de USUARIO_CON_FOTO, plano: { id, nombreCompleto, email, fotoUrl }. */
export function conFoto(u: { id: number; nombreCompleto: string | null; email: string; empleado?: ConFicha }) {
  return { id: u.id, nombreCompleto: u.nombreCompleto, email: u.email, fotoUrl: fotoDeUsuario(u) };
}
