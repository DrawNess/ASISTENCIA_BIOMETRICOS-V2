import { Controller, Get, Header, HttpCode, Logger, Post, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { buildHandshakeResponse, formatCommands, parseDevicecmdAck } from '@asistencia/domain';
import { DispositivosService } from './dispositivos.service';
import { IngestaService } from './ingesta.service';
import { ComandosService } from './comandos.service';

const MIRROR_URL = process.env.MIRROR_URL ?? '';

/**
 * Endpoints /iclock/* del protocolo ADMS. Texto plano siempre; respuestas
 * rapidas (<50ms) — el equipo reintenta si le respondemos lento o mal.
 */
@Controller('iclock')
export class IclockController {
  private readonly logger = new Logger(IclockController.name);

  constructor(
    private readonly dispositivos: DispositivosService,
    private readonly ingesta: IngestaService,
    private readonly comandos: ComandosService,
  ) {}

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
    const dispositivo = await this.dispositivos.registrarContacto(sn, 'getrequest');
    if (!dispositivo || !dispositivo.autorizado) return 'OK';
    const pendientes = await this.comandos.entregar(dispositivo.id);
    if (pendientes.length === 0) return 'OK';
    return formatCommands(pendientes);
  }

  @Post('cdata')
  @HttpCode(200)
  @Header('content-type', 'text/plain')
  async push(
    @Query('SN') sn = '',
    @Query('table') table = '',
    @Req() req: FastifyRequest,
  ): Promise<string> {
    const dispositivo = await this.dispositivos.registrarContacto(sn, 'push');
    const body = bodyToString(req.body);
    this.mirror(req.url, body);

    if (!dispositivo) return 'OK';
    const tabla = table.toUpperCase();
    if (tabla === 'ATTLOG') {
      const { nuevas, invalidas } = await this.ingesta.guardarAttlog(dispositivo, body);
      this.logger.log({ sn, evento: 'attlog', nuevas, invalidas });
    } else if (tabla === 'OPERLOG') {
      const actualizados = await this.ingesta.guardarOperlog(dispositivo, body);
      this.logger.log({ sn, evento: 'operlog', nombresActualizados: actualizados });
    } else {
      // BIODATA u otras tablas: no nos interesan (no guardamos biometria)
      this.logger.log({ sn, evento: 'push_ignorado', table: tabla, bytes: body.length });
    }
    return 'OK';
  }

  @Post('devicecmd')
  @HttpCode(200)
  @Header('content-type', 'text/plain')
  async devicecmd(@Query('SN') sn = '', @Req() req: FastifyRequest): Promise<string> {
    const body = bodyToString(req.body);
    for (const ack of parseDevicecmdAck(body)) {
      if (ack.id !== null) {
        await this.comandos.ack(ack.id, ack.returnCode);
        this.logger.log({ sn, evento: 'ack', cmdId: ack.id, return: ack.returnCode });
      }
    }
    return 'OK';
  }

  /** Fan-out best-effort a dev/staging (docs/08 § 2). Jamas bloquea ni falla. */
  private mirror(urlOriginal: string, body: string): void {
    if (!MIRROR_URL) return;
    const destino = `${MIRROR_URL.replace(/\/$/, '')}${urlOriginal}`;
    fetch(destino, { method: 'POST', body, signal: AbortSignal.timeout(5000) }).catch((e) =>
      this.logger.debug({ evento: 'mirror_fallo', error: String(e) }),
    );
  }
}

function bodyToString(body: unknown): string {
  if (Buffer.isBuffer(body)) return body.toString('utf-8');
  if (typeof body === 'string') return body;
  return '';
}
