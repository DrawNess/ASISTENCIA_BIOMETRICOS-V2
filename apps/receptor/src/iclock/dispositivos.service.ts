import { Injectable, Logger } from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import { esPush3x } from '@asistencia/domain';
import type { Dispositivo } from '@asistencia/db';
import { PrismaService } from '../prisma.service';
import { ComandosService } from './comandos.service';

export const SUCURSAL_SIN_ASIGNAR = 'SIN';
const TZ_DEFAULT = process.env.TZ_DEFAULT ?? 'America/La_Paz';

/**
 * Registro y contacto de dispositivos. Un SN desconocido se auto-registra en
 * la sucursal 'SIN' (sin asignar) de la primera empresa y dispara su setup
 * inicial (historico + registrados) solo, sin pasos manuales; el admin luego
 * le asigna sucursal real en la web (doc 03 § 2, doc 09 § 4).
 */
@Injectable()
export class DispositivosService {
  private readonly logger = new Logger(DispositivosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly comandos: ComandosService,
  ) {}

  /**
   * Offset UTC en minutos de la zona del equipo (La Paz = -240), para el
   * TimeZone del handshake: el equipo sincroniza su reloj con el header Date
   * (GMT) y lo pasa a local con esta zona. Sin dispositivo: zona por defecto.
   */
  async offsetTzMin(dispositivo: Dispositivo | null): Promise<number> {
    let tz = TZ_DEFAULT;
    if (dispositivo) {
      const sucursal = await this.prisma.client.sucursal.findUnique({
        where: { id: dispositivo.sucursalId },
        include: { empresa: { select: { timezone: true } } },
      });
      tz = sucursal?.timezone ?? sucursal?.empresa.timezone ?? TZ_DEFAULT;
    }
    return -new TZDate(Date.now(), tz).getTimezoneOffset();
  }

  /** Mezcla pares clave=valor (registry/OPTIONS del equipo) dentro de `info`. */
  async guardarInfo(dispositivoId: number, info: Record<string, string>): Promise<void> {
    if (Object.keys(info).length === 0) return;
    const db = this.prisma.client;
    const actual = await db.dispositivo.findUnique({
      where: { id: dispositivoId },
      select: { info: true },
    });
    const base =
      actual && typeof actual.info === 'object' && actual.info !== null ? actual.info : {};
    await db.dispositivo.update({
      where: { id: dispositivoId },
      data: { info: { ...base, ...info } },
    });
  }

  async registrarContacto(
    sn: string,
    tipo: 'handshake' | 'getrequest' | 'push' | 'registry',
    pushver = '',
  ): Promise<Dispositivo | null> {
    if (!sn) return null;
    const db = this.prisma.client;
    const ahora = new Date();

    const existente = await db.dispositivo.findUnique({ where: { sn } });
    if (existente) {
      const actualizado = await db.dispositivo.update({
        where: { sn },
        data: {
          ultimaVez: ahora,
          estado: 'online',
          ...(tipo === 'getrequest' ? { ultimoGetrequest: ahora } : {}),
        },
      });
      // Auto-curado en cada handshake (son esporadicos: boot/reconexion):
      // asegura el setup inicial con la generacion correcta aunque el equipo
      // se haya creado antes del plug-and-play o con la sintaxis equivocada
      if (tipo === 'handshake') {
        if (pushver && !esPush3x(actualizado.info) && esPush3x({ PushVersion: pushver })) {
          await this.guardarInfo(actualizado.id, { PushVersion: pushver });
        }
        const es3x = esPush3x(actualizado.info) || esPush3x({ PushVersion: pushver });
        await this.comandos.asegurarSetupInicial(actualizado.id, es3x);
      }
      return actualizado;
    }

    const empresa = await db.empresa.findFirst({ orderBy: { id: 'asc' } });
    if (!empresa) {
      this.logger.warn(`SN ${sn} contacto sin empresa seed — ignorado`);
      return null;
    }
    const sucursal = await db.sucursal.upsert({
      where: { empresaId_codigo: { empresaId: empresa.id, codigo: SUCURSAL_SIN_ASIGNAR } },
      update: {},
      create: { empresaId: empresa.id, codigo: SUCURSAL_SIN_ASIGNAR, nombre: 'Sin asignar' },
    });
    this.logger.log(`Dispositivo nuevo auto-registrado: ${sn}`);
    // El handshake se anuncia con &pushver=; guardarlo ya permite elegir
    // la sintaxis correcta de comandos aunque el registry aun no haya llegado
    const creado = await db.dispositivo.create({
      data: {
        empresaId: empresa.id,
        sucursalId: sucursal.id,
        sn,
        estado: 'online',
        ultimaVez: ahora,
        ...(pushver ? { info: { PushVersion: pushver } } : {}),
        ...(tipo === 'getrequest' ? { ultimoGetrequest: ahora } : {}),
      },
    });
    await this.comandos.asegurarSetupInicial(creado.id, esPush3x({ PushVersion: pushver }));
    return creado;
  }
}
