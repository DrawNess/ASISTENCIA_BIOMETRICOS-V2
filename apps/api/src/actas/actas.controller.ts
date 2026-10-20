import { BadRequestException, Controller, Get, Param, ParseIntPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { ActasService } from './actas.service';

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Las actas de RR.HH. (2026-10-20): JSON para la pagina que se imprime, o el Word para descargar. */
@Controller('actas')
@UseGuards(SessionGuard, RolesGuard)
export class ActasController {
  constructor(private readonly actas: ActasService) {}

  @Get('horas-extra/:empleadoId')
  @Permiso('permisos.gestionar')
  async horasExtra(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) empleadoId: number,
    @Res({ passthrough: true }) res: FastifyReply,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('formato') formato?: string,
    @Query('ids') ids?: string,
  ) {
    if (!desde || !MES.test(desde)) throw new BadRequestException('Mes "desde" inválido (YYYY-MM)');
    const h = hasta && MES.test(hasta) ? hasta : desde;
    // Las solicitudes puntuales que entran al acta (2026-10-20); sin ids, todas las aprobadas del periodo
    const elegidas = ids === undefined ? undefined : ids.split(',').map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0);
    const acta = await this.actas.actaHorasExtra(u, empleadoId, desde, h, elegidas);
    if (formato !== 'docx') return acta;
    const buf = await this.actas.docxHorasExtra(acta);
    res.header('Content-Type', DOCX).header('Content-Disposition', `attachment; filename="Acta horas extras ${desde}${h !== desde ? ` a ${h}` : ''} - ${nombreArchivo(acta.trabajador.nombre)}.docx"`);
    return buf;
  }

  @Get('vacaciones/:empleadoId')
  @Permiso('vacaciones.gestionar')
  async vacaciones(
    @UsuarioActual() u: UsuarioSesion,
    @Param('empleadoId', ParseIntPipe) empleadoId: number,
    @Res({ passthrough: true }) res: FastifyReply,
    @Query('formato') formato?: string,
  ) {
    const acta = await this.actas.actaVacaciones(u, empleadoId);
    if (formato !== 'docx') return acta;
    const buf = await this.actas.docxVacaciones(acta);
    res.header('Content-Type', DOCX).header('Content-Disposition', `attachment; filename="Acta kardex de vacaciones - ${nombreArchivo(acta.colaborador.nombre)}.docx"`);
    return buf;
  }
}

function nombreArchivo(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
