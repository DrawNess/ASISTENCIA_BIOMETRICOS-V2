import { Injectable } from '@nestjs/common';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';

/**
 * Los avisos de plata en la campana (ADR-068): cada pago, devolucion y cuota
 * que se ve en el ERP, y lo que no cuadra o no llego. Van a la persona, a RRHH
 * (quien tiene `descuentos.gestionar`) o a los admin. Un aviso que alguien ya
 * tiene igual no se le repite.
 */
@Injectable()
export class AvisosPlataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
  ) {}

  /** Los usuarios activos con ese permiso. */
  async conPermiso(empresaId: number, permiso: string): Promise<number[]> {
    const usuarios = await this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, empresaId: true, rol: true, canEditMarks: true },
    });
    const ids: number[] = [];
    for (const u of usuarios)
      if ((await this.acceso.efectivos(u)).includes(permiso)) ids.push(u.id);
    return ids;
  }

  /** RRHH (quien maneja los descuentos) y los admin: lo que hay que revisar a mano. */
  async rrhhYAdmins(empresaId: number): Promise<number[]> {
    const admins = await this.prisma.client.usuario.findMany({
      where: { empresaId, rol: 'admin', activo: true },
      select: { id: true },
    });
    return [
      ...new Set([
        ...(await this.conPermiso(empresaId, 'descuentos.gestionar')),
        ...admins.map((a) => a.id),
      ]),
    ];
  }

  /** El usuario activo de una persona, si tiene. */
  async dePersona(empleadoId: number): Promise<number | null> {
    const u = await this.prisma.client.usuario.findFirst({
      where: { empleadoId, activo: true },
      select: { id: true },
    });
    return u?.id ?? null;
  }

  /**
   * Avisa a esos usuarios. Con `mismo`, a quien ya tiene un aviso de esa
   * plantilla que cumple `mismo` no se le repite. Devuelve a cuantos llego.
   */
  async avisar(
    empresaId: number,
    ids: number[],
    plantilla: string,
    payload: Record<string, unknown>,
    mismo?: (p: Record<string, unknown>) => boolean,
  ): Promise<number> {
    let nuevos = [...new Set(ids)];
    if (!nuevos.length) return 0;
    if (mismo) {
      const previos = await this.prisma.client.notificacionOutbox.findMany({
        where: { empresaId, plantilla, usuarioId: { in: nuevos } },
        select: { usuarioId: true, payload: true },
      });
      nuevos = nuevos.filter(
        (id) =>
          !previos.some(
            (p) => p.usuarioId === id && mismo((p.payload ?? {}) as Record<string, unknown>),
          ),
      );
      if (!nuevos.length) return 0;
    }
    await this.prisma.client.notificacionOutbox.createMany({
      data: nuevos.map((id) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: id,
        destinatario: String(id),
        plantilla,
        payload: payload as Prisma.InputJsonObject,
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
    return nuevos.length;
  }
}

/** "Bs 1.500,00", como en los avisos de cobros. */
export const bs = (n: number) =>
  `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
