import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Desde que dia una persona puede ver su propia asistencia (ADR-076): sin
 * `asistencia.historial`, el 1 del mes en curso (en la zona horaria de la
 * empresa); con el permiso, null = todo. La web y la app apagan la flecha
 * hacia atras; esto es lo que lo garantiza del lado de la API.
 */
export async function primerDiaVisible(prisma: PrismaService, u: UsuarioSesion): Promise<string | null> {
  if (tiene(u, 'asistencia.historial')) return null;
  const empresa = await prisma.client.empresa.findUnique({ where: { id: u.empresaId }, select: { timezone: true } });
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: empresa?.timezone ?? 'America/La_Paz' });
  return `${hoy.slice(0, 7)}-01`;
}

/** El 403 cuando se pide un dia de un mes anterior sin el permiso. */
export const SOLO_RRHH_VE_ANTERIORES = 'Los días de meses anteriores los ve RR.HH.';
