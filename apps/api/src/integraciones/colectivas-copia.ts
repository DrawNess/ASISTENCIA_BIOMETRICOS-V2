import type { ColectivasErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { erpConfigurado, leerAjusteErp } from './ajuste-erp';

/** La copia de las vacaciones colectivas del ERP (2026-11-18) y la version ya registrada en la app. */
export const CLAVE_COPIA_COLECTIVAS = 'integracion.erpnext.colectivas';
export const CLAVE_ESTADO_COLECTIVAS = 'integracion.erpnext.colectivas.estado';

export interface CopiaColectivas {
  colectivas: ColectivasErp;
  recibido: string;
  /** La version que ya se paso a la app (permisos creados y anulados); null si falta. */
  registrada: string | null;
}

export interface ResultadoColectivas {
  cuando: string;
  nuevas: number;
  anuladas: number;
  permisos: number;
  permisosAnulados: number;
  /** Codigos del ERP sin ficha en la app: a esas personas no se les registra nada. */
  sinFicha: string[];
}

export interface EstadoColectivas {
  consultado: string;
  ok: boolean;
  error: string | null;
  version: string | null;
  ultimo?: ResultadoColectivas | null;
}

export async function leerCopiaColectivas(prisma: PrismaService, empresaId: number): Promise<CopiaColectivas | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_COLECTIVAS } } });
  const v = fila?.valor as unknown as CopiaColectivas | undefined;
  return v && v.colectivas && Array.isArray(v.colectivas.colectivas) ? v : null;
}

export async function leerEstadoColectivas(prisma: PrismaService, empresaId: number): Promise<EstadoColectivas | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_COLECTIVAS } } });
  return (fila?.valor as unknown as EstadoColectivas | undefined) ?? null;
}

/**
 * Si las vacaciones colectivas vienen del ERP: la integracion prendida y una lista ya
 * traida. Entonces hay una sola fuente: la app no crea colectivas propias.
 */
export async function colectivasDesdeErp(prisma: PrismaService, empresaId: number): Promise<boolean> {
  if (!erpConfigurado()) return false;
  if (!(await leerAjusteErp(prisma, empresaId)).activa) return false;
  return (await leerCopiaColectivas(prisma, empresaId)) !== null;
}
