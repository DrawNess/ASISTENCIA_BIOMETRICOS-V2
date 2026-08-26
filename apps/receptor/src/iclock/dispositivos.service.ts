import { Injectable, Logger } from '@nestjs/common';
import type { Dispositivo } from '@asistencia/db';
import { PrismaService } from '../prisma.service';
import { ComandosService } from './comandos.service';

export const SUCURSAL_SIN_ASIGNAR = 'SIN';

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
      return db.dispositivo.update({
        where: { sn },
        data: {
          ultimaVez: ahora,
          estado: 'online',
          ...(tipo === 'getrequest' ? { ultimoGetrequest: ahora } : {}),
        },
      });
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
    // El handshake 3.x se anuncia con &pushver=; guardarlo ya permite elegir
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
    await this.comandos.asegurarSetupInicial(creado.id, pushver !== '');
    return creado;
  }
}
