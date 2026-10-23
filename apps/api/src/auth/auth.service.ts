import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { hash as argonHash, verify } from '@node-rs/argon2';
import type { CelularSesion, LoginInput, LoginMovilInput, UsuarioSesion } from '@asistencia/shared';
import type { Usuario } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from './permisos-acceso.service';
import { TERMINOS } from '../terminos/terminos.texto';
import { config } from '../config';

interface LoginMeta {
  ip?: string;
  userAgent?: string;
}

/** Lo que el guard deja en el request ademas del usuario. */
export interface SesionActual {
  cliente: 'web' | 'movil';
  celularId: number | null;
}

/** La sesion de la app se renueva con el uso cuando le queda menos de la mitad. */
const RENOVAR_MOVIL_MS = 60 * 60 * 1000;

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
    movil?: LoginMovilInput['celular'],
  ): Promise<{
    token: string;
    expira: Date;
    usuario: UsuarioSesion;
    celular: CelularSesion | null;
  }> {
    this.checkRateLimit(`${meta.ip ?? '?'}:${input.email}`);

    // findFirst: el unique es (empresaId, email); la operacion es single-tenant en F1 (ADR-006)
    const usuario = await this.prisma.client.usuario.findFirst({
      where: { email: input.email, activo: true },
    });
    const passwordOk =
      usuario !== null && (await this.verificarPassword(usuario.passwordHash, input.password));
    if (!usuario || !passwordOk) {
      this.registrarFallo(`${meta.ip ?? '?'}:${input.email}`);
      throw new UnauthorizedException('Email o contraseña incorrectos');
    }
    // Hash legado de V1 (scrypt): re-hashear a argon2id en el primer login OK
    if (usuario.passwordHash.startsWith('scrypt$')) {
      await this.prisma.client.usuario.update({
        where: { id: usuario.id },
        data: { passwordHash: await argonHash(input.password) },
      });
    }

    // La app entra con su celular (ADR-066): se registra o se reconoce.
    const celular = movil ? await this.registrarCelular(usuario, movil) : null;

    const token = randomBytes(32).toString('base64url');
    const expira = new Date(
      Date.now() +
        (movil ? config.sessionTtlMovilDias * 86_400_000 : config.sessionTtlHours * 3600 * 1000),
    );
    await this.prisma.client.$transaction([
      this.prisma.client.sesion.create({
        data: {
          tokenHash: hashToken(token),
          usuarioId: usuario.id,
          expira,
          ip: meta.ip,
          userAgent: meta.userAgent?.slice(0, 300),
          ...(celular
            ? { cliente: 'movil' as const, celularId: celular.id, ultimoUso: new Date() }
            : {}),
        },
      }),
      this.prisma.client.usuario.update({
        where: { id: usuario.id },
        data: { ultimoLogin: new Date() },
      }),
    ]);

    this.intentos.delete(`${meta.ip ?? '?'}:${input.email}`);
    const sesion = await this.conPermisos(toUsuarioSesion(usuario));
    return { token, expira, usuario: await this.conFotoPerfil(sesion), celular };
  }

  /**
   * El celular con el que entra la app. Se reconoce por el identificador y el
   * secreto que la app guarda al instalarse. El primero de cada persona queda
   * activo para marcar; los siguientes entran a la app pero no marcan hasta
   * que la persona lo pida y RRHH lo apruebe. Un celular dado de baja no vuelve
   * a quedar activo solo.
   */
  private async registrarCelular(
    usuario: Usuario,
    c: LoginMovilInput['celular'],
  ): Promise<CelularSesion> {
    const secretoHash = hashToken(c.secreto);
    const datos = {
      nombre: c.nombre ?? null,
      plataforma: c.plataforma ?? null,
      versionApp: c.versionApp ?? null,
      ultimoUso: new Date(),
    };
    const ya = await this.prisma.client.celular.findUnique({
      where: { usuarioId_instalacion: { usuarioId: usuario.id, instalacion: c.instalacion } },
    });
    if (ya) {
      if (!iguales(ya.secretoHash, secretoHash)) {
        throw new UnauthorizedException(
          'Este celular no coincide con el registrado. Reinstala la app o pide ayuda a RR.HH.',
        );
      }
      const act = await this.prisma.client.celular.update({ where: { id: ya.id }, data: datos });
      return { id: act.id, estado: act.estado, nombre: act.nombre };
    }
    const tuvo = await this.prisma.client.celular.count({
      where: { usuarioId: usuario.id, estado: { in: ['activo', 'revocado'] } },
    });
    const nuevo = await this.prisma.client.celular.create({
      data: {
        empresaId: usuario.empresaId,
        usuarioId: usuario.id,
        instalacion: c.instalacion,
        secretoHash,
        estado: tuvo === 0 ? 'activo' : 'inactivo',
        ...datos,
      },
    });
    return { id: nuevo.id, estado: nuevo.estado, nombre: nuevo.nombre };
  }

  /** Resuelve una sesion valida a su usuario, o null. Usado por SessionGuard. */
  async usuarioDeSesion(token: string): Promise<UsuarioSesion | null> {
    return (await this.sesionDe(token))?.usuario ?? null;
  }

  /**
   * La sesion con su usuario y, en la app, su celular. La de la app se renueva
   * con el uso: quien la usa seguido no vuelve a escribir la contrasena.
   */
  /**
   * La sesion con su foto de perfil y si le falta aceptar los terminos vigentes
   * (ADR-084): solo para /auth/me y el login, no hace falta en cada pedido.
   */
  async conFotoPerfil(u: UsuarioSesion): Promise<UsuarioSesion> {
    const aceptado = await this.prisma.client.terminosAceptacion.findUnique({
      where: { usuarioId_version: { usuarioId: u.id, version: TERMINOS.version } },
      select: { id: true },
    });
    const terminosPendientes = aceptado === null;
    // La clave inicial del admin se cambia al entrar (ADR-093).
    const cuenta = await this.prisma.client.usuario.findUnique({ where: { id: u.id }, select: { debeCambiarClave: true } });
    const debeCambiarClave = cuenta?.debeCambiarClave === true;
    if (u.empleadoId === null) return { ...u, fotoUrl: null, terminosPendientes, debeCambiarClave };
    const ficha = await this.prisma.client.empleadoFicha.findUnique({
      where: { empleadoId: u.empleadoId },
      select: { fotoUrl: true },
    });
    return { ...u, fotoUrl: ficha?.fotoUrl ?? null, terminosPendientes, debeCambiarClave };
  }

  async sesionDe(token: string): Promise<({ usuario: UsuarioSesion } & SesionActual) | null> {
    const tokenHash = hashToken(token);
    const sesion = await this.prisma.client.sesion.findUnique({
      where: { tokenHash },
      include: { usuario: true },
    });
    if (!sesion || sesion.expira < new Date() || !sesion.usuario.activo) return null;
    if (
      sesion.cliente === 'movil' &&
      (!sesion.ultimoUso || Date.now() - sesion.ultimoUso.getTime() > RENOVAR_MOVIL_MS)
    ) {
      await this.prisma.client.sesion
        .update({
          where: { tokenHash },
          data: {
            ultimoUso: new Date(),
            expira: new Date(Date.now() + config.sessionTtlMovilDias * 86_400_000),
          },
        })
        .catch(() => undefined);
    }
    return {
      usuario: await this.conPermisos(toUsuarioSesion(sesion.usuario)),
      cliente: sesion.cliente,
      celularId: sesion.celularId,
    };
  }

  /** Los permisos efectivos van en la sesion (ADR-029): la API los exige y la pantalla los usa. */
  private async conPermisos(u: UsuarioSesion): Promise<UsuarioSesion> {
    return { ...u, permisos: await this.acceso.efectivos(u) };
  }

  async logout(token: string): Promise<void> {
    const sesion = await this.prisma.client.sesion
      .findUnique({ where: { tokenHash: hashToken(token) }, select: { tokenHash: true, celularId: true } })
      .catch(() => null);
    if (!sesion) return; // sesion ya inexistente: logout idempotente
    // Al salir, ese celular deja de recibir push (ADR-077).
    if (sesion.celularId) {
      await this.prisma.client.celular
        .update({ where: { id: sesion.celularId }, data: { pushToken: null, pushActualizado: new Date() } })
        .catch(() => undefined);
    }
    await this.prisma.client.sesion.delete({ where: { tokenHash: sesion.tokenHash } }).catch(() => undefined);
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
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    await this.prisma.client.$transaction([
      this.prisma.client.usuario.update({
        where: { id: usuarioId },
        // Ya eligio una clave suya: deja de pedirsela al entrar (ADR-093).
        data: { passwordHash: await argonHash(nueva), debeCambiarClave: false },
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

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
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
