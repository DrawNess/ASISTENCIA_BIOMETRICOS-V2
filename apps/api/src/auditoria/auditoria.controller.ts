import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { PrismaService } from '../prisma/prisma.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const POR_PAGINA = 50;

/**
 * Historial de cambios. Se venia registrando desde el principio pero no habia
 * donde mirarlo: sin esto, "quien cambio esta marca" no tiene respuesta.
 */
@Controller('auditoria')
@UseGuards(SessionGuard, RolesGuard)
@Permiso('auditoria.ver')
export class AuditoriaController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async listar(
    @UsuarioActual() u: UsuarioSesion,
    @Query('accion') accion?: string,
    @Query('usuarioId') usuarioId?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('pagina') pagina?: string,
  ) {
    const nro = Math.max(1, Number(pagina) || 1);
    const where = {
      empresaId: u.empresaId,
      ...(accion ? { accion: { startsWith: accion } } : {}),
      ...(usuarioId ? { usuarioId: Number(usuarioId) } : {}),
      ...(FECHA.test(desde ?? '') || FECHA.test(hasta ?? '')
        ? {
            cuando: {
              ...(FECHA.test(desde ?? '') ? { gte: new Date(`${desde}T00:00:00`) } : {}),
              // el "hasta" incluye todo el dia
              ...(FECHA.test(hasta ?? '') ? { lte: new Date(`${hasta}T23:59:59.999`) } : {}),
            },
          }
        : {}),
    };

    const [total, registros] = await Promise.all([
      this.prisma.client.auditoria.count({ where }),
      this.prisma.client.auditoria.findMany({
        where,
        include: { usuario: { select: { email: true, nombreCompleto: true } } },
        orderBy: { cuando: 'desc' },
        skip: (nro - 1) * POR_PAGINA,
        take: POR_PAGINA,
      }),
    ]);

    return {
      total,
      pagina: nro,
      porPagina: POR_PAGINA,
      registros: registros.map((r) => ({
        id: r.id,
        cuando: r.cuando,
        accion: r.accion,
        entidad: r.entidad,
        entidadId: r.entidadId,
        usuario: r.usuario?.nombreCompleto || r.usuario?.email || 'Sistema',
        // Solo se listan los campos que cambiaron; el detalle va aparte.
        cambios: this.resumirCambios(r.antes, r.despues),
      })),
    };
  }

  /** Catalogos para los filtros: que acciones y quienes aparecen. */
  @Get('filtros')
  async filtros(@UsuarioActual() u: UsuarioSesion) {
    const [acciones, usuarios] = await Promise.all([
      this.prisma.client.auditoria.findMany({
        where: { empresaId: u.empresaId },
        distinct: ['accion'],
        select: { accion: true },
        orderBy: { accion: 'asc' },
      }),
      this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId },
        select: { id: true, email: true, nombreCompleto: true },
        orderBy: { email: 'asc' },
      }),
    ]);
    return {
      // 'empleado.editar' -> familia 'empleado', para filtrar por tema
      familias: [...new Set(acciones.map((a) => a.accion.split('.')[0] ?? a.accion))].sort(),
      acciones: acciones.map((a) => a.accion),
      usuarios: usuarios.map((x) => ({ id: x.id, nombre: x.nombreCompleto || x.email })),
    };
  }

  /**
   * Compara los dos snapshots y devuelve solo lo que cambio, en texto corto.
   * Ver el JSON entero no sirve para nada cuando cambio un campo.
   */
  private resumirCambios(antes: unknown, despues: unknown): string[] {
    const a = (antes ?? {}) as Record<string, unknown>;
    const d = (despues ?? {}) as Record<string, unknown>;
    const ignorar = new Set(['id', 'creado', 'actualizado', 'empresaId', 'passwordHash']);
    const claves = [...new Set([...Object.keys(a), ...Object.keys(d)])].filter(
      (k) => !ignorar.has(k),
    );

    const cambios: string[] = [];
    for (const k of claves) {
      const va = this.texto(a[k]);
      const vd = this.texto(d[k]);
      if (va === vd) continue;
      if (!antes) cambios.push(`${k}: ${vd}`);
      else if (!despues) cambios.push(`${k}: ${va}`);
      else cambios.push(`${k}: ${va || '(vacio)'} -> ${vd || '(vacio)'}`);
    }
    return cambios.slice(0, 8);
  }

  private texto(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') return JSON.stringify(v).slice(0, 60);
    return String(v).slice(0, 60);
  }
}
