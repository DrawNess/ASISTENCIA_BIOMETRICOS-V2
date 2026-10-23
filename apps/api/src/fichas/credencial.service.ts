import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

/** Cuanto vale cada codigo del reverso de la credencial (la app pide uno nuevo cada 10 s). */
export const CREDENCIAL_VIGENCIA_S = 30;
const CLAVE_AJUSTE = 'credencial.secreto';
const PREFIJO = 'GX1';

export interface EmpleadoCredencial {
  id: number;
  nombre: string;
  codigo: string;
  fotoUrl: string | null;
  area: string | null;
}

export interface ResultadoValidacion {
  valido: boolean;
  motivo: string | null;
  empleado: EmpleadoCredencial | null;
}

/**
 * La credencial digital (ADR-091): el QR del reverso es un token firmado con
 * HMAC que vence a los 30 s, asi una captura de pantalla deja de servir
 * enseguida. El secreto se genera una vez por empresa y vive en `ajuste`
 * (`credencial.secreto`), sin variables de entorno nuevas.
 *
 * Token: `GX1.<empresaId>.<empleadoId>.<venceMs>.<firma>` (firma: 22 chars
 * de HMAC-SHA256 en base64url). Corto a proposito para que el QR sea legible.
 */
@Injectable()
export class CredencialService {
  constructor(private readonly prisma: PrismaService) {}

  private async secreto(empresaId: number): Promise<Buffer> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE } },
    });
    const guardado = (fila?.valor as { secreto?: unknown } | null)?.secreto;
    if (typeof guardado === 'string' && guardado.length >= 32) return Buffer.from(guardado, 'base64url');
    const nuevo = randomBytes(32).toString('base64url');
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE } },
      create: { empresaId, clave: CLAVE_AJUSTE, valor: { secreto: nuevo } },
      update: { valor: { secreto: nuevo } },
    });
    return Buffer.from(nuevo, 'base64url');
  }

  private firmar(secreto: Buffer, carga: string): string {
    return createHmac('sha256', secreto).update(carga).digest('base64url').slice(0, 22);
  }

  /** Un codigo nuevo para la propia credencial. Suspendida (empleado inactivo): 403. */
  async token(u: UsuarioSesion) {
    if (!u.empleadoId) throw new BadRequestException('Tu cuenta no esta vinculada a un empleado');
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: u.empleadoId, empresaId: u.empresaId },
      select: { activo: true },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    if (!empleado.activo) throw new ForbiddenException('La credencial esta suspendida');
    const vence = Date.now() + CREDENCIAL_VIGENCIA_S * 1000;
    const carga = `${PREFIJO}.${u.empresaId}.${u.empleadoId}.${vence}`;
    const firma = this.firmar(await this.secreto(u.empresaId), carga);
    return { token: `${carga}.${firma}`, expiraEn: CREDENCIAL_VIGENCIA_S, vence: new Date(vence).toISOString() };
  }

  /**
   * Porteria lee el QR y pregunta quien es. Devuelve `valido` y, cuando se
   * reconoce al empleado (aunque el codigo haya vencido), sus datos para que
   * quien revisa pueda comparar la cara con la foto.
   */
  async validar(u: UsuarioSesion, token: string): Promise<ResultadoValidacion> {
    const invalido = (motivo: string): ResultadoValidacion => ({ valido: false, motivo, empleado: null });
    const partes = token.trim().split('.');
    if (partes.length !== 5 || partes[0] !== PREFIJO) return invalido('El codigo no es de una credencial');
    const empresaId = Number(partes[1]);
    const empleadoId = Number(partes[2]);
    const vence = Number(partes[3]);
    if (!Number.isInteger(empresaId) || !Number.isInteger(empleadoId) || !Number.isFinite(vence)) {
      return invalido('El codigo no es de una credencial');
    }
    if (empresaId !== u.empresaId) return invalido('La credencial es de otra empresa');
    const esperada = Buffer.from(this.firmar(await this.secreto(empresaId), partes.slice(0, 4).join('.')));
    const firma = Buffer.from(partes[4] ?? '');
    if (firma.length !== esperada.length || !timingSafeEqual(firma, esperada)) return invalido('La firma no coincide');
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: {
        id: true,
        nombre: true,
        pin: true,
        activo: true,
        area: { select: { nombre: true } },
        ficha: { select: { fotoUrl: true } },
      },
    });
    if (!empleado) return invalido('El empleado ya no existe');
    const datos: EmpleadoCredencial = {
      id: empleado.id,
      nombre: empleado.nombre,
      codigo: empleado.pin.padStart(4, '0'),
      fotoUrl: empleado.ficha?.fotoUrl ?? null,
      area: empleado.area?.nombre ?? null,
    };
    if (vence < Date.now()) return { valido: false, motivo: 'El codigo vencio: pide que muestre uno nuevo', empleado: datos };
    if (!empleado.activo) return { valido: false, motivo: 'La credencial esta suspendida', empleado: datos };
    return { valido: true, motivo: null, empleado: datos };
  }
}
