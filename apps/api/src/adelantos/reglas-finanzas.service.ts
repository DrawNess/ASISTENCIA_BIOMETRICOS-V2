import { Injectable } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { REGLAS_FINANZAS_POR_DEFECTO, elegibilidadFinanzas, type Elegibilidad, type ReglasFinanzas } from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';

/** Para guardar en una columna Json de Prisma. */
const json = (v: unknown) => v as Prisma.InputJsonObject;

/** Donde quedan las reglas (tabla ajuste). */
const CLAVE = 'finanzas';

/**
 * Las reglas de RR.HH. para anticipos y prestamos (ADR-074): abierto o
 * cerrado, dias del mes, antiguedad, cuotas, topes y bloqueos por persona.
 * Viven en `ajuste` con la clave `finanzas`; apagadas (`activas: false`)
 * rige solo el tope del finiquito, como siempre.
 */
@Injectable()
export class ReglasFinanzasService {
  constructor(private readonly prisma: PrismaService) {}

  async obtener(empresaId: number): Promise<ReglasFinanzas> {
    const fila = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE } } });
    const v = (fila?.valor ?? {}) as Partial<ReglasFinanzas>;
    return {
      ...REGLAS_FINANZAS_POR_DEFECTO,
      ...v,
      anticipo: { ...REGLAS_FINANZAS_POR_DEFECTO.anticipo, ...(v.anticipo ?? {}) },
      prestamo: { ...REGLAS_FINANZAS_POR_DEFECTO.prestamo, ...(v.prestamo ?? {}) },
      bloqueados: Array.isArray(v.bloqueados) ? v.bloqueados : [],
    };
  }

  /** Las reglas con los nombres de los bloqueados y la lista de personas para elegir. */
  async paraPantalla(empresaId: number) {
    const reglas = await this.obtener(empresaId);
    const personas = await this.prisma.client.empleado.findMany({
      where: { empresaId, activo: true },
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
    });
    const nombre = new Map(personas.map((p) => [p.id, p.nombre]));
    return {
      ...reglas,
      bloqueados: reglas.bloqueados.map((b) => ({ ...b, nombre: nombre.get(b.empleadoId) ?? `#${b.empleadoId}` })),
      personas,
    };
  }

  async guardar(u: UsuarioSesion, reglas: ReglasFinanzas) {
    const antes = await this.obtener(u.empresaId);
    const valor = {
      ...reglas,
      anticipo: { ...reglas.anticipo, diaHasta: Math.max(reglas.anticipo.diaDesde, reglas.anticipo.diaHasta) },
    };
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE } },
      create: { empresaId: u.empresaId, clave: CLAVE, valor: json(valor) },
      update: { valor: json(valor) },
    });
    // Cada cambio queda registrado: quien y cuando (brief 7.11).
    await this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion: 'finanzas.reglas', entidad: 'ajuste', entidadId: CLAVE, antes: json(antes), despues: json(valor) },
    });
    return this.paraPantalla(u.empresaId);
  }

  /** Que puede pedir una persona hoy, con las reglas y lo que ya pidio. */
  async elegibilidad(
    empresaId: number,
    empleadoId: number,
    ctx: { hoy: string; fechaIngreso: string | null; sueldo: number | null; disponibleFiniquito: number },
  ): Promise<Elegibilidad> {
    const reglas = await this.obtener(empresaId);
    const mes = ctx.hoy.slice(0, 7);
    const [anticiposDelMes, prestamosActivos] = await Promise.all([
      this.prisma.client.adelanto.count({
        where: {
          empresaId,
          empleadoId,
          cuotas: { lte: 1 },
          estado: { in: ['solicitado', 'aprobado', 'pagado', 'descontado'] },
          creado: { gte: new Date(`${mes}-01T00:00:00`) },
        },
      }),
      this.prisma.client.adelanto.count({
        where: { empresaId, empleadoId, cuotas: { gt: 1 }, estado: { in: ['solicitado', 'aprobado', 'pagado'] } },
      }),
    ]);
    return elegibilidadFinanzas({
      reglas,
      empleadoId,
      hoy: ctx.hoy,
      fechaIngreso: ctx.fechaIngreso,
      sueldo: ctx.sueldo,
      disponibleFiniquito: ctx.disponibleFiniquito,
      anticiposDelMes,
      prestamoActivo: prestamosActivos > 0,
    });
  }
}
