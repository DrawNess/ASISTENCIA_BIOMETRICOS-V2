import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { hash as argonHash, verify } from '@node-rs/argon2';
import type { LoginInput, UsuarioSesion } from '@asistencia/shared';
import type { Usuario } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from './permisos-acceso.service';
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

  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
  ) {}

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
      usuario !== null && (await this.verificarPassword(usuario.passwordHash, input.password));
    if (!usuario || !passwordOk) {
      this.registrarFallo(`${meta.ip ?? '?'}:${input.email}`);
      throw new UnauthorizedException('Email o contrasena incorrectos');
    }
    // Hash legado de V1 (scrypt): re-hashear a argon2id en el primer login OK
    if (usuario.passwordHash.startsWith('scrypt$')) {
      await this.prisma.client.usuario.update({
        where: { id: usuario.id },
        data: { passwordHash: await argonHash(input.password) },
      });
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
    return { token, expira, usuario: await this.conPermisos(toUsuarioSesion(usuario)) };
  }

  /** Resuelve una sesion valida a su usuario, o null. Usado por SessionGuard. */
  async usuarioDeSesion(token: string): Promise<UsuarioSesion | null> {
    const sesion = await this.prisma.client.sesion.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { usuario: true },
    });
    if (!sesion || sesion.expira < new Date() || !sesion.usuario.activo) return null;
    return this.conPermisos(toUsuarioSesion(sesion.usuario));
  }

  /** Los permisos efectivos van en la sesion (ADR-029): la API los exige y la pantalla los usa. */
  private async conPermisos(u: UsuarioSesion): Promise<UsuarioSesion> {
    return { ...u, permisos: await this.acceso.efectivos(u) };
  }

  async logout(token: string): Promise<void> {
    await this.prisma.client.sesion
      .delete({ where: { tokenHash: hashToken(token) } })
      .catch(() => undefined); // sesion ya inexistente: logout idempotente
  }

  /**
   * Cambio de contrasena propio: verifica la actual y re-hashea a argon2id.
   * Cierra las DEMAS sesiones del usuario (mantiene la que hace el cambio).
   */
  async cambiarPasswordPropio(
    usuarioId: number,
    actual: string,
    nueva: string,
    tokenActual: string | undefined,
  ): Promise<void> {
    const usuario = await this.prisma.client.usuario.findUnique({ where: { id: usuarioId } });
    if (!usuario) throw new UnauthorizedException();
    if (!(await this.verificarPassword(usuario.passwordHash, actual))) {
      throw new BadRequestException('La contrasena actual no es correcta');
    }
    await this.prisma.client.$transaction([
      this.prisma.client.usuario.update({
        where: { id: usuarioId },
        data: { passwordHash: await argonHash(nueva) },
      }),
      this.prisma.client.sesion.deleteMany({
        where: {
          usuarioId,
          ...(tokenActual ? { tokenHash: { not: hashToken(tokenActual) } } : {}),
        },
      }),
    ]);
  }

  /** Verifica argon2id (V2) o el formato legado de V1: scrypt$N$r$p$salt$hash */
  private async verificarPassword(passwordHash: string, password: string): Promise<boolean> {
    if (passwordHash.startsWith('scrypt$')) {
      try {
        const [, n, r, p, saltHex, hashHex] = passwordHash.split('$');
        const esperado = Buffer.from(hashHex ?? '', 'hex');
        const calculado = scryptSync(password, Buffer.from(saltHex ?? '', 'hex'), esperado.length, {
          N: Number(n),
          r: Number(r),
          p: Number(p),
          maxmem: 128 * 1024 * 1024,
        });
        return esperado.length > 0 && timingSafeEqual(esperado, calculado);
      } catch {
        return false;
      }
    }
    return verify(passwordHash, password).catch(() => false);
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
    permisos: [],
  };
}
