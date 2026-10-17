import { BadRequestException, Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { z } from 'zod';
import type { SesionActual } from '../auth/auth.service';
import { Permiso, RolesGuard } from '../auth/roles.guard';
import { SessionGuard } from '../auth/session.guard';
import { SesionDelRequest, UsuarioActual } from '../auth/usuario.decorator';
import { UsoService } from './uso.service';

const eventoSchema = z.object({
  tipo: z.enum(['pantalla', 'accion', 'error']),
  nombre: z.string().trim().min(1).max(120),
  detalle: z.string().trim().max(300).nullish(),
  duracionMs: z.number().int().min(0).max(86_400_000).nullish(),
  /** Cuando paso, en ISO; si falta o no sirve, vale el momento en que llego. */
  en: z.string().max(40).nullish(),
});

const loteSchema = z.object({
  eventos: z.array(eventoSchema).max(200),
  versionApp: z.string().trim().max(40).nullish(),
});

const PERIODOS = new Set([7, 30, 90]);

/**
 * Uso de la app y la web (ADR-072). Cualquier sesion manda lo suyo por lotes;
 * los indicadores los ve solo quien tiene `uso.ver` (el admin).
 */
@Controller('uso')
@UseGuards(SessionGuard, RolesGuard)
export class UsoController {
  constructor(private readonly uso: UsoService) {}

  /** Un lote de eventos del cliente que esta conectado (la sesion dice si es web o app). */
  @Post()
  registrar(@UsuarioActual() u: UsuarioSesion, @SesionDelRequest() s: SesionActual, @Body() body: unknown) {
    const parsed = loteSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Eventos de uso inválidos');
    return this.uso.registrar(u, s, parsed.data.eventos, parsed.data.versionApp ?? null);
  }

  /** Los indicadores del periodo (7, 30 o 90 dias): activos, por dia, pantallas, acciones, errores, areas, versiones. */
  @Get('resumen')
  @Permiso('uso.ver')
  resumen(@UsuarioActual() u: UsuarioSesion, @Query('dias') dias?: string) {
    return this.uso.resumen(u, this.periodo(dias));
  }

  /** Persona por persona: ultimo acceso desde la app y la web, dias activos, que mas abre, version y celular. */
  @Get('personas')
  @Permiso('uso.ver')
  personas(@UsuarioActual() u: UsuarioSesion, @Query('dias') dias?: string) {
    return this.uso.personas(u, this.periodo(dias));
  }

  private periodo(dias?: string): number {
    const n = Number(dias);
    return PERIODOS.has(n) ? n : 30;
  }
}
