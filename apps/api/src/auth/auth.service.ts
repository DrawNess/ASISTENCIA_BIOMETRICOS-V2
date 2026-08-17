import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import { verify } from '@node-rs/argon2';
import type { LoginInput, UsuarioSesion } from '@asistencia/shared';
import type { Usuario } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';

interface LoginMeta {
  ip?: string;
  userAgent?: string;
}

/** Rate limit de login: cache efimero en memoria (permitido por ADR-004). */
const MAX_INTENTOS = 5;
const VENTANA_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  private intentos = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async login(
    input: LoginInput,
    meta: LoginMeta,
  ): Promise<{ token: string; expira: Date; usuario: UsuarioSesion }> {
    this.checkRateLimit(`${meta.ip ?? '?'}:${input.email}`);

    // findFirst: el unique es (empresaId, email); la operacion es single-tenant en F1 (ADR-006)
    const usuario = await this.prisma.client.usuario.findFirst({
      where: { email: input.email, activo: true },
    });
    const passwordOk =
      usuario !== null && (await verify(usuario.passwordHash, input.password).catch(() => false));
    if (!usuario || !passwordOk) {
      this.registrarFallo(`${meta.ip ?? '?'}:${input.email}`);
      throw new UnauthorizedException('Email o contrasena incorrectos');
    }

    const token = randomBytes(32).toString('base64url');
    const expira = new Date(Date.now() + config.sessionTtlHours * 3600 * 1000);
    await this.prisma.client.$transaction([
      this.prisma.client.sesion.create({
        data: {
          tokenHash: hashToken(token),
          usuarioId: usuario.id,
          expira,
          ip: meta.ip,
          userAgent: meta.userAgent?.slice(0, 300),
        },
      }),
      this.prisma.client.usuario.update({
        where: { id: usuario.id },
        data: { ultimoLogin: new Date() },
      }),
    ]);

    this.intentos.delete(`${meta.ip ?? '?'}:${input.email}`);
    return { token, expira, usuario: toUsuarioSesion(usuario) };
  }

  /** Resuelve una sesion valida a su usuario, o null. Usado por SessionGuard. */
  async usuarioDeSesion(token: string): Promise<UsuarioSesion | null> {
    const sesion = await this.prisma.client.sesion.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { usuario: true },
    });
    if (!sesion || sesion.expira < new Date() || !sesion.usuario.activo) return null;
    return toUsuarioSesion(sesion.usuario);
  }

  async logout(token: string): Promise<void> {
    await this.prisma.client.sesion
      .delete({ where: { tokenHash: hashToken(token) } })
      .catch(() => undefined); // sesion ya inexistente: logout idempotente
  }

  private checkRateLimit(key: string): void {
    const entry = this.intentos.get(key);
    if (entry && entry.resetAt > Date.now() && entry.count >= MAX_INTENTOS) {
      throw new HttpException(
        'Demasiados intentos. Espera 15 minutos.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private registrarFallo(key: string): void {
    const entry = this.intentos.get(key);
    if (!entry || entry.resetAt < Date.now()) {
      this.intentos.set(key, { count: 1, resetAt: Date.now() + VENTANA_MS });
    } else {
      entry.count += 1;
    }
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toUsuarioSesion(u: Usuario): UsuarioSesion {
  return {
    id: u.id,
    empresaId: u.empresaId,
    email: u.email,
    rol: u.rol,
    nombreCompleto: u.nombreCompleto,
    empleadoId: u.empleadoId,
    canEditMarks: u.canEditMarks,
  };
}
