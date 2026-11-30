import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@asistencia/db';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { nombreBonito } from '../reportes/firmas.service';
import { leerEstadoToleranciasDia, toleranciasDiaDelErp } from '../integraciones/tolerancias-copia';

export interface ToleranciaDiaInput {
  desde: string;
  hasta: string;
  motivo: string;
  /** null = todo el dia sin atrasos */
  minutos: number | null;
  /** Vacias las dos = toda la empresa */
  sucursalIds: number[];
  empleadoIds: number[];
}

/** Hasta cuantos dias seguidos: un paro largo, no una regla permanente (esa va en Configuracion → Tolerancias). */
export const MAX_DIAS_TOLERANCIA = 31;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * Los dias con tolerancia que pone RR.HH. (ADR-134): un paro, una marcha. Rigen encima
 * de la tolerancia de siempre (la de la app o la del ERP) en todo lo que se calcula con
 * el reporte: Reportes, Timesheet, Mi asistencia, descuentos y lo que va al ERP.
 */
@Injectable()
export class ToleranciasDiaService {
  constructor(private readonly prisma: PrismaService) {}

  async lista(empresaId: number) {
    const db = this.prisma.client;
    const filas = await db.toleranciaDia.findMany({ where: { empresaId }, orderBy: [{ desde: 'desc' }, { id: 'desc' }], take: 200 });
    const sucIds = [...new Set(filas.flatMap((f) => f.sucursalIds))];
    const empIds = [...new Set(filas.flatMap((f) => f.empleadoIds))];
    const usrIds = [...new Set(filas.flatMap((f) => [f.creadoPorId, f.anuladaPorId]).filter((x): x is number => x !== null))];
    const [sucursales, empleados, usuarios, activos] = await Promise.all([
      db.sucursal.findMany({ where: { empresaId, id: { in: sucIds } }, select: { id: true, nombre: true } }),
      db.empleado.findMany({ where: { empresaId, id: { in: empIds } }, select: { id: true, nombre: true } }),
      db.usuario.findMany({ where: { empresaId, id: { in: usrIds } }, select: { id: true, nombreCompleto: true, email: true, empleado: { select: { nombre: true } } } }),
      db.empleado.findMany({ where: { empresaId, activo: true }, select: { id: true, sucursalId: true } }),
    ]);
    const suc = new Map(sucursales.map((s) => [s.id, nombreBonito(s.nombre)]));
    const emp = new Map(empleados.map((e) => [e.id, e.nombre]));
    const usr = new Map(usuarios.map((x) => [x.id, x.empleado?.nombre ?? x.nombreCompleto?.trim() ?? x.email]));
    const propias = filas.map((f) => {
      const todos = f.sucursalIds.length === 0 && f.empleadoIds.length === 0;
      const personas = todos
        ? activos.length
        : activos.filter((a) => f.empleadoIds.includes(a.id) || f.sucursalIds.includes(a.sucursalId)).length;
      return {
        id: f.id as number | string,
        origen: 'app' as 'app' | 'erp',
        desde: iso(f.desde),
        hasta: iso(f.hasta),
        motivo: f.motivo,
        minutos: f.minutos,
        sucursales: f.sucursalIds.map((id) => ({ id, nombre: suc.get(id) ?? `Sucursal ${id}` })),
        empleados: f.empleadoIds.map((id) => ({ id, nombre: emp.get(id) ?? `Persona ${id}` })),
        personas,
        creadoPor: f.creadoPorId !== null ? (usr.get(f.creadoPorId) ?? null) : null,
        creado: f.creado.toISOString(),
        anulada: f.anulada?.toISOString() ?? null,
        anuladaPor: f.anuladaPorId !== null ? (usr.get(f.anuladaPorId) ?? null) : null,
      };
    });
    // Las que puso RR.HH. en el ERP (ADR-134): rigen igual; se anulan alla.
    const [delErp, estadoErp] = await Promise.all([toleranciasDiaDelErp(this.prisma, empresaId), leerEstadoToleranciasDia(this.prisma, empresaId)]);
    const vinculos = delErp.length
      ? await db.erpVinculo.findMany({
          where: { empresaId, erpEmpleado: { in: [...new Set(delErp.flatMap((t) => t.empleados))] } },
          select: { erpEmpleado: true, empleado: { select: { id: true, nombre: true, activo: true } } },
        })
      : [];
    const porCodigo = new Map(vinculos.map((v) => [v.erpEmpleado, v.empleado]));
    const delErpVista = delErp.map((t) => {
      const gente = t.empleados.map((c) => porCodigo.get(c)).filter((e): e is NonNullable<typeof e> => !!e);
      const todos = t.empleados.length === 0 && t.unidades.length === 0 && t.areas.length === 0;
      return {
        id: t.id as number | string,
        origen: 'erp' as 'app' | 'erp',
        desde: t.desde,
        hasta: t.hasta,
        motivo: t.motivo,
        minutos: t.minutos,
        // Las unidades del ERP como texto; con pocas personas, sus nombres.
        sucursales: [...t.unidades, ...t.areas].map((u, i) => ({ id: -1 - i, nombre: u })),
        empleados: t.unidades.length || t.areas.length ? [] : gente.map((e) => ({ id: e.id, nombre: e.nombre })),
        personas: todos ? activos.length : gente.filter((e) => e.activo).length,
        creadoPor: t.creadoPor,
        creado: '',
        anulada: null as string | null,
        anuladaPor: null as string | null,
      };
    });
    const todas = [...propias, ...delErpVista].sort((a, b) => b.desde.localeCompare(a.desde));
    return { tolerancias: todas, erp: estadoErp ? { ok: estadoErp.ok, error: estadoErp.error, consultado: estadoErp.consultado } : null };
  }

  /** Las sucursales y la gente activa, para elegir a quien alcanza. */
  async opciones(empresaId: number) {
    const db = this.prisma.client;
    const [sucursales, empleados] = await Promise.all([
      db.sucursal.findMany({ where: { empresaId, empleados: { some: { activo: true } } }, select: { id: true, nombre: true, codigo: true }, orderBy: { id: 'asc' } }),
      db.empleado.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombre: true, pin: true, sucursalId: true },
        orderBy: { nombre: 'asc' },
      }),
    ]);
    return {
      sucursales: sucursales.map((s) => ({ ...s, nombre: nombreBonito(s.nombre), personas: empleados.filter((e) => e.sucursalId === s.id).length })),
      empleados,
    };
  }

  /** Quienes entran, sin guardar nada: la gente activa de esas sucursales y esas personas. */
  async previa(u: UsuarioSesion, input: ToleranciaDiaInput) {
    await this.validar(u.empresaId, input);
    const todos = input.sucursalIds.length === 0 && input.empleadoIds.length === 0;
    const personas = await this.prisma.client.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ...(todos ? {} : { OR: [{ sucursalId: { in: input.sucursalIds } }, { id: { in: input.empleadoIds } }] }),
      },
      select: { id: true, nombre: true, pin: true, sucursal: { select: { nombre: true } }, area: { select: { nombre: true } } },
      orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
    });
    return {
      personas: personas.map((p) => ({ empleadoId: p.id, nombre: p.nombre, pin: p.pin, sucursal: nombreBonito(p.sucursal.nombre), area: p.area?.nombre ?? null })),
    };
  }

  async crear(u: UsuarioSesion, input: ToleranciaDiaInput) {
    await this.validar(u.empresaId, input);
    const t = await this.prisma.client.toleranciaDia.create({
      data: {
        empresaId: u.empresaId,
        desde: fecha(input.desde),
        hasta: fecha(input.hasta),
        motivo: input.motivo.trim(),
        minutos: input.minutos,
        sucursalIds: [...new Set(input.sucursalIds)],
        empleadoIds: [...new Set(input.empleadoIds)],
        creadoPorId: u.id,
      },
    });
    await this.auditar(u, 'tolerancia_dia.crear', t.id, null, t);
    return { id: t.id };
  }

  /** Anularla: esos dias vuelven a contar los atrasos con la tolerancia de siempre. */
  async anular(u: UsuarioSesion, id: number) {
    const db = this.prisma.client;
    const t = await db.toleranciaDia.findFirst({ where: { id, empresaId: u.empresaId } });
    if (!t) throw new NotFoundException('Esa tolerancia no existe');
    if (t.anulada) throw new BadRequestException('Esa tolerancia ya estaba anulada');
    const nueva = await db.toleranciaDia.update({ where: { id }, data: { anulada: new Date(), anuladaPorId: u.id } });
    await this.auditar(u, 'tolerancia_dia.anular', id, t, nueva);
    return { ok: true };
  }

  private async validar(empresaId: number, input: ToleranciaDiaInput): Promise<void> {
    if (input.desde > input.hasta) throw new BadRequestException('El primer día va antes del último');
    const dias = (fecha(input.hasta).getTime() - fecha(input.desde).getTime()) / 86_400_000 + 1;
    if (dias > MAX_DIAS_TOLERANCIA)
      throw new BadRequestException(`Son ${dias} días: una tolerancia de un día va hasta ${MAX_DIAS_TOLERANCIA}. La de siempre se cambia en Configuración → Tolerancias`);
    const db = this.prisma.client;
    if (input.sucursalIds.length) {
      const n = await db.sucursal.count({ where: { empresaId, id: { in: input.sucursalIds } } });
      if (n !== new Set(input.sucursalIds).size) throw new BadRequestException('Alguna sucursal no es de esta empresa');
    }
    if (input.empleadoIds.length) {
      const n = await db.empleado.count({ where: { empresaId, id: { in: input.empleadoIds } } });
      if (n !== new Set(input.empleadoIds).size) throw new BadRequestException('Alguna persona no es de esta empresa');
    }
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    const json = (v: unknown) => (v === null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
    return this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion, entidad: 'tolerancia_dia', entidadId: String(id), antes: json(antes), despues: json(despues) },
    });
  }
}
