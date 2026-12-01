import type { CorreccionErp, CorreccionesErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { erpConfigurado, leerAjusteErp } from './ajuste-erp';

/** La copia de las correcciones de marca del ERP (ADR-136) y como salio la ultima consulta. */
export const CLAVE_COPIA_CORRECCIONES = 'integracion.erpnext.correcciones';
export const CLAVE_ESTADO_CORRECCIONES = 'integracion.erpnext.correcciones.estado';

export interface CopiaCorrecciones {
  correcciones: CorreccionesErp;
  recibido: string;
}

export interface EstadoCorrecciones {
  consultado: string;
  ok: boolean;
  error: string | null;
  version: string | null;
}

export async function leerCopiaCorrecciones(prisma: PrismaService, empresaId: number): Promise<CopiaCorrecciones | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_CORRECCIONES } } });
  const v = fila?.valor as unknown as CopiaCorrecciones | undefined;
  return v && v.correcciones && Array.isArray(v.correcciones.correcciones) ? v : null;
}

export async function leerEstadoCorrecciones(prisma: PrismaService, empresaId: number): Promise<EstadoCorrecciones | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_CORRECCIONES } } });
  return (fila?.valor as unknown as EstadoCorrecciones | undefined) ?? null;
}

/**
 * Las correcciones del ERP que rigen (con la integracion prendida y copia) y la version que
 * se aplico: el ERP la lee en `/reportes` (`ajustesErp`) para no volver a ponerlas encima.
 */
export async function correccionesVigentes(prisma: PrismaService, empresaId: number): Promise<{ version: string; lista: CorreccionErp[] } | null> {
  if (!erpConfigurado()) return null;
  if (!(await leerAjusteErp(prisma, empresaId)).activa) return null;
  const copia = await leerCopiaCorrecciones(prisma, empresaId);
  return copia ? { version: copia.correcciones.version, lista: copia.correcciones.correcciones } : null;
}
