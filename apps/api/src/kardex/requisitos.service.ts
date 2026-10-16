import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { esEstadoRequisito, esRequisito, requisitosDelKardexErp, resumirRequisitos } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { erpActivo } from '../integraciones/ajuste-erp';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';

/**
 * Requisitos documentales de una persona (ADR-055): de cada documento, solo si
 * se tiene o no. Los archivos no estan en la app.
 * - Con la integracion: se leen al momento del kardex del ERP (solo el
 *   estado de cada requisito; ni notas, ni garante, ni historiales). Se
 *   cargan alla.
 * - Sin integracion: RRHH los marca aca.
 * Los ve la persona (los suyos), RRHH y quien ve el kardex.
 */
@Injectable()
export class RequisitosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
  ) {}

  private puedeVer(u: UsuarioSesion, empleadoId: number): boolean {
    return tiene(u, 'fichas.gestionar') || tiene(u, 'kardex.ver') || u.empleadoId === empleadoId;
  }

  private async empleado(u: UsuarioSesion, empleadoId: number) {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true, erpVinculo: { select: { erpEmpleado: true } } },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const delErp = !!e.erpVinculo?.erpEmpleado && (await erpActivo(this.prisma, u.empresaId));
    return { ...e, erpEmpleado: delErp ? e.erpVinculo!.erpEmpleado! : null };
  }

  async obtener(u: UsuarioSesion, empleadoId: number) {
    if (!this.puedeVer(u, empleadoId)) throw new ForbiddenException('No puedes ver estos requisitos');
    const e = await this.empleado(u, empleadoId);
    if (e.erpEmpleado) {
      const kardex = await this.erp.kardexDe(e.erpEmpleado);
      return { ...requisitosDelKardexErp(kardex), origen: 'erp' as const, editable: false };
    }
    const filas = await this.prisma.client.empleadoRequisito.findMany({
      where: { empleadoId },
      select: { requisito: true, estado: true },
    });
    return {
      ...resumirRequisitos(Object.fromEntries(filas.map((f) => [f.requisito, f.estado]))),
      origen: 'app' as const,
      editable: tiene(u, 'fichas.gestionar'),
    };
  }

  /** Sin integracion: RRHH marca un requisito como recibido, pendiente o "no aplica". */
  async marcar(u: UsuarioSesion, empleadoId: number, requisito: string, estado: string) {
    if (!tiene(u, 'fichas.gestionar')) throw new ForbiddenException('Solo RR.HH. marca los requisitos');
    if (!esRequisito(requisito)) throw new BadRequestException('Requisito desconocido');
    if (!esEstadoRequisito(estado)) throw new BadRequestException('Estado invalido');
    const e = await this.empleado(u, empleadoId);
    if (e.erpEmpleado) throw new BadRequestException('Con el ERP conectado, el expediente se lleva en el ERP');
    await this.prisma.client.empleadoRequisito.upsert({
      where: { empleadoId_requisito: { empleadoId, requisito } },
      create: { empleadoId, requisito, estado, actualizadoPorId: u.id },
      update: { estado, actualizadoPorId: u.id },
    });
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'requisito.marcar',
        entidad: 'empleado',
        entidadId: String(empleadoId),
        despues: { requisito, estado },
      },
    });
    return this.obtener(u, empleadoId);
  }
}
