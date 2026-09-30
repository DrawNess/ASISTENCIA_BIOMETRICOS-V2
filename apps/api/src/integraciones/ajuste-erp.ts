import type { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';

/** La configuracion de la integracion en la tabla `ajuste` (ADR-047 a 051). */
export const CLAVE_AJUSTE_ERP = 'integracion.erpnext';

export interface AjusteErp {
  activa: boolean;
  compania: string | null;
  /** Traer los cambios del ERP solo, cada tanto (fase 1b). */
  automatico: boolean;
  /** Mandar las marcas al ERP: todo el historial y las nuevas (fase 2). */
  marcas: boolean;
  /** Mandar el dia calculado al ERP como asistencia (fase 3). */
  asistencia: boolean;
  /** Mandar los permisos aprobados al ERP como licencias (fase 4). */
  permisos: boolean;
}

/** Hay direccion y clave del ERP en el servidor. */
export function erpConfigurado(): boolean {
  return !!(config.erp.url && config.erp.apiKey && config.erp.apiSecret);
}

export async function leerAjusteErp(prisma: PrismaService, empresaId: number): Promise<AjusteErp> {
  const fila = await prisma.client.ajuste.findUnique({
    where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE_ERP } },
  });
  const v = (fila?.valor ?? {}) as Partial<AjusteErp>;
  return {
    activa: v.activa === true,
    compania: typeof v.compania === 'string' ? v.compania : null,
    automatico: v.automatico === true,
    marcas: v.marcas === true,
    asistencia: v.asistencia === true,
    permisos: v.permisos === true,
  };
}

/** La integracion corre para esta empresa: el servidor tiene la clave y el admin la prendio. */
export async function erpActivo(prisma: PrismaService, empresaId: number): Promise<boolean> {
  return erpConfigurado() && (await leerAjusteErp(prisma, empresaId)).activa;
}
