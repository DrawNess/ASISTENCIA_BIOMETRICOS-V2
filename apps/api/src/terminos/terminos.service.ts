import { ForbiddenException, Injectable } from '@nestjs/common';
import { tiene, type TerminosAceptacionDto, type TerminosDePersona, type TerminosRespuesta, type UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { SesionActual } from '../auth/auth.service';
import { TERMINOS } from './terminos.texto';

/**
 * Términos de uso y aviso de privacidad (ADR-084): el texto vigente y la
 * aceptación de cada persona, una sola vez por versión, desde la web o la app.
 */
@Injectable()
export class TerminosService {
  constructor(private readonly prisma: PrismaService) {}

  /** El texto vigente y si quien pregunta ya lo aceptó. */
  async estado(u: UsuarioSesion): Promise<TerminosRespuesta> {
    const aceptacion = await this.aceptacionDe(u.id);
    return { texto: TERMINOS, aceptacion, pendiente: aceptacion === null };
  }

  /** Para `/auth/me` y el login: le falta aceptar la versión vigente. */
  async pendiente(usuarioId: number): Promise<boolean> {
    return (await this.aceptacionDe(usuarioId)) === null;
  }

  /**
   * Acepta la versión vigente. La web o la app mandan la versión que mostraron:
   * si ya cambió, se rechaza y la persona vuelve a leer la nueva. Repetir la
   * aceptación no duplica la fila ni cambia la fecha original.
   */
  async aceptar(u: UsuarioSesion, s: SesionActual, version: string, ip?: string): Promise<TerminosAceptacionDto> {
    if (version !== TERMINOS.version) {
      throw new ForbiddenException('Los términos cambiaron: vuelve a leerlos y acéptalos de nuevo.');
    }
    const fila = await this.prisma.client.terminosAceptacion.upsert({
      where: { usuarioId_version: { usuarioId: u.id, version } },
      create: { empresaId: u.empresaId, usuarioId: u.id, version, cliente: s.cliente, ip: ip ?? null },
      update: {},
    });
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'terminos.aceptar',
        entidad: 'usuario',
        entidadId: String(u.id),
        despues: { version, cliente: s.cliente },
      },
    });
    return dto(fila);
  }

  /** Lo que RR.HH. ve en la página de la persona (`fichas.gestionar`); cada uno puede ver lo suyo. */
  async dePersona(u: UsuarioSesion, empleadoId: number): Promise<TerminosDePersona> {
    if (!tiene(u, 'fichas.gestionar') && u.empleadoId !== empleadoId) {
      throw new ForbiddenException('No tienes acceso a esta información');
    }
    const cuenta = await this.prisma.client.usuario.findFirst({
      where: { empleadoId, empresaId: u.empresaId },
      select: { id: true },
    });
    if (!cuenta) return { version: TERMINOS.version, conCuenta: false, aceptacion: null, pendiente: true };
    const aceptacion = await this.aceptacionDe(cuenta.id);
    return { version: TERMINOS.version, conCuenta: true, aceptacion, pendiente: aceptacion === null };
  }

  private async aceptacionDe(usuarioId: number): Promise<TerminosAceptacionDto | null> {
    const fila = await this.prisma.client.terminosAceptacion.findUnique({
      where: { usuarioId_version: { usuarioId, version: TERMINOS.version } },
    });
    return fila ? dto(fila) : null;
  }
}

function dto(f: { version: string; aceptado: Date; cliente: 'web' | 'movil' }): TerminosAceptacionDto {
  return { version: f.version, aceptado: f.aceptado.toISOString(), cliente: f.cliente };
}
