import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import { ALERTAS_MARCA_MOVIL, horaParaErp, type AlertaMarcaMovil } from '@asistencia/domain';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SOLO_RRHH_VE_ANTERIORES, primerDiaVisible } from '../reportes/historial-propio';

const TZ_DEFAULT = process.env.TZ_DEFAULT ?? 'America/La_Paz';

export interface MarcaManualInput {
  empleadoId: number;
  fecha: string; // YYYY-MM-DD (fecha operativa/local)
  hora: string; // HH:MM
  motivo: string;
}

/**
 * Marcas manuales (docs V1 EDICION_MANUAL_MARCAS): para corregir dias REVISAR
 * o ausencias con evidencia externa. El biometrico nunca se edita; estas van
 * con origen=manual, motivo obligatorio y auditoria. El tipo (entrada/salida)
 * lo decide el motor por proximidad, igual que una marca real.
 */
/** Lo que RR.HH. dice que es una marca (ADR-132 y 136). */
export type RolElegido = 'entrada_jornada' | 'salida_descanso' | 'entrada_descanso' | 'salida_jornada' | 'extra';

@Injectable()
export class MarcasService {
  constructor(private readonly prisma: PrismaService) {}

  /** Marcas de un empleado en una fecha local (para el modal de edicion). */
  async delDia(u: UsuarioSesion, empleadoId: number, fecha: string) {
    await this.empleadoDe(u, empleadoId);
    return this.prisma.client.marcacion.findMany({
      where: {
        empresaId: u.empresaId,
        empleadoId,
        punchLocal: {
          gte: new Date(`${fecha}T00:00:00Z`),
          lt: new Date(`${fecha}T23:59:59Z`),
        },
      },
      select: {
        id: true,
        punchLocal: true,
        origen: true,
        motivo: true,
        movil: { select: SELECT_MOVIL },
        dispositivo: { select: { alias: true } },
        eleccion: { select: { rol: true, en: true, por: { select: { nombreCompleto: true, email: true } } } },
      },
      orderBy: { punchLocal: 'asc' },
    }).then((xs) =>
      xs.map(({ eleccion, dispositivo, ...m }) => ({
        ...m,
        movil: resumenMovil(m.movil),
        reloj: dispositivo?.alias ?? null,
        // Lo que eligio RR.HH. que sea esta marca (ADR-132).
        eleccion: eleccion ? { rol: eleccion.rol, por: eleccion.por.nombreCompleto || eleccion.por.email, en: eleccion.en.toISOString() } : null,
      })),
    );
  }

  /**
   * Mis marcas de un dia (autoservicio): hora, origen, equipo y sucursal, y
   * las correcciones de RRHH (marcas manuales agregadas o borradas) de ese dia.
   */
  async miDia(u: UsuarioSesion, fecha: string) {
    if (!u.empleadoId) return { marcas: [], rechazadas: [], cambios: [] };
    // Los dias de meses anteriores, solo con `asistencia.historial` (ADR-076).
    const desdeVisible = await primerDiaVisible(this.prisma, u);
    if (desdeVisible && fecha < desdeVisible) throw new ForbiddenException(SOLO_RRHH_VE_ANTERIORES);
    const desde = new Date(`${fecha}T00:00:00Z`);
    const hasta = new Date(desde.getTime() + 86_400_000);
    const nombre = (x: { nombreCompleto: string | null; email: string } | null) => (x ? x.nombreCompleto || x.email : null);
    const [marcas, cambios] = await Promise.all([
      this.prisma.client.marcacion.findMany({
        where: { empresaId: u.empresaId, empleadoId: u.empleadoId, punchLocal: { gte: desde, lt: hasta } },
        select: {
          id: true,
          punchLocal: true,
          origen: true,
          motivo: true,
          dispositivo: { select: { alias: true, sucursal: { select: { nombre: true } } } },
          creadoPor: { select: { nombreCompleto: true, email: true } },
          movil: { select: SELECT_MOVIL },
        },
        orderBy: { punchLocal: 'asc' },
      }),
      this.prisma.client.auditoria.findMany({
        where: {
          empresaId: u.empresaId,
          entidad: 'marcacion',
          accion: { in: ['marca.crear_manual', 'marca.borrar_manual'] },
          despues: { path: ['empleadoId'], equals: u.empleadoId },
          OR: [
            { despues: { path: ['fecha'], equals: fecha } },
            { despues: { path: ['punchLocal'], string_starts_with: fecha } },
          ],
        },
        select: { accion: true, cuando: true, despues: true, usuario: { select: { nombreCompleto: true, email: true } } },
        orderBy: { cuando: 'asc' },
      }),
    ]);
    return {
      marcas: marcas.map((m) => ({
        id: m.id,
        // punchLocal es la hora local "tal cual" (naive): HH:MM:SS como la ve el motor
        hora: m.punchLocal.toISOString().slice(11, 19),
        origen: m.origen,
        motivo: m.motivo,
        equipo: m.dispositivo?.alias ?? null,
        sucursal: m.dispositivo?.sucursal.nombre ?? null,
        agregadaPor: nombre(m.creadoPor),
        movil: resumenMovil(m.movil),
      })),
      // Las marcas desde el celular que el jefe rechazo ya no estan en el dia: se cuentan aparte.
      rechazadas: await this.rechazadasDelDia(u.empleadoId, fecha),
      cambios: cambios.map((c) => {
        const d = (c.despues ?? {}) as Record<string, unknown>;
        return {
          cuando: c.cuando,
          quien: nombre(c.usuario),
          accion: c.accion === 'marca.crear_manual' ? ('agrego' as const) : ('borro' as const),
          hora: typeof d['hora'] === 'string' ? d['hora'] : String(d['punchLocal'] ?? '').slice(11, 16),
          motivo: typeof d['motivo'] === 'string' ? d['motivo'] : null,
        };
      }),
    };
  }

  async agregarManual(u: UsuarioSesion, input: MarcaManualInput) {
    this.exigirPermiso(u);
    const empleado = await this.empleadoDe(u, input.empleadoId);
    const tz = await this.tzDeSucursal(empleado.sucursalId);
    const punchTimeStr = `${input.fecha} ${input.hora}:00`;

    const yaExiste = await this.prisma.client.marcacion.findFirst({
      where: { empleadoId: input.empleadoId, punchLocal: localNaive(punchTimeStr) },
    });
    if (yaExiste) throw new BadRequestException('Ya existe una marca a esa hora');

    const marca = await this.prisma.client.marcacion.create({
      data: {
        empresaId: u.empresaId,
        empleadoId: input.empleadoId,
        dispositivoId: null,
        pinRaw: empleado.pin,
        punchTime: localAUtc(punchTimeStr, tz),
        punchLocal: localNaive(punchTimeStr),
        origen: 'manual',
        motivo: input.motivo,
        creadoPorId: u.id,
      },
    });
    await this.auditar(u, 'marca.crear_manual', marca.id, {
      empleadoId: input.empleadoId,
      hora: input.hora,
      fecha: input.fecha,
      motivo: input.motivo,
    });
    return marca;
  }

  async borrarManual(u: UsuarioSesion, id: number) {
    this.exigirPermiso(u);
    const marca = await this.prisma.client.marcacion.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!marca) throw new NotFoundException();
    if (marca.origen !== 'manual') {
      throw new BadRequestException('Solo se pueden borrar marcas manuales, no las del biometrico');
    }
    await this.prisma.client.marcacion.delete({ where: { id } });
    await this.auditar(u, 'marca.borrar_manual', id, {
      empleadoId: marca.empleadoId,
      punchLocal: marca.punchLocal,
    });
    return { ok: true };
  }

  /**
   * RR.HH. elige que es una marca (ADR-132): la salida de la feria que quedo como marca
   * extra, o la entrada. Una sola elegida por rol y por dia: la nueva reemplaza a la
   * anterior. Con null vuelve a lo del motor. En cualquier fecha (2026-12-01): asi RR.HH. arregla
   * un dia de antes del 28/11 cuya salida quedo en «otras marcas».
   */
  async elegirRol(u: UsuarioSesion, id: number, rol: RolElegido | null) {
    this.exigirPermiso(u);
    const marca = await this.prisma.client.marcacion.findFirst({
      where: { id, empresaId: u.empresaId },
      select: { id: true, empleadoId: true, punchLocal: true, eleccion: true },
    });
    if (!marca || marca.empleadoId === null) throw new NotFoundException('Marca no encontrada');
    const fecha = marca.punchLocal.toISOString().slice(0, 10);
    if (rol === null) {
      if (marca.eleccion) await this.prisma.client.marcaEleccion.delete({ where: { marcacionId: id } });
    } else {
      // La que ya tenia ese rol ese dia (o la madrugada siguiente) deja de tenerlo.
      const base = new Date(`${fecha}T00:00:00Z`).getTime();
      await this.prisma.client.marcaEleccion.deleteMany({
        where: {
          rol,
          marcacionId: { not: id },
          marcacion: { empleadoId: marca.empleadoId, punchLocal: { gte: new Date(base - 86_400_000), lt: new Date(base + 2 * 86_400_000) } },
        },
      });
      await this.prisma.client.marcaEleccion.upsert({
        where: { marcacionId: id },
        create: { empresaId: u.empresaId, marcacionId: id, rol, porId: u.id },
        update: { rol, porId: u.id, en: new Date() },
      });
    }
    await this.auditar(u, rol ? 'marca.elegir_rol' : 'marca.quitar_rol', id, {
      empleadoId: marca.empleadoId,
      punchLocal: marca.punchLocal,
      rol,
      antes: marca.eleccion?.rol ?? null,
    });
    return { ok: true };
  }

  private async rechazadasDelDia(empleadoId: number, fecha: string) {
    const e = await this.prisma.client.empleado.findUnique({
      where: { id: empleadoId },
      select: { sucursal: { select: { timezone: true, empresa: { select: { timezone: true } } } } },
    });
    const tz = e?.sucursal.timezone ?? e?.sucursal.empresa.timezone ?? TZ_DEFAULT;
    const base = new Date(`${fecha}T00:00:00Z`).getTime();
    const filas = await this.prisma.client.marcaMovil.findMany({
      where: { empleadoId, estado: 'rechazada', hora: { gte: new Date(base - 86_400_000), lt: new Date(base + 2 * 86_400_000) } },
      select: { id: true, hora: true, motivoRechazo: true, revisadoPor: { select: { nombreCompleto: true, email: true } } },
      orderBy: { hora: 'asc' },
    });
    return filas
      .map((m) => ({ id: m.id, local: horaParaErp(m.hora, tz), motivo: m.motivoRechazo, por: m.revisadoPor ? m.revisadoPor.nombreCompleto || m.revisadoPor.email : null }))
      .filter((m) => m.local.startsWith(fecha))
      .map((m) => ({ id: m.id, hora: m.local.slice(11, 16), motivo: m.motivo, por: m.por }));
  }

  /**
   * RR.HH. acomoda las marcas del dia en el horario (ADR-136): a cada una le dice que es
   * (entrada, salida o vuelta del almuerzo, salida, o marca extra). Reemplaza todo lo
   * elegido antes en ese dia; una lista vacia vuelve a lo automatico. Las marcas son las del
   * dia y las de la madrugada siguiente (hasta las 05:00, la salida de una feria).
   */
  async acomodar(u: UsuarioSesion, input: { empleadoId: number; fecha: string; marcas: Array<{ marcacionId: number; rol: RolElegido }> }) {
    this.exigirPermiso(u);
    await this.empleadoDe(u, input.empleadoId);
    const db = this.prisma.client;
    const base = new Date(`${input.fecha}T00:00:00Z`).getTime();
    const delDia = await db.marcacion.findMany({
      where: { empresaId: u.empresaId, empleadoId: input.empleadoId, punchLocal: { gte: new Date(base), lt: new Date(base + 86_400_000 + 5 * 3_600_000) } },
      select: { id: true, punchLocal: true, eleccion: { select: { rol: true } } },
    });
    const ids = new Set(delDia.map((m) => m.id));
    const ajenas = input.marcas.filter((m) => !ids.has(m.marcacionId));
    if (ajenas.length) throw new BadRequestException('Alguna marca no es de esa persona ni de ese día');
    if (new Set(input.marcas.map((m) => m.marcacionId)).size !== input.marcas.length) throw new BadRequestException('Una marca va en un solo lugar');
    // La entrada y la salida de la jornada son una sola cada una.
    for (const rol of ['entrada_jornada', 'salida_jornada'] as const) {
      if (input.marcas.filter((m) => m.rol === rol).length > 1) throw new BadRequestException('La entrada y la salida van una sola vez');
    }
    const antes = delDia.filter((m) => m.eleccion).map((m) => ({ marcacionId: m.id, rol: m.eleccion!.rol }));
    await db.$transaction([
      db.marcaEleccion.deleteMany({ where: { marcacionId: { in: [...ids] } } }),
      ...input.marcas.map((m) => db.marcaEleccion.create({ data: { empresaId: u.empresaId, marcacionId: m.marcacionId, rol: m.rol, porId: u.id } })),
    ]);
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: input.marcas.length ? 'marca.acomodar' : 'marca.acomodo_automatico',
        entidad: 'empleado',
        entidadId: String(input.empleadoId),
        antes: JSON.parse(JSON.stringify({ fecha: input.fecha, marcas: antes })),
        despues: JSON.parse(JSON.stringify({ fecha: input.fecha, marcas: input.marcas })),
      },
    });
    return { ok: true };
  }

  private exigirPermiso(u: UsuarioSesion): void {
    if (tiene(u, 'marcas.editar')) return;
    throw new ForbiddenException('No tienes permiso para editar marcas');
  }

  private async empleadoDe(u: UsuarioSesion, empleadoId: number) {
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    return empleado;
  }

  private async tzDeSucursal(sucursalId: number): Promise<string> {
    const s = await this.prisma.client.sucursal.findUnique({
      where: { id: sucursalId },
      include: { empresa: { select: { timezone: true } } },
    });
    return s?.timezone ?? s?.empresa.timezone ?? TZ_DEFAULT;
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, detalle: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'marcacion',
        entidadId: String(id),
        despues: JSON.parse(JSON.stringify(detalle)),
      },
    });
  }
}

/** Lo que hace falta del respaldo de una marca hecha desde el celular (ADR-066). */
const SELECT_MOVIL = { id: true, estado: true, alertas: true, precisionM: true, fotoBorrada: true } as const;

function resumenMovil(
  m: { id: number; estado: string; alertas: string[]; precisionM: number; fotoBorrada: Date | null } | null,
) {
  if (!m) return null;
  return {
    id: m.id,
    estado: m.estado,
    precisionM: Math.round(m.precisionM),
    alertas: m.alertas.map((a) => ALERTAS_MARCA_MOVIL[a as AlertaMarcaMovil] ?? a),
    foto: m.fotoBorrada ? null : `/marcas-fuera/${m.id}/foto`,
  };
}

function localAUtc(punchTime: string, tz: string): Date {
  const [fecha = '', hora = ''] = punchTime.split(' ');
  const [y = 0, mo = 1, d = 1] = fecha.split('-').map(Number);
  const [h = 0, mi = 0, s = 0] = hora.split(':').map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, s, tz).getTime());
}

function localNaive(punchTime: string): Date {
  return new Date(`${punchTime.replace(' ', 'T')}Z`);
}
