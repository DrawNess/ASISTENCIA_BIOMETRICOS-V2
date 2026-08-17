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
import { loginSchema, type UsuarioSesion } from '@asistencia/shared';
import { AuthService } from './auth.service';
import { SessionGuard } from './session.guard';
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

  @Get('me')
  @UseGuards(SessionGuard)
  me(@UsuarioActual() usuario: UsuarioSesion): UsuarioSesion {
    return usuario;
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<{ ok: boolean }> {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) await this.auth.logout(token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }
}
