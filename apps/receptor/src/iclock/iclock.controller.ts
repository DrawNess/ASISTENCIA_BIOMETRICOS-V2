import { Controller, Get, Header, Logger, Post, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { buildHandshakeResponse, parseAttlog } from '@asistencia/domain';
import { DispositivosService } from './dispositivos.service';

/**
 * Endpoints /iclock/* del protocolo ADMS. Texto plano siempre.
 * F0: esqueleto que registra dispositivos y responde correcto.
 * F1: ingesta real de marcas, cola de comandos, ACKs (docs 02 § 4).
 */
@Controller('iclock')
export class IclockController {
  private readonly logger = new Logger(IclockController.name);

  constructor(private readonly dispositivos: DispositivosService) {}

  @Get('cdata')
  @Header('content-type', 'text/plain')
  async handshake(@Query('SN') sn = ''): Promise<string> {
    await this.dispositivos.registrarContacto(sn, 'handshake');
    this.logger.log({ sn, evento: 'handshake' });
    return buildHandshakeResponse(sn);
  }

  @Get('getrequest')
  @Header('content-type', 'text/plain')
  async getrequest(@Query('SN') sn = ''): Promise<string> {
    await this.dispositivos.registrarContacto(sn, 'getrequest');
    // F1: entregar comandos pendientes con formatCommands()
    return 'OK';
  }

  @Post('cdata')
  @Header('content-type', 'text/plain')
  async push(
    @Query('SN') sn = '',
    @Query('table') table = '',
    @Req() req: FastifyRequest,
  ): Promise<string> {
    await this.dispositivos.registrarContacto(sn, 'push');
    const body = bodyToString(req.body);
    if (table.toUpperCase() === 'ATTLOG') {
      const { records, invalid } = parseAttlog(body);
      // F1: guardar marcaciones + resolver empleados. F0: solo visibilidad.
      this.logger.log({
        sn,
        evento: 'push',
        table,
        marcas: records.length,
        invalidas: invalid.length,
      });
    } else {
      this.logger.log({ sn, evento: 'push', table, bytes: body.length });
    }
    return 'OK';
  }

  @Post('devicecmd')
  @Header('content-type', 'text/plain')
  async devicecmd(@Query('SN') sn = '', @Req() req: FastifyRequest): Promise<string> {
    const body = bodyToString(req.body);
    this.logger.log({ sn, evento: 'devicecmd', body: body.slice(0, 200) });
    // F1: comandos.ack() con parseDevicecmdAck()
    return 'OK';
  }
}

function bodyToString(body: unknown): string {
  if (Buffer.isBuffer(body)) return body.toString('utf-8');
  if (typeof body === 'string') return body;
  return '';
}
