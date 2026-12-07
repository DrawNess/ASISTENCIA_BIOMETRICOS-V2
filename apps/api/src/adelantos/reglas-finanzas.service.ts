import { Injectable } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { REGLAS_FINANZAS_POR_DEFECTO, elegibilidadFinanzas, type Elegibilidad, type ReglasFinanzas } from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { ajustesVigentes, exigirReglasEnLaApp, hoyDe } from '../integraciones/ajustes-copia';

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
    return (await this.obtenerConOrigen(empresaId)).reglas;
  }

  /**
   * Las reglas que rigen hoy y de donde salen. Con los ajustes en el ERP
   * (ADR-117) son las suyas; los bloqueados llegan con el id del empleado en
   * el ERP y aca se pasan al de la app por su vinculo.
   */
  async obtenerConOrigen(empresaId: number): Promise<{ reglas: ReglasFinanzas; delErp: boolean; sinAplicar: Record<string, unknown> }> {
    const erp = (await ajustesVigentes(this.prisma, empresaId))?.reglasFinanzas(await hoyDe(this.prisma, empresaId)) ?? null;
    if (erp) {
      const r = erp.reglas;
      const ids = (r.bloqueados ?? []).map((b) => b.empleado);
      const vinculos = ids.length ? await this.prisma.client.erpVinculo.findMany({ where: { empresaId, erpEmpleado: { in: ids } }, select: { erpEmpleado: true, empleadoId: true, empleado: { select: { activo: true } } } }) : [];
      // Un mismo empleado del ERP puede tener una ficha vieja dada de baja: vale la activa.
      const deLaApp = new Map<string, number>();
      for (const v of vinculos) if (v.erpEmpleado && (v.empleado.activo || !deLaApp.has(v.erpEmpleado))) deLaApp.set(v.erpEmpleado, v.empleadoId);
      return {
        delErp: true,
        sinAplicar: erp.sinAplicar,
        reglas: {
          ...REGLAS_FINANZAS_POR_DEFECTO,
          ...(r.activas !== undefined ? { activas: r.activas } : {}),
          anticipo: { ...REGLAS_FINANZAS_POR_DEFECTO.anticipo, ...(r.anticipo ?? {}) },
          prestamo: { ...REGLAS_FINANZAS_POR_DEFECTO.prestamo, ...(r.prestamo ?? {}) },
          mensajeBloqueo: r.mensajeBloqueo ?? '',
          bloqueados: (r.bloqueados ?? []).flatMap((b) => (deLaApp.has(b.empleado) ? [{ empleadoId: deLaApp.get(b.empleado)!, motivo: b.motivo }] : [])),
        },
      };
    }
    return { reglas: await this.propias(empresaId), delErp: false, sinAplicar: {} };
  }

  private async propias(empresaId: number): Promise<ReglasFinanzas> {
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
    const { reglas, delErp, sinAplicar } = await this.obtenerConOrigen(empresaId);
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
      delErp,
      sinAplicar,
    };
  }

  async guardar(
    u: UsuarioSesion,
    reglas: Omit<ReglasFinanzas, 'prestamo'> & {
      prestamo: Omit<ReglasFinanzas['prestamo'], 'topeIndemnizacion' | 'sinSancionMeses'> & Partial<Pick<ReglasFinanzas['prestamo'], 'topeIndemnizacion' | 'sinSancionMeses'>>;
    },
  ) {
    await exigirReglasEnLaApp(this.prisma, u.empresaId, 'finanzas', 'Las reglas de anticipos y préstamos');
    const antes = await this.propias(u.empresaId);
    const valor = {
      ...reglas,
      anticipo: { ...reglas.anticipo, diaHasta: Math.max(reglas.anticipo.diaDesde, reglas.anticipo.diaHasta) },
      // Lo que no vino (una app de antes) queda como estaba.
      prestamo: {
        ...reglas.prestamo,
        topeIndemnizacion: reglas.prestamo.topeIndemnizacion ?? antes.prestamo.topeIndemnizacion,
        sinSancionMeses: reglas.prestamo.sinSancionMeses === undefined ? antes.prestamo.sinSancionMeses : reglas.prestamo.sinSancionMeses,
      },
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

  /**
   * Lo que el ERP publica de una persona para los prestamos (2026-12-07): la indemnizacion
   * si la calcula el ERP (null: la estima la app) y la fecha de su ultima sancion escrita.
   * Sin los ajustes del ERP o sin vinculo, nada.
   */
  async prestamoDelErp(empresaId: number, empleadoId: number): Promise<{ indemnizacionBs: number | null; sancion: string | null }> {
    const nada = { indemnizacionBs: null, sancion: null };
    const indice = await ajustesVigentes(this.prisma, empresaId);
    if (!indice) return nada;
    const v = await this.prisma.client.erpVinculo.findFirst({ where: { empresaId, empleadoId }, select: { erpEmpleado: true } });
    return indice.persona(v?.erpEmpleado ?? null)?.prestamo ?? nada;
  }

  /** Que puede pedir una persona hoy, con las reglas y lo que ya pidio. */
  async elegibilidad(
    empresaId: number,
    empleadoId: number,
    ctx: { hoy: string; fechaIngreso: string | null; sueldo: number | null; disponibleFiniquito: number; disponibleIndemnizacion: number; sancion: string | null },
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
      disponibleIndemnizacion: ctx.disponibleIndemnizacion,
      sancion: ctx.sancion,
      anticiposDelMes,
      prestamoActivo: prestamosActivos > 0,
    });
  }
}
