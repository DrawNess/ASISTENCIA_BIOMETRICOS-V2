import { Injectable, Logger } from '@nestjs/common';
import { cmdQueryAttlog, cmdQueryTabla, cmdQueryUserinfo, esPush3x } from '@asistencia/domain';
import type { Dispositivo } from '@asistencia/db';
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

  /**
   * ACK del equipo via POST /iclock/devicecmd. Return '0' = OK; en las
   * consultas PUSH 3.x el Return es el CONTEO de registros subidos (>=0 = OK,
   * visto en el SenseFace 2A). Negativo o no numerico = error (ej. -629 =
   * sintaxis no soportada).
   */
  async ack(cmdId: number, returnCode: string | null): Promise<void> {
    const n = Number.parseInt(returnCode ?? '', 10);
    const ok = !Number.isNaN(n) && n >= 0;
    await this.prisma.client.comandoDispositivo.updateMany({
      where: { id: cmdId, estado: 'entregado' },
      data: {
        estado: ok ? 'ack_ok' : 'ack_error',
        ackEn: new Date(),
        ackReturn: returnCode,
      },
    });
  }

  /**
   * Setup inicial automatico de un equipo recien conectado (plug-and-play,
   * doc 09 § 4): importa el historico completo y, en 3.x, todos los
   * registrados con nombre — sin que nadie toque el boton Historico.
   * Idempotente por generacion: si el equipo se anuncio como clasico y luego
   * el registry revela 3.x, se encola el par 3.x una sola vez.
   */
  async asegurarSetupInicial(dispositivoId: number, es3x: boolean): Promise<void> {
    const gen = es3x ? '3x' : 'clasico';
    const previo = await this.prisma.client.comandoDispositivo.findFirst({
      where: {
        dispositivoId,
        AND: [
          { contexto: { path: ['tipo'], equals: 'setup_inicial' } },
          { contexto: { path: ['gen'], equals: gen } },
        ],
      },
      select: { id: true },
    });
    if (previo) return;
    const cmds = es3x ? [cmdQueryTabla('user'), cmdQueryTabla('transaction')] : [cmdQueryAttlog()];
    await this.prisma.client.comandoDispositivo.createMany({
      data: cmds.map((cmd) => ({
        dispositivoId,
        cmd,
        contexto: { tipo: 'setup_inicial', gen },
      })),
    });
    this.logger.log({ dispositivoId, evento: 'setup_inicial', gen });
  }

  async encolarResync(dispositivo: Dispositivo, creadoPorId?: number): Promise<number> {
    const cmd = await this.prisma.client.comandoDispositivo.create({
      data: {
        dispositivoId: dispositivo.id,
        cmd: esPush3x(dispositivo.info) ? cmdQueryTabla('transaction') : cmdQueryAttlog(),
        creadoPorId,
        contexto: { tipo: 'resync' },
      },
    });
    return cmd.id;
  }

  /**
   * Autodiscovery de nombres sin spam (trampa 9.8 de V1): no re-pedir
   * USERINFO de un PIN con comando pendiente/entregado, ni pedido en 24h.
   * En firmware PUSH 3.x el USERINFO clasico da Return=-629; se pide la
   * tabla user completa (trae todos los nombres de una).
   */
  async encolarUserinfoSiFalta(dispositivo: Dispositivo, pin: string): Promise<void> {
    const hace24h = new Date(Date.now() - 24 * 3600 * 1000);
    const previo = await this.prisma.client.comandoDispositivo.findFirst({
      where: {
        dispositivoId: dispositivo.id,
        contexto: { path: ['pin'], equals: pin },
        OR: [{ estado: { in: ['pendiente', 'entregado'] } }, { creado: { gte: hace24h } }],
      },
      select: { id: true },
    });
    if (previo) return;
    await this.prisma.client.comandoDispositivo.create({
      data: {
        dispositivoId: dispositivo.id,
        cmd: esPush3x(dispositivo.info) ? cmdQueryTabla('user') : cmdQueryUserinfo(pin),
        contexto: { tipo: 'userinfo', pin },
      },
    });
  }
}
