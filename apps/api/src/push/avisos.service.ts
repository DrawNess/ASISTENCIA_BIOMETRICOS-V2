import { Injectable } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

/** Los tres interruptores de Configuracion → Notificaciones de la app (ADR-092). */
export type ClaveAviso = 'solicitudes' | 'anuncios' | 'cumpleanos';
export type AvisosPush = Record<ClaveAviso, boolean>;
export const PLANTILLA_CUMPLE = 'cumple_equipo';

/** Que plantillas de la campana apaga cada interruptor. Las demas salen siempre. */
const POR_PLANTILLA: Record<string, ClaveAviso> = {
  permiso_pendiente: 'solicitudes',
  permiso_pendiente_rrhh: 'solicitudes',
  permiso_visto_bueno: 'solicitudes',
  permiso_sin_visto_bueno: 'solicitudes',
  permiso_en_curso: 'solicitudes',
  permiso_hoja_firmada: 'solicitudes',
  permiso_aviso: 'solicitudes',
  permiso_anulado: 'solicitudes',
  adelanto_pendiente: 'solicitudes',
  hora_extra_pendiente: 'solicitudes',
  marca_fuera_horario: 'solicitudes',
  anuncio_nuevo: 'anuncios',
  anuncio_recordatorio: 'anuncios',
  [PLANTILLA_CUMPLE]: 'cumpleanos',
};

/** Lo guardado en `usuario.avisos_push` (o nada) como los tres valores; lo que falta esta prendido. */
export function avisosDesde(valor: unknown): AvisosPush {
  const v = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>;
  return { solicitudes: v.solicitudes !== false, anuncios: v.anuncios !== false, cumpleanos: v.cumpleanos !== false };
}

/** Si un aviso de esa plantilla debe salir por push a esta persona. */
export function permiteAviso(avisos: AvisosPush, plantilla: string): boolean {
  const clave = POR_PLANTILLA[plantilla];
  return clave ? avisos[clave] : true;
}

/**
 * Las preferencias de avisos por push de cada persona (ADR-092). Solo
 * recortan lo que sale al celular: la campana de la web y de la app sigue
 * mostrando todo (salvo el cumpleaños, que no se crea si esta apagado).
 */
@Injectable()
export class AvisosService {
  constructor(private readonly prisma: PrismaService) {}

  async deUsuario(usuarioId: number): Promise<AvisosPush> {
    const fila = await this.prisma.client.usuario.findUnique({ where: { id: usuarioId }, select: { avisosPush: true } });
    return avisosDesde(fila?.avisosPush);
  }

  async deUsuarios(ids: number[]): Promise<Map<number, AvisosPush>> {
    const filas = await this.prisma.client.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, avisosPush: true } });
    return new Map(filas.map((f) => [f.id, avisosDesde(f.avisosPush)]));
  }

  async fijar(u: UsuarioSesion, cambios: Partial<AvisosPush>): Promise<AvisosPush> {
    const nuevo = { ...(await this.deUsuario(u.id)), ...cambios };
    await this.prisma.client.usuario.update({ where: { id: u.id }, data: { avisosPush: nuevo } });
    return nuevo;
  }
}
