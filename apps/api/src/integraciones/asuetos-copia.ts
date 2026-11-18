import { indiceAsuetos, type AsuetoErp, type AsuetosErp, type ReglasAsuetosErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { erpConfigurado, leerAjusteErp } from './ajuste-erp';

/** La copia de los asuetos del ERP (2026-11-18): todos los aprobados, tambien los pasados. */
export const CLAVE_COPIA_ASUETOS = 'integracion.erpnext.asuetos';
/** Como salio la ultima consulta, para la pantalla. */
export const CLAVE_ESTADO_ASUETOS = 'integracion.erpnext.asuetos.estado';

export interface CopiaAsuetos {
  asuetos: AsuetosErp;
  recibido: string;
}

export interface EstadoAsuetos {
  consultado: string;
  ok: boolean;
  error: string | null;
  version: string | null;
}

export async function leerCopiaAsuetos(prisma: PrismaService, empresaId: number): Promise<CopiaAsuetos | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_ASUETOS } } });
  const v = fila?.valor as unknown as CopiaAsuetos | undefined;
  return v && v.asuetos && Array.isArray(v.asuetos.asuetos) ? v : null;
}

export async function leerEstadoAsuetos(prisma: PrismaService, empresaId: number): Promise<EstadoAsuetos | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_ASUETOS } } });
  return (fila?.valor as unknown as EstadoAsuetos | undefined) ?? null;
}

/**
 * El asueto de cada persona cada dia, si la integracion esta prendida y hay copia; si
 * no, null. A diferencia de los demas ajustes del ERP, no depende de «Tomar los ajustes
 * de asistencia del ERP»: un asueto aprobado en el ERP vale siempre.
 */
export async function asuetosVigentes(prisma: PrismaService, empresaId: number): Promise<AsuetosVigentes | null> {
  if (!erpConfigurado()) return null;
  const a = await leerAjusteErp(prisma, empresaId);
  if (!a.activa) return null;
  const copia = await leerCopiaAsuetos(prisma, empresaId);
  if (!copia || copia.asuetos.asuetos.length === 0) return null;
  return { de: indiceAsuetos(copia.asuetos.asuetos), reglas: copia.asuetos.reglas };
}

export interface AsuetosVigentes {
  de: (empleado: string | null, fecha: string) => AsuetoErp | null;
  reglas: ReglasAsuetosErp;
}
