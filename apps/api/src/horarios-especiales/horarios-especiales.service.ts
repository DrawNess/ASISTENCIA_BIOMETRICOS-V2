import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@asistencia/db';
import { revisarBloques, type BloqueEspecial } from '@asistencia/domain';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { nombreBonito } from '../reportes/firmas.service';

export interface HorarioEspecialInput {
  desde: string;
  hasta: string;
  motivo: string;
  bloques: BloqueEspecial[];
  porDia: Record<string, BloqueEspecial[]>;
  empleadoIds: number[];
}

const MAX_DIAS = 62;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * Horarios especiales por fechas (ADR-138): RR.HH. pone a unas personas otro horario del dia
 * tal al dia tal (una feria). Rige en todo lo que se calcula con el reporte: atrasos, horas
 * extra, descuentos, lo que va al ERP. No se borra: se anula.
 */
@Injectable()
export class HorariosEspecialesService {
  constructor(private readonly prisma: PrismaService) {}

  async lista(empresaId: number) {
    const db = this.prisma.client;
    const filas = await db.horarioEspecial.findMany({ where: { empresaId }, orderBy: [{ desde: 'desc' }, { id: 'desc' }], take: 200 });
    const empIds = [...new Set(filas.flatMap((f) => f.empleadoIds))];
    const usrIds = [...new Set(filas.flatMap((f) => [f.creadoPorId, f.anuladaPorId]).filter((x): x is number => x !== null))];
    const [empleados, usuarios] = await Promise.all([
      db.empleado.findMany({ where: { empresaId, id: { in: empIds } }, select: { id: true, nombre: true } }),
      db.usuario.findMany({ where: { empresaId, id: { in: usrIds } }, select: { id: true, nombreCompleto: true, email: true, empleado: { select: { nombre: true } } } }),
    ]);
    const emp = new Map(empleados.map((e) => [e.id, e.nombre]));
    const usr = new Map(usuarios.map((x) => [x.id, x.empleado?.nombre ?? x.nombreCompleto?.trim() ?? x.email]));
    return filas.map((f) => ({
      id: f.id,
      desde: iso(f.desde),
      hasta: iso(f.hasta),
      motivo: f.motivo,
      bloques: f.bloques as unknown as BloqueEspecial[],
      porDia: (f.porDia ?? {}) as unknown as Record<string, BloqueEspecial[]>,
      empleados: f.empleadoIds.map((id) => ({ id, nombre: emp.get(id) ?? `Persona ${id}` })),
      creadoPor: f.creadoPorId !== null ? (usr.get(f.creadoPorId) ?? null) : null,
      creado: f.creado.toISOString(),
      anulada: f.anulada?.toISOString() ?? null,
      anuladaPor: f.anuladaPorId !== null ? (usr.get(f.anuladaPorId) ?? null) : null,
    }));
  }

  /** La gente activa, con su sucursal, para elegir. */
  async opciones(empresaId: number) {
    const empleados = await this.prisma.client.empleado.findMany({
      where: { empresaId, activo: true },
      select: { id: true, nombre: true, pin: true, sucursal: { select: { id: true, nombre: true } }, area: { select: { nombre: true } } },
      orderBy: { nombre: 'asc' },
    });
    return {
      empleados: empleados.map((e) => ({ id: e.id, nombre: e.nombre, pin: e.pin, sucursalId: e.sucursal.id, sucursal: nombreBonito(e.sucursal.nombre), area: e.area?.nombre ?? null })),
    };
  }

  async crear(u: UsuarioSesion, input: HorarioEspecialInput) {
    await this.validar(u.empresaId, input);
    const h = await this.prisma.client.horarioEspecial.create({
      data: {
        empresaId: u.empresaId,
        desde: fecha(input.desde),
        hasta: fecha(input.hasta),
        motivo: input.motivo.trim(),
        bloques: input.bloques as unknown as Prisma.InputJsonValue,
        porDia: input.porDia as unknown as Prisma.InputJsonValue,
        empleadoIds: [...new Set(input.empleadoIds)],
        creadoPorId: u.id,
      },
    });
    await this.auditar(u, 'horario_especial.crear', h.id, null, h);
    return { id: h.id };
  }

  /** Anularlo: esos dias vuelve el horario de siempre de cada persona. */
  async anular(u: UsuarioSesion, id: number) {
    const db = this.prisma.client;
    const h = await db.horarioEspecial.findFirst({ where: { id, empresaId: u.empresaId } });
    if (!h) throw new NotFoundException('Ese horario especial no existe');
    if (h.anulada) throw new BadRequestException('Ese horario especial ya estaba anulado');
    const nuevo = await db.horarioEspecial.update({ where: { id }, data: { anulada: new Date(), anuladaPorId: u.id } });
    await this.auditar(u, 'horario_especial.anular', id, h, nuevo);
    return { ok: true };
  }

  private async validar(empresaId: number, input: HorarioEspecialInput): Promise<void> {
    if (input.desde > input.hasta) throw new BadRequestException('El primer día va antes del último');
    const dias = (fecha(input.hasta).getTime() - fecha(input.desde).getTime()) / 86_400_000 + 1;
    if (dias > MAX_DIAS) throw new BadRequestException(`Son ${dias} días: un horario especial va hasta ${MAX_DIAS}. Para algo permanente, cambia el horario de la persona`);
    if (!input.bloques.length) throw new BadRequestException('Pon la entrada y la salida del horario');
    const e = revisarBloques(input.bloques);
    if (e) throw new BadRequestException(e);
    for (const [f, b] of Object.entries(input.porDia)) {
      if (f < input.desde || f > input.hasta) throw new BadRequestException(`El ${f} no está entre las fechas`);
      const eDia = revisarBloques(b);
      if (eDia) throw new BadRequestException(`El ${f}: ${eDia}`);
    }
    if (!input.empleadoIds.length) throw new BadRequestException('Elige a las personas');
    const n = await this.prisma.client.empleado.count({ where: { empresaId, id: { in: input.empleadoIds } } });
    if (n !== new Set(input.empleadoIds).size) throw new BadRequestException('Alguna persona no es de esta empresa');
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    const json = (v: unknown) => (v === null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
    return this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion, entidad: 'horario_especial', entidadId: String(id), antes: json(antes), despues: json(despues) },
    });
  }
}
