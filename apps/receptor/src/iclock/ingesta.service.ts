import { Injectable, Logger } from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import {
  parseAttlog,
  parseOperlogUsers,
  parseQuerydataTransactions,
  parseQuerydataUsers,
  parseRtlog,
} from '@asistencia/domain';
import type { AttlogRecord } from '@asistencia/domain';
import type { Dispositivo, Empleado } from '@asistencia/db';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma.service';
import { ComandosService } from './comandos.service';

const TZ_DEFAULT = process.env.TZ_DEFAULT ?? 'America/La_Paz';

/**
 * Ingesta de datos empujados por el equipo (docs/02 § 4.1).
 * Idempotente por UNIQUE(dispositivo, pinRaw, punchTime).
 */
@Injectable()
export class IngestaService {
  private readonly logger = new Logger(IngestaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly comandos: ComandosService,
  ) {}

  async guardarAttlog(
    dispositivo: Dispositivo,
    body: string,
  ): Promise<{ nuevas: number; invalidas: number }> {
    return this.guardarMarcas(dispositivo, parseAttlog(body));
  }

  /** Marcas en formato rtlog (PUSH 3.x / SenseFace): mismo destino, otro parser. */
  async guardarRtlog(
    dispositivo: Dispositivo,
    body: string,
  ): Promise<{ nuevas: number; invalidas: number }> {
    return this.guardarMarcas(dispositivo, parseRtlog(body));
  }

  /** Historico PUSH 3.x: respuesta a DATA QUERY tablename=transaction. */
  async guardarQuerydataTransactions(
    dispositivo: Dispositivo,
    body: string,
  ): Promise<{ nuevas: number; invalidas: number }> {
    return this.guardarMarcas(dispositivo, parseQuerydataTransactions(body));
  }

  /**
   * Registrados del equipo PUSH 3.x (DATA QUERY tablename=user): crea los
   * empleados que falten y actualiza nombres. Es la fuente de nombres en 3.x
   * (el USERINFO clasico da Return=-629), asi que no se pide nada de vuelta.
   */
  async guardarQuerydataUsers(dispositivo: Dispositivo, body: string): Promise<number> {
    const users = parseQuerydataUsers(body);
    let actualizados = 0;
    for (const u of users) {
      const empleado = await this.resolverEmpleado(dispositivo, u.pin, { pedirNombre: false });
      if (u.name && empleado.nombreBiometrico !== u.name) {
        await this.prisma.client.empleado.update({
          where: { id: empleado.id },
          data: datosNombreDelEquipo(empleado, u.name),
        });
        actualizados += 1;
      }
    }
    return actualizados;
  }

  private async guardarMarcas(
    dispositivo: Dispositivo,
    parsed: { records: AttlogRecord[]; invalid: string[] },
  ): Promise<{ nuevas: number; invalidas: number }> {
    const { records, invalid } = parsed;
    if (invalid.length > 0) {
      this.logger.warn({ sn: dispositivo.sn, invalidas: invalid.slice(0, 3) });
    }
    if (records.length === 0) return { nuevas: 0, invalidas: invalid.length };

    const tz = await this.timezoneDe(dispositivo);
    const empleadoPorPin = new Map<string, Empleado>();
    const filas: Prisma.MarcacionCreateManyInput[] = [];

    for (const r of records) {
      let empleado = empleadoPorPin.get(r.pin);
      if (!empleado) {
        empleado = await this.alQueQuedo(await this.resolverEmpleado(dispositivo, r.pin));
        empleadoPorPin.set(r.pin, empleado);
      }
      filas.push({
        empresaId: dispositivo.empresaId,
        dispositivoId: dispositivo.id,
        empleadoId: empleado.id,
        pinRaw: r.pin,
        punchTime: localAUtc(r.time, tz),
        punchLocal: localNaive(r.time),
        status: r.status,
        verify: r.verify,
        raw: r.raw,
      });
    }

    const res = await this.prisma.client.marcacion.createMany({
      data: filas,
      skipDuplicates: true,
    });
    await this.detectarDesfaseReloj(dispositivo, records, tz);
    return { nuevas: res.count, invalidas: invalid.length };
  }

  /**
   * Reloj del equipo vs hora real (campo clockOffsetS del schema). Solo con
   * pushes chicos (tiempo real): un dump historico trae horas viejas y no
   * dice nada del reloj. Caso real: los M2F PRO-UD llegaron de fabrica con
   * la zona en GMT-3 y marcaban todo +1h — sin esta deteccion, la planilla
   * se llena de retrasos falsos sin que nadie sepa por que.
   */
  private async detectarDesfaseReloj(
    dispositivo: Dispositivo,
    records: AttlogRecord[],
    tz: string,
  ): Promise<void> {
    if (records.length === 0 || records.length > 3) return;
    const ultima = records[records.length - 1];
    if (!ultima) return;
    const offsetS = Math.round(
      (localNaive(ultima.time).getTime() - ahoraNaive(tz).getTime()) / 1000,
    );
    // fuera de +-26h no es reloj desfasado: es un push de marcas viejas (buffer)
    if (Math.abs(offsetS) > 26 * 3600) return;
    const previo = dispositivo.clockOffsetS ?? 0;
    if (Math.abs(offsetS - previo) < 60) return; // sin cambio relevante
    await this.prisma.client.dispositivo.update({
      where: { id: dispositivo.id },
      data: { clockOffsetS: offsetS },
    });
    if (Math.abs(offsetS) >= 120) {
      this.logger.warn({ sn: dispositivo.sn, evento: 'reloj_desfasado', offsetS });
    }
  }

  async guardarOperlog(dispositivo: Dispositivo, body: string): Promise<number> {
    const users = parseOperlogUsers(body);
    let actualizados = 0;
    for (const u of users) {
      if (!u.name) continue;
      const empleado = await this.resolverEmpleado(dispositivo, u.pin);
      // El equipo es la fuente del nombre del biometrico (auto-discovery V1). El nombre
      // que se muestra lo sigue solo mientras no haya nombre formal en la ficha (ADR-088).
      if (empleado.nombreBiometrico !== u.name) {
        await this.prisma.client.empleado.update({
          where: { id: empleado.id },
          data: datosNombreDelEquipo(empleado, u.name),
        });
        actualizados += 1;
      }
    }
    return actualizados;
  }

  /**
   * Marca -> empleado por (sucursal del equipo, pin). Si no existe, se crea
   * placeholder y se pide el nombre al equipo (sin spam: ADR-008).
   */
  private async resolverEmpleado(
    dispositivo: Dispositivo,
    pin: string,
    { pedirNombre = true }: { pedirNombre?: boolean } = {},
  ): Promise<Empleado> {
    const db = this.prisma.client;
    const clave = {
      empresaId: dispositivo.empresaId,
      sucursalId: dispositivo.sucursalId,
      pin,
    };
    const existente = await db.empleado.findUnique({
      where: { empresaId_sucursalId_pin: clave },
    });
    if (existente) return existente;

    try {
      const creado = await db.empleado.create({
        data: {
          ...clave,
          nombre: `ID ${pin}`,
          dispositivoHabitualId: dispositivo.id,
        },
      });
      this.logger.log({ sn: dispositivo.sn, pin, evento: 'empleado_placeholder' });
      if (pedirNombre) await this.comandos.encolarUserinfoSiFalta(dispositivo, pin);
      return creado;
    } catch (e) {
      // carrera entre dos pushes simultaneos: otro proceso ya lo creo
      const otraVez = await db.empleado.findUnique({
        where: { empresaId_sucursalId_pin: clave },
      });
      if (otraVez) return otraVez;
      throw e;
    }
  }

  /**
   * Un registro unido a otro de la misma persona (ADR-139, traslados): su ID del biométrico
   * sigue sirviendo, pero la marca va al registro que quedó. El nombre del equipo se sigue
   * guardando en el registro unido (cada equipo tiene el suyo).
   */
  private async alQueQuedo(empleado: Empleado): Promise<Empleado> {
    if (empleado.unidoAId === null) return empleado;
    const principal = await this.prisma.client.empleado.findUnique({ where: { id: empleado.unidoAId } });
    return principal ?? empleado;
  }

  private async timezoneDe(dispositivo: Dispositivo): Promise<string> {
    const sucursal = await this.prisma.client.sucursal.findUnique({
      where: { id: dispositivo.sucursalId },
      include: { empresa: { select: { timezone: true } } },
    });
    return sucursal?.timezone ?? sucursal?.empresa.timezone ?? TZ_DEFAULT;
  }
}

/** 'YYYY-MM-DD HH:MM:SS' hora de pared en `tz` -> instante UTC */
export function localAUtc(punchTime: string, tz: string): Date {
  const [fecha = '', hora = ''] = punchTime.split(' ');
  const [y = 0, mo = 1, d = 1] = fecha.split('-').map(Number);
  const [h = 0, mi = 0, s = 0] = hora.split(':').map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, s, tz).getTime());
}

/**
 * Hora de pared como timestamp naive (convencion: se guarda como si fuera
 * UTC; el motor la lee con getUTC*). Es la columna que agrupa jornadas.
 */
export function localNaive(punchTime: string): Date {
  return new Date(`${punchTime.replace(' ', 'T')}Z`);
}

/** Hora de pared ACTUAL en `tz`, como timestamp naive (misma convencion). */
export function ahoraNaive(tz: string): Date {
  const t = new TZDate(Date.now(), tz);
  return new Date(
    Date.UTC(
      t.getFullYear(),
      t.getMonth(),
      t.getDate(),
      t.getHours(),
      t.getMinutes(),
      t.getSeconds(),
    ),
  );
}

/**
 * Lo que se guarda cuando el equipo manda un nombre (ADR-088): siempre el nombre del
 * biometrico; el nombre que se muestra, solo si todavia seguia al equipo (placeholder
 * "ID 5" o igual al nombre viejo del equipo). Si la ficha ya le puso el nombre formal,
 * no se toca.
 */
export function datosNombreDelEquipo(empleado: Empleado, nombreEquipo: string): { nombreBiometrico: string; nombre?: string } {
  const seguiaAlEquipo =
    empleado.nombreBiometrico === null ? empleado.nombre === `ID ${empleado.pin}` || empleado.nombre === nombreEquipo : empleado.nombre === empleado.nombreBiometrico;
  return seguiaAlEquipo ? { nombreBiometrico: nombreEquipo, nombre: nombreEquipo } : { nombreBiometrico: nombreEquipo };
}
