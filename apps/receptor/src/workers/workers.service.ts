import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma.service';

const OFFLINE_TRAS_MIN = 5;
const COMANDO_EXPIRA_MIN = 10;

/** Tareas periodicas del receptor (docs/02 § 1: el "worker"). */
@Injectable()
export class WorkersService {
  private readonly logger = new Logger(WorkersService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Un equipo sin señal hace >5 min esta offline (gap real de V1). */
  @Interval(60_000)
  async marcarOffline(): Promise<void> {
    const limite = new Date(Date.now() - OFFLINE_TRAS_MIN * 60_000);
    const res = await this.prisma.client.dispositivo.updateMany({
      where: { estado: 'online', ultimaVez: { lt: limite } },
      data: { estado: 'offline' },
    });
    if (res.count > 0) {
      this.logger.warn({ evento: 'dispositivos_offline', cantidad: res.count });
      // F4: encolar notificacion en outbox
    }
  }

  /** Comandos entregados sin ACK en 10 min -> expirados (ADR-008). */
  @Interval(60_000)
  async expirarComandos(): Promise<void> {
    const limite = new Date(Date.now() - COMANDO_EXPIRA_MIN * 60_000);
    const res = await this.prisma.client.comandoDispositivo.updateMany({
      where: { estado: 'entregado', entregadoEn: { lt: limite } },
      data: { estado: 'expirado' },
    });
    if (res.count > 0) {
      this.logger.warn({ evento: 'comandos_expirados', cantidad: res.count });
    }
  }
}
