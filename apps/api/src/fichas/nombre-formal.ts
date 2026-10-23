import type { Prisma } from '@asistencia/db';

/**
 * El nombre formal de una persona segun su ficha (ADR-088): "Nombres Apellido paterno
 * Apellido materno". Sin nombres o sin apellido paterno no hay nombre formal.
 */
export function nombreFormal(
  f: { nombres?: string | null; apellidoPaterno?: string | null; apellidoMaterno?: string | null } | null | undefined,
): string | null {
  const nombres = f?.nombres?.trim();
  const paterno = f?.apellidoPaterno?.trim();
  if (!nombres || !paterno) return null;
  return [nombres, paterno, f?.apellidoMaterno?.trim()]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
}

/**
 * Despues de guardar la ficha: el empleado se llama como su ficha en todos lados
 * (pantallas, impresiones, Excel, la app) y su cuenta tambien. Sin nombre formal,
 * vuelve al nombre del biometrico. Dentro de la misma transaccion que la ficha.
 */
export async function sincronizarNombre(tx: Prisma.TransactionClient, empleadoId: number): Promise<void> {
  const e = await tx.empleado.findUnique({
    where: { id: empleadoId },
    select: {
      nombre: true,
      nombreBiometrico: true,
      ficha: { select: { nombres: true, apellidoPaterno: true, apellidoMaterno: true } },
      usuario: { select: { id: true } },
    },
  });
  if (!e) return;
  const nombre = nombreFormal(e.ficha) ?? e.nombreBiometrico ?? e.nombre;
  if (nombre === e.nombre) return;
  await tx.empleado.update({ where: { id: empleadoId }, data: { nombre } });
  if (e.usuario) await tx.usuario.update({ where: { id: e.usuario.id }, data: { nombreCompleto: nombre } });
}
