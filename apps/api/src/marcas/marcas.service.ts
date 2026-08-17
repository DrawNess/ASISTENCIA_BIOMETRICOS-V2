import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

const TZ_DEFAULT = process.env.TZ_DEFAULT ?? 'America/La_Paz';

export interface MarcaManualInput {
  empleadoId: number;
  fecha: string; // YYYY-MM-DD (fecha operativa/local)
  hora: string; // HH:MM
  motivo: string;
}

/**
 * Marcas manuales (docs V1 EDICION_MANUAL_MARCAS): para corregir dias REVISAR
 * o ausencias con evidencia externa. El biometrico nunca se edita; estas van
 * con origen=manual, motivo obligatorio y auditoria. El tipo (entrada/salida)
 * lo decide el motor por proximidad, igual que una marca real.
 */
@Injectable()
export class MarcasService {
  constructor(private readonly prisma: PrismaService) {}

  /** Marcas de un empleado en una fecha local (para el modal de edicion). */
  async delDia(u: UsuarioSesion, empleadoId: number, fecha: string) {
    await this.empleadoDe(u, empleadoId);
    return this.prisma.client.marcacion.findMany({
      where: {
        empresaId: u.empresaId,
        empleadoId,
        punchLocal: {
          gte: new Date(`${fecha}T00:00:00Z`),
          lt: new Date(`${fecha}T23:59:59Z`),
        },
      },
      select: { id: true, punchLocal: true, origen: true, motivo: true },
      orderBy: { punchLocal: 'asc' },
    });
  }

  async agregarManual(u: UsuarioSesion, input: MarcaManualInput) {
    this.exigirPermiso(u);
    const empleado = await this.empleadoDe(u, input.empleadoId);
    const tz = await this.tzDeSucursal(empleado.sucursalId);
    const punchTimeStr = `${input.fecha} ${input.hora}:00`;

    const yaExiste = await this.prisma.client.marcacion.findFirst({
      where: { empleadoId: input.empleadoId, punchLocal: localNaive(punchTimeStr) },
    });
    if (yaExiste) throw new BadRequestException('Ya existe una marca a esa hora');

    const marca = await this.prisma.client.marcacion.create({
      data: {
        empresaId: u.empresaId,
        empleadoId: input.empleadoId,
        dispositivoId: null,
        pinRaw: empleado.pin,
        punchTime: localAUtc(punchTimeStr, tz),
        punchLocal: localNaive(punchTimeStr),
        origen: 'manual',
        motivo: input.motivo,
        creadoPorId: u.id,
      },
    });
    await this.auditar(u, 'marca.crear_manual', marca.id, {
      empleadoId: input.empleadoId,
      hora: input.hora,
      fecha: input.fecha,
      motivo: input.motivo,
    });
    return marca;
  }

  async borrarManual(u: UsuarioSesion, id: number) {
    this.exigirPermiso(u);
    const marca = await this.prisma.client.marcacion.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!marca) throw new NotFoundException();
    if (marca.origen !== 'manual') {
      throw new BadRequestException('Solo se pueden borrar marcas manuales, no las del biometrico');
    }
    await this.prisma.client.marcacion.delete({ where: { id } });
    await this.auditar(u, 'marca.borrar_manual', id, {
      empleadoId: marca.empleadoId,
      punchLocal: marca.punchLocal,
    });
    return { ok: true };
  }

  private exigirPermiso(u: UsuarioSesion): void {
    if (u.rol === 'admin') return;
    if (u.rol === 'rrhh' && u.canEditMarks) return;
    throw new ForbiddenException('No tienes permiso para editar marcas');
  }

  private async empleadoDe(u: UsuarioSesion, empleadoId: number) {
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    return empleado;
  }

  private async tzDeSucursal(sucursalId: number): Promise<string> {
    const s = await this.prisma.client.sucursal.findUnique({
      where: { id: sucursalId },
      include: { empresa: { select: { timezone: true } } },
    });
    return s?.timezone ?? s?.empresa.timezone ?? TZ_DEFAULT;
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, detalle: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'marcacion',
        entidadId: String(id),
        despues: JSON.parse(JSON.stringify(detalle)),
      },
    });
  }
}

function localAUtc(punchTime: string, tz: string): Date {
  const [fecha = '', hora = ''] = punchTime.split(' ');
  const [y = 0, mo = 1, d = 1] = fecha.split('-').map(Number);
  const [h = 0, mi = 0, s = 0] = hora.split(':').map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, s, tz).getTime());
}

function localNaive(punchTime: string): Date {
  return new Date(`${punchTime.replace(' ', 'T')}Z`);
}
