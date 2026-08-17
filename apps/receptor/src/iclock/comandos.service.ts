import { Injectable, Logger } from '@nestjs/common';
import { cmdQueryAttlog, cmdQueryUserinfo } from '@asistencia/domain';
import { PrismaService } from '../prisma.service';

const MAX_POR_ENTREGA = 10;

/**
 * Cola de comandos ADMS con ciclo de vida completo (ADR-008):
 * pendiente -> entregado -> ack_ok | ack_error | expirado.
 * El id de la fila ES el CmdId que ve el equipo (correlacion exacta).
 */
@Injectable()
export class ComandosService {
  private readonly logger = new Logger(ComandosService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Entrega atomica (FOR UPDATE SKIP LOCKED: seguro con pushes concurrentes). */
  async entregar(dispositivoId: number): Promise<Array<{ id: number; cmd: string }>> {
    const rows = await this.prisma.client.$queryRaw<Array<{ id: number; cmd: string }>>`
      UPDATE comando_dispositivo
      SET estado = 'entregado', entregado_en = now()
      WHERE id IN (
        SELECT id FROM comando_dispositivo
        WHERE dispositivo_id = ${dispositivoId} AND estado = 'pendiente'
        ORDER BY id
        LIMIT ${MAX_POR_ENTREGA}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, cmd
    `;
    if (rows.length > 0) {
      this.logger.log({ dispositivoId, entregados: rows.map((r) => r.id) });
    }
    return rows;
  }

  /** ACK del equipo via POST /iclock/devicecmd. Return '0' = OK. */
  async ack(cmdId: number, returnCode: string | null): Promise<void> {
    await this.prisma.client.comandoDispositivo.updateMany({
      where: { id: cmdId, estado: 'entregado' },
      data: {
        estado: returnCode === '0' ? 'ack_ok' : 'ack_error',
        ackEn: new Date(),
        ackReturn: returnCode,
      },
    });
  }

  async encolarResync(dispositivoId: number, creadoPorId?: number): Promise<number> {
    const cmd = await this.prisma.client.comandoDispositivo.create({
      data: {
        dispositivoId,
        cmd: cmdQueryAttlog(),
        creadoPorId,
        contexto: { tipo: 'resync' },
      },
    });
    return cmd.id;
  }

  /**
   * Autodiscovery de nombres sin spam (trampa 9.8 de V1): no re-pedir
   * USERINFO de un PIN con comando pendiente/entregado, ni pedido en 24h.
   */
  async encolarUserinfoSiFalta(dispositivoId: number, pin: string): Promise<void> {
    const hace24h = new Date(Date.now() - 24 * 3600 * 1000);
    const previo = await this.prisma.client.comandoDispositivo.findFirst({
      where: {
        dispositivoId,
        contexto: { path: ['pin'], equals: pin },
        OR: [{ estado: { in: ['pendiente', 'entregado'] } }, { creado: { gte: hace24h } }],
      },
      select: { id: true },
    });
    if (previo) return;
    await this.prisma.client.comandoDispositivo.create({
      data: {
        dispositivoId,
        cmd: cmdQueryUserinfo(pin),
        contexto: { tipo: 'userinfo', pin },
      },
    });
  }
}
