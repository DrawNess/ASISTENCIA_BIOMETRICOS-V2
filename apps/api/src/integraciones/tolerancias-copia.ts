import type { ToleranciasDiaErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { erpConfigurado, leerAjusteErp } from './ajuste-erp';

/** La copia de los dias con tolerancia del ERP (ADR-134) y como salio la ultima consulta. */
export const CLAVE_COPIA_TOLERANCIAS = 'integracion.erpnext.tolerancias_dia';
export const CLAVE_ESTADO_TOLERANCIAS = 'integracion.erpnext.tolerancias_dia.estado';

export interface CopiaToleranciasDia {
  tolerancias: ToleranciasDiaErp;
  recibido: string;
}

export interface EstadoToleranciasDia {
  consultado: string;
  ok: boolean;
  error: string | null;
  version: string | null;
}

export async function leerCopiaToleranciasDia(prisma: PrismaService, empresaId: number): Promise<CopiaToleranciasDia | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_TOLERANCIAS } } });
  const v = fila?.valor as unknown as CopiaToleranciasDia | undefined;
  return v && v.tolerancias && Array.isArray(v.tolerancias.tolerancias) ? v : null;
}

export async function leerEstadoToleranciasDia(prisma: PrismaService, empresaId: number): Promise<EstadoToleranciasDia | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_TOLERANCIAS } } });
  return (fila?.valor as unknown as EstadoToleranciasDia | undefined) ?? null;
}

/**
 * Los dias con tolerancia del ERP que rigen: con la integracion prendida y copia. Como los
 * asuetos, no dependen de «Tomar los ajustes de asistencia del ERP».
 */
export async function toleranciasDiaDelErp(prisma: PrismaService, empresaId: number): Promise<ToleranciasDiaErp['tolerancias']> {
  if (!erpConfigurado()) return [];
  if (!(await leerAjusteErp(prisma, empresaId)).activa) return [];
  return (await leerCopiaToleranciasDia(prisma, empresaId))?.tolerancias.tolerancias ?? [];
}
