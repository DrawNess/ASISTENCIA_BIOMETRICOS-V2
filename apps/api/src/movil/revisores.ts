import { tiene, type UsuarioSesion } from '@asistencia/shared';
import type { PrismaService } from '../prisma/prisma.service';
import type { PermisosAccesoService } from '../auth/permisos-acceso.service';
import type { AreasService } from '../config/areas.service';

/**
 * Quien revisa lo que se hace desde el celular (ADR-066): la cadena de mando
 * de la persona (como los permisos) y quien tenga `marcas.fuera.revisar`
 * (RRHH y el admin de fabrica).
 */
export async function revisoresDe(
  prisma: PrismaService,
  acceso: PermisosAccesoService,
  areas: AreasService,
  empresaId: number,
  empleadoId: number | null,
): Promise<number[]> {
  const cadena = empleadoId ? await areas.cadenaDeMando(empresaId, empleadoId) : [];
  return [...new Set([...cadena, ...(await conPermisoRevisar(prisma, acceso, empresaId))])];
}

/** Los usuarios activos con `marcas.fuera.revisar`. */
export async function conPermisoRevisar(
  prisma: PrismaService,
  acceso: PermisosAccesoService,
  empresaId: number,
): Promise<number[]> {
  const usuarios = await prisma.client.usuario.findMany({
    where: { empresaId, activo: true },
    select: { id: true, empresaId: true, rol: true, canEditMarks: true },
  });
  const ids: number[] = [];
  for (const u of usuarios)
    if ((await acceso.efectivos(u)).includes('marcas.fuera.revisar')) ids.push(u.id);
  return ids;
}

/** Si el usuario puede revisar lo de esta persona. */
export async function puedeRevisar(
  areas: AreasService,
  u: UsuarioSesion,
  empleadoId: number,
): Promise<boolean> {
  if (tiene(u, 'marcas.fuera.revisar')) return true;
  return (await areas.cadenaDeMando(u.empresaId, empleadoId)).includes(u.id);
}

/** Avisos en la campana. */
export async function avisar(
  prisma: PrismaService,
  empresaId: number,
  usuarioIds: number[],
  plantilla: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const ids = [...new Set(usuarioIds)];
  if (!ids.length) return;
  await prisma.client.notificacionOutbox.createMany({
    data: ids.map((id) => ({
      empresaId,
      canal: 'inapp' as const,
      usuarioId: id,
      destinatario: String(id),
      plantilla,
      payload: JSON.parse(JSON.stringify(payload)),
      estado: 'enviado' as const,
      enviadoEn: new Date(),
    })),
  });
}
