import { Controller, Get, Header, NotFoundException, Param } from '@nestjs/common';
import { IcsService } from './ics.service';

/**
 * Publico a proposito: lo lee Google Calendar o el telefono, sin sesion. La
 * seguridad es el token (aleatorio, privado, regenerable) en la propia URL.
 */
@Controller('agenda/ics')
export class IcsController {
  constructor(private readonly ics: IcsService) {}

  @Get(':archivo')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=300')
  @Header('Content-Disposition', 'inline; filename="agenda.ics"')
  calendario(@Param('archivo') archivo: string) {
    if (!archivo.endsWith('.ics')) throw new NotFoundException();
    return this.ics.calendario(archivo.slice(0, -4));
  }
}
