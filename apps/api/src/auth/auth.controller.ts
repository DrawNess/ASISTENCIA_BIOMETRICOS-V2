import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  cambiarPasswordSchema,
  loginMovilSchema,
  loginSchema,
  type LoginMovilRespuesta,
  type UsuarioSesion,
} from '@asistencia/shared';
import { AuthService } from './auth.service';
import { SessionGuard, tokenDeSesion } from './session.guard';
import { UsuarioActual } from './usuario.decorator';
import { config, SESSION_COOKIE } from '../config';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<UsuarioSesion> {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Datos invalidos');
    }
    const { token, expira, usuario } = await this.auth.login(parsed.data, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      path: '/',
      expires: expira,
    });
    return usuario;
  }

  /**
   * Login de la app del celular (ADR-066): sin cookie; devuelve el token para
   * `Authorization: Bearer` y el estado del celular (si puede marcar desde ahi).
   */
  @Post('movil/login')
  @HttpCode(200)
  async loginMovil(
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<LoginMovilRespuesta> {
    const parsed = loginMovilSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Datos invalidos');
    }
    const { email, password, celular } = parsed.data;
    const r = await this.auth.login(
      { email, password },
      { ip: req.ip, userAgent: req.headers['user-agent'] },
      celular,
    );
    return {
      token: r.token,
      expira: r.expira.toISOString(),
      usuario: r.usuario,
      celular: r.celular!,
    };
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@UsuarioActual() usuario: UsuarioSesion): Promise<UsuarioSesion> {
    return this.auth.conFotoPerfil(usuario);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<{ ok: boolean }> {
    const token = tokenDeSesion(req);
    if (token) await this.auth.logout(token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Post('cambiar-password')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async cambiarPassword(
    @UsuarioActual() usuario: UsuarioSesion,
    @Req() req: FastifyRequest,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const parsed = cambiarPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Datos invalidos');
    }
    await this.auth.cambiarPasswordPropio(
      usuario.id,
      parsed.data.actual,
      parsed.data.nueva,
      tokenDeSesion(req),
    );
    return { ok: true };
  }
}
