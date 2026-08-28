import { All, Controller, Get, Header, HttpCode, Logger, Post, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  buildHandshakeResponse,
  buildPushConfigResponse,
  buildRegistryResponse,
  formatCommands,
  parseDevicecmdAck,
  parseDevicecmdInfo,
  parseRegistryBody,
} from '@asistencia/domain';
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
  async handshake(@Query('SN') sn = '', @Query('pushver') pushver = ''): Promise<string> {
    const dispositivo = await this.dispositivos.registrarContacto(sn, 'handshake', pushver);
    const tzMin = await this.dispositivos.offsetTzMin(dispositivo);
    this.logger.log({ sn, evento: 'handshake', tzMin, ...(pushver ? { pushver } : {}) });
    return buildHandshakeResponse(sn, tzMin);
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
    // TRANSACTION: nombre de la tabla de marcas en PUSH 3.x, mismo formato
    if (tabla === 'ATTLOG' || tabla === 'TRANSACTION') {
      const { nuevas, invalidas } = await this.ingesta.guardarAttlog(dispositivo, body);
      this.logger.log({ sn, evento: 'attlog', table: tabla, nuevas, invalidas });
    } else if (tabla === 'RTLOG') {
      // PUSH 3.x (DeviceType=acc): las marcas llegan como eventos rtlog
      const { nuevas, invalidas } = await this.ingesta.guardarRtlog(dispositivo, body);
      this.logger.log({ sn, evento: 'rtlog', nuevas, invalidas });
    } else if (tabla === 'OPTIONS') {
      // Ficha del equipo al reiniciar (modelo, firmware, FPVersion, MultiBio*):
      // mismo destino que registry/INFO (ADR-016)
      const info = parseRegistryBody(body);
      await this.dispositivos.guardarInfo(dispositivo.id, info);
      this.logger.log({ sn, evento: 'options', claves: Object.keys(info).length });
    } else if (tabla === 'RTSTATE') {
      // estado de puerta/sensor cada pocos segundos: ruido, no son marcas
    } else if (tabla === 'OPERLOG') {
      const actualizados = await this.ingesta.guardarOperlog(dispositivo, body);
      this.logger.log({ sn, evento: 'operlog', nombresActualizados: actualizados });
    } else {
      // BIODATA u otras tablas: no nos interesan (no guardamos biometria).
      // El preview queda en el log por si un firmware manda marcas con otra tabla.
      this.logger.warn({
        sn,
        evento: 'push_ignorado',
        table: tabla,
        bytes: body.length,
        preview: body.slice(0, 300),
      });
    }
    return 'OK';
  }

  /**
   * PUSH 3.x (SenseFace/SpeedFace): tras el handshake el equipo se registra
   * aqui y espera un RegistryCode. Con 404 reintenta para siempre y nunca
   * llega a /getrequest ni empuja marcas.
   */
  @Post('registry')
  @HttpCode(200)
  @Header('content-type', 'text/plain')
  async registry(@Query('SN') sn = '', @Req() req: FastifyRequest): Promise<string> {
    const dispositivo = await this.dispositivos.registrarContacto(sn, 'registry');
    const info = parseRegistryBody(bodyToString(req.body));
    if (dispositivo) {
      await this.dispositivos.guardarInfo(dispositivo.id, info);
      // El registry identifica al equipo como 3.x: si su setup inicial no
      // corrio con esta generacion (o se creo antes de este feature), va ahora
      await this.comandos.asegurarSetupInicial(dispositivo.id, true);
    }
    this.logger.log({ sn, evento: 'registry', claves: Object.keys(info).length });
    return buildRegistryResponse(sn);
  }

  /** PUSH 3.x: intercambio de configuracion posterior al registro. */
  @All('push')
  @HttpCode(200)
  @Header('content-type', 'text/plain')
  async pushConfig(@Query('SN') sn = ''): Promise<string> {
    const dispositivo = await this.dispositivos.registrarContacto(sn, 'registry');
    const tzMin = await this.dispositivos.offsetTzMin(dispositivo);
    this.logger.log({ sn, evento: 'push_config', tzMin });
    return buildPushConfigResponse(sn, tzMin);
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
    // Respuesta del comando INFO (protocolo clasico): la ficha del equipo
    // (modelo, firmware, FPVersion...) viaja en este mismo body
    const info = parseDevicecmdInfo(body);
    if (Object.keys(info).length > 0) {
      const dispositivo = await this.dispositivos.registrarContacto(sn, 'push');
      if (dispositivo) await this.dispositivos.guardarInfo(dispositivo.id, info);
      this.logger.log({ sn, evento: 'devicecmd_info', claves: Object.keys(info).length });
    }
    return 'OK';
  }

  /**
   * PUSH 3.x: respuesta a DATA QUERY tablename=... (cmdQueryTabla). Llega en
   * paquetes independientes (packcnt/packidx), cada uno se ingiere solo.
   */
  @Post('querydata')
  @HttpCode(200)
  @Header('content-type', 'text/plain')
  async querydata(
    @Query('SN') sn = '',
    @Query('tablename') tablename = '',
    @Req() req: FastifyRequest,
  ): Promise<string> {
    const dispositivo = await this.dispositivos.registrarContacto(sn, 'push');
    const body = bodyToString(req.body);
    this.mirror(req.url, body);
    if (!dispositivo) return 'OK';

    const tabla = tablename.toLowerCase();
    if (tabla === 'transaction') {
      const { nuevas, invalidas } = await this.ingesta.guardarQuerydataTransactions(
        dispositivo,
        body,
      );
      this.logger.log({ sn, evento: 'querydata_transaction', nuevas, invalidas });
    } else if (tabla === 'user') {
      const actualizados = await this.ingesta.guardarQuerydataUsers(dispositivo, body);
      this.logger.log({ sn, evento: 'querydata_user', nombresActualizados: actualizados });
    } else {
      this.logger.warn({
        sn,
        evento: 'querydata_ignorado',
        tablename: tabla,
        bytes: body.length,
        preview: body.slice(0, 300),
      });
    }
    return 'OK';
  }

  /**
   * Cualquier otra ruta /iclock/* de firmwares nuevos: responder OK y dejar
   * evidencia en el log (un 404 silencioso traba al equipo y no nos dice nada).
   */
  @All('*')
  @HttpCode(200)
  @Header('content-type', 'text/plain')
  desconocido(@Query('SN') sn = '', @Req() req: FastifyRequest): string {
    const body = bodyToString(req.body);
    this.logger.warn({
      sn,
      evento: 'iclock_desconocido',
      metodo: req.method,
      url: req.url,
      bytes: body.length,
      preview: body.slice(0, 300),
    });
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
