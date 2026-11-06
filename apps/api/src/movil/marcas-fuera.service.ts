import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  ALERTAS_MARCA_MOVIL,
  DIAS_FOTO_MARCA_MOVIL,
  REGLAS_MARCA_MOVIL,
  alertasMarcaMovil,
  enlaceMapa,
  horaParaErp,
  type AlertaMarcaMovil,
} from '@asistencia/domain';
import { tiene, type UsuarioSesion } from '@asistencia/shared';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { AreasService } from '../config/areas.service';
import type { SesionActual } from '../auth/auth.service';
import { CelularesService } from './celulares.service';
import { avisar, puedeRevisar, revisoresDe } from './revisores';

const TZ_DEFAULT = process.env.TZ_DEFAULT ?? 'America/La_Paz';
/** La foto, ya achicada por la app: hasta unos 700 KB. */
const FOTO_MAX_BYTES = 700 * 1024;
/** Cada cuanto se borran las fotos vencidas. */
const LIMPIAR_CADA_MS = 6 * 60 * 60 * 1000;

export interface MarcarFueraInput {
  latitud: number;
  longitud: number;
  precisionM: number;
  ubicacionEn: string;
  simulada?: boolean;
  /** Dónde está o qué está haciendo (ADR-105). */
  comentario?: string;
  foto: { mime: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string };
}

export type EstadoMarcaFuera = 'por_revisar' | 'aceptada' | 'rechazada';

const TEXTO_CELULAR: Record<string, string> = {
  inactivo:
    'Este celular no está habilitado para marcar. Si cambiaste de celular, pide usar este desde la app.',
  pendiente: 'Pediste marcar desde este celular: falta que RR.HH. lo apruebe.',
  rechazado: 'RR.HH. no aprobó este celular para marcar.',
  revocado: 'Este celular ya no está habilitado para marcar.',
};

const alertasConTexto = (codigos: string[]) =>
  codigos.map((c) => ({ codigo: c, texto: ALERTAS_MARCA_MOVIL[c as AlertaMarcaMovil] ?? c }));

/**
 * Marcar fuera de la oficina (ADR-066). La marca cuenta al instante: se crea
 * la `marcacion` (origen movil) que usan el motor, los descuentos y el ERP, y
 * aparte el respaldo con la foto, la ubicacion y las alertas. El jefe la acepta
 * o la rechaza; rechazarla borra la marca (el dia se recalcula y la marca se
 * borra del ERP sola) y deja el respaldo como constancia. La foto se borra a
 * los 90 dias.
 */
@Injectable()
export class MarcasFueraService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('MarcasFuera');
  private temporizador: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
    private readonly areas: AreasService,
    private readonly celulares: CelularesService,
  ) {}

  onModuleInit(): void {
    this.temporizador = setInterval(
      () => void this.borrarFotosVencidas().catch((e) => this.log.warn((e as Error).message)),
      LIMPIAR_CADA_MS,
    );
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async marcar(
    u: UsuarioSesion,
    sesion: SesionActual,
    input: MarcarFueraInput,
    meta: { ip?: string; userAgent?: string },
  ) {
    if (!u.empleadoId) throw new BadRequestException('Tu usuario no tiene ficha de empleado');
    if (sesion.cliente !== 'movil' || !sesion.celularId)
      throw new ForbiddenException('Fuera de la oficina se marca desde la app del celular');
    const celular = await this.prisma.client.celular.findFirst({
      where: { id: sesion.celularId, usuarioId: u.id },
    });
    if (!celular) throw new ForbiddenException('Celular no reconocido');
    if (celular.estado !== 'activo')
      throw new ForbiddenException(TEXTO_CELULAR[celular.estado] ?? 'Este celular no puede marcar');

    const foto = Buffer.from(input.foto.base64, 'base64');
    if (foto.length < 1024) throw new BadRequestException('Falta la foto');
    if (foto.length > FOTO_MAX_BYTES) throw new BadRequestException('La foto es muy grande');
    if (!esImagen(foto)) throw new BadRequestException('La foto no es una imagen');
    const ubicacionEn = new Date(input.ubicacionEn);
    if (Number.isNaN(ubicacionEn.getTime()))
      throw new BadRequestException('Falta la hora de la ubicación');

    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: u.empleadoId, empresaId: u.empresaId },
      select: {
        id: true,
        pin: true,
        nombre: true,
        activo: true,
        sucursal: { select: { timezone: true, empresa: { select: { timezone: true } } } },
      },
    });
    if (!empleado || !empleado.activo)
      throw new BadRequestException('Tu ficha de empleado no está activa');

    const ahora = new Date();
    const anterior = await this.prisma.client.marcaMovil.findFirst({
      where: { empleadoId: empleado.id },
      orderBy: { hora: 'desc' },
      select: { hora: true, latitud: true, longitud: true, precisionM: true },
    });
    if (
      anterior &&
      ahora.getTime() - anterior.hora.getTime() < REGLAS_MARCA_MOVIL.separacionMinSeg * 1000
    ) {
      throw new BadRequestException('Ya marcaste hace un momento');
    }
    // El mismo celular (la misma instalacion) habilitado para otra persona.
    const compartido =
      (await this.prisma.client.celular.count({
        where: { instalacion: celular.instalacion, usuarioId: { not: u.id }, estado: 'activo' },
      })) > 0;
    const alertas = alertasMarcaMovil(
      {
        latitud: input.latitud,
        longitud: input.longitud,
        precisionM: input.precisionM,
        ubicacionEn,
        hora: ahora,
        simulada: input.simulada,
      },
      { anterior, compartido },
    );

    const tz = empleado.sucursal.timezone ?? empleado.sucursal.empresa.timezone ?? TZ_DEFAULT;
    const local = horaParaErp(ahora, tz); // 'YYYY-MM-DD HH:mm:ss' en la zona de su sucursal
    const { marca, movil } = await this.prisma.client.$transaction(async (tx) => {
      const marca = await tx.marcacion.create({
        data: {
          empresaId: u.empresaId,
          empleadoId: empleado.id,
          dispositivoId: null,
          pinRaw: empleado.pin,
          punchTime: ahora,
          punchLocal: new Date(`${local.replace(' ', 'T')}Z`),
          origen: 'movil',
          creadoPorId: u.id,
        },
      });
      const movil = await tx.marcaMovil.create({
        data: {
          empresaId: u.empresaId,
          empleadoId: empleado.id,
          marcacionId: marca.id,
          celularId: celular.id,
          hora: ahora,
          latitud: input.latitud,
          longitud: input.longitud,
          precisionM: input.precisionM,
          ubicacionEn,
          simulada: input.simulada ?? false,
          foto,
          fotoMime: input.foto.mime,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent?.slice(0, 300) ?? null,
          alertas,
          comentario: input.comentario ?? null,
        },
      });
      await tx.celular.update({ where: { id: celular.id }, data: { ultimoUso: ahora } });
      return { marca, movil };
    });

    const fecha = local.slice(0, 10);
    const hora = local.slice(11, 16);
    await this.auditar(u, 'marca_fuera.crear', movil.id, {
      marcacionId: marca.id,
      fecha,
      hora,
      alertas,
      precisionM: input.precisionM,
    });
    if (alertas.length) {
      const revisores = (
        await revisoresDe(this.prisma, this.acceso, this.areas, u.empresaId, empleado.id)
      ).filter((id) => id !== u.id);
      await avisar(this.prisma, u.empresaId, revisores, 'marca_fuera_alerta', {
        marcaId: movil.id,
        de: empleado.nombre,
        fecha,
        hora,
        alertas: alertasConTexto(alertas).map((a) => a.texto),
      });
    }
    const delDia = await this.prisma.client.marcacion.count({
      where: {
        empleadoId: empleado.id,
        punchLocal: {
          gte: new Date(`${fecha}T00:00:00Z`),
          lt: new Date(new Date(`${fecha}T00:00:00Z`).getTime() + 86_400_000),
        },
      },
    });
    return { id: movil.id, fecha, hora, marcasDelDia: delDia, alertas: alertasConTexto(alertas) };
  }

  /** Mis marcas de afuera de un mes, con lo que dijo el jefe. */
  async mias(u: UsuarioSesion, mes: string) {
    if (!u.empleadoId) return [];
    const desde = new Date(`${mes}-01T00:00:00Z`);
    const hasta = new Date(
      Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth() + 1, 1) + 2 * 86_400_000,
    );
    const filas = await this.prisma.client.marcaMovil.findMany({
      where: {
        empleadoId: u.empleadoId,
        hora: { gte: new Date(desde.getTime() - 86_400_000), lt: hasta },
      },
      orderBy: { hora: 'desc' },
      omit: { foto: true },
      include: {
        revisadoPor: { select: { nombreCompleto: true, email: true } },
        empleado: { select: { sucursal: { select: { timezone: true } } } },
      },
    });
    return filas
      .map((m) => this.fila(m, m.empleado.sucursal.timezone))
      .filter((m) => m.fecha.startsWith(mes));
  }

  /** Lo que revisa un jefe (su gente) o RRHH (todos). */
  async paraRevisar(
    u: UsuarioSesion,
    filtro: { estado?: EstadoMarcaFuera | 'todas'; desde?: string; hasta?: string },
  ) {
    const estado = filtro.estado ?? 'por_revisar';
    const DIA = 86_400_000;
    // Las fechas son locales: se trae un dia de mas a cada lado y se filtra por la fecha local.
    const where: Prisma.MarcaMovilWhereInput = {
      empresaId: u.empresaId,
      ...(estado !== 'todas' ? { estado } : {}),
      ...(filtro.desde || filtro.hasta
        ? {
            hora: {
              ...(filtro.desde
                ? { gte: new Date(new Date(`${filtro.desde}T00:00:00Z`).getTime() - DIA) }
                : {}),
              ...(filtro.hasta
                ? { lt: new Date(new Date(`${filtro.hasta}T00:00:00Z`).getTime() + 2 * DIA) }
                : {}),
            },
          }
        : {}),
    };
    const filas = await this.prisma.client.marcaMovil.findMany({
      where,
      orderBy: { hora: 'desc' },
      take: 300,
      omit: { foto: true },
      include: {
        revisadoPor: { select: { nombreCompleto: true, email: true } },
        celular: { select: { nombre: true } },
        empleado: {
          select: {
            id: true,
            nombre: true,
            foto: { select: { actualizado: true } },
            ficha: { select: { cargo: true } },
            area: { select: { nombre: true } },
            sucursal: { select: { timezone: true, nombre: true } },
          },
        },
      },
    });
    // Solo lo de la gente que revisa: RRHH todo; el jefe, su cadena.
    const visibles: typeof filas = [];
    const cache = new Map<number, boolean>();
    for (const f of filas) {
      if (!cache.has(f.empleadoId))
        cache.set(f.empleadoId, await puedeRevisar(this.areas, u, f.empleadoId));
      if (cache.get(f.empleadoId) && f.empleadoId !== u.empleadoId) visibles.push(f);
    }
    return visibles
      .map((m) => ({
        ...this.fila(m, m.empleado.sucursal.timezone),
        empleado: {
          id: m.empleado.id,
          nombre: m.empleado.nombre,
          cargo: m.empleado.ficha?.cargo ?? null,
          area: m.empleado.area?.nombre ?? null,
          sucursal: m.empleado.sucursal.nombre,
          fotoPerfil: m.empleado.foto
            ? `/empleados/${m.empleado.id}/foto?v=${m.empleado.foto.actualizado.getTime()}`
            : null,
        },
        celular: m.celular?.nombre ?? null,
      }))
      .filter(
        (m) =>
          (!filtro.desde || m.fecha >= filtro.desde) && (!filtro.hasta || m.fecha <= filtro.hasta),
      );
  }

  /**
   * Una marca de afuera, para la ventana de la web (la foto, el mapa y la
   * revision): la ve la persona y quien la revisa. `puedeRevisar` dice si
   * mostrar Aceptar y Rechazar.
   */
  async detalle(u: UsuarioSesion, id: number) {
    const m = await this.prisma.client.marcaMovil.findFirst({
      where: { id, empresaId: u.empresaId },
      omit: { foto: true },
      include: {
        revisadoPor: { select: { nombreCompleto: true, email: true } },
        celular: { select: { nombre: true } },
        empleado: {
          select: {
            id: true,
            nombre: true,
            foto: { select: { actualizado: true } },
            ficha: { select: { cargo: true } },
            area: { select: { nombre: true } },
            sucursal: { select: { timezone: true, nombre: true } },
          },
        },
      },
    });
    if (!m) throw new NotFoundException('Marca no encontrada');
    const propia = m.empleadoId === u.empleadoId;
    const revisa = !propia && (await puedeRevisar(this.areas, u, m.empleadoId));
    if (!propia && !revisa) throw new NotFoundException('Marca no encontrada');
    return {
      ...this.fila(m, m.empleado.sucursal.timezone),
      empleado: {
        id: m.empleado.id,
        nombre: m.empleado.nombre,
        cargo: m.empleado.ficha?.cargo ?? null,
        area: m.empleado.area?.nombre ?? null,
        sucursal: m.empleado.sucursal.nombre,
        fotoPerfil: m.empleado.foto
          ? `/empleados/${m.empleado.id}/foto?v=${m.empleado.foto.actualizado.getTime()}`
          : null,
      },
      celular: m.celular?.nombre ?? null,
      simulada: m.simulada,
      puedeRevisar: revisa && m.estado !== 'rechazada',
    };
  }

  /**
   * Lo del celular de una persona, para su ficha en la web: las marcas de hoy
   * (de cualquier origen, las del celular con su foto y su mapa), las del
   * celular del periodo, si puede marcar afuera y sus celulares. Lo ven la
   * persona y quien la revisa (su cadena de mando y RRHH); el resto, 404.
   */
  async dePersona(u: UsuarioSesion, empleadoId: number, rango: { desde?: string; hasta?: string }) {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: {
        id: true,
        nombre: true,
        sucursal: { select: { timezone: true, empresa: { select: { timezone: true } } } },
        usuario: {
          select: { id: true, empresaId: true, rol: true, canEditMarks: true, activo: true },
        },
      },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const propia = u.empleadoId === empleadoId;
    const revisa = !propia && (await puedeRevisar(this.areas, u, empleadoId));
    if (!propia && !revisa) throw new NotFoundException('No revisas las marcas de esta persona');

    const tz = e.sucursal.timezone ?? e.sucursal.empresa.timezone ?? TZ_DEFAULT;
    const hoy = horaParaErp(new Date(), tz).slice(0, 10);
    const desde = rango.desde ?? `${hoy.slice(0, 7)}-01`;
    const hasta = rango.hasta ?? hoy;
    const DIA = 86_400_000;
    const inicio = new Date(`${desde < hoy ? desde : hoy}T00:00:00Z`);
    const fin = new Date(`${hasta > hoy ? hasta : hoy}T00:00:00Z`);
    const [moviles, deHoy] = await Promise.all([
      this.prisma.client.marcaMovil.findMany({
        where: {
          empleadoId,
          hora: { gte: new Date(inicio.getTime() - DIA), lt: new Date(fin.getTime() + 2 * DIA) },
        },
        orderBy: { hora: 'desc' },
        omit: { foto: true },
        include: {
          revisadoPor: { select: { nombreCompleto: true, email: true } },
          celular: { select: { nombre: true } },
        },
      }),
      this.prisma.client.marcacion.findMany({
        where: {
          empresaId: u.empresaId,
          empleadoId,
          punchLocal: {
            gte: new Date(`${hoy}T00:00:00Z`),
            lt: new Date(new Date(`${hoy}T00:00:00Z`).getTime() + DIA),
          },
        },
        select: {
          id: true,
          punchLocal: true,
          origen: true,
          motivo: true,
          dispositivo: { select: { alias: true, sucursal: { select: { nombre: true } } } },
        },
        orderBy: { punchLocal: 'asc' },
      }),
    ]);
    const filas = moviles.map((m) => ({
      ...this.fila(m, tz),
      celular: m.celular?.nombre ?? null,
      marcacionId: m.marcacionId,
    }));
    const porMarcacion = new Map(filas.filter((f) => f.marcacionId).map((f) => [f.marcacionId, f]));
    const hoyMarcas = [
      ...deHoy.map((x) => ({
        hora: x.punchLocal.toISOString().slice(11, 16),
        origen: x.origen,
        lugar: x.dispositivo
          ? [x.dispositivo.sucursal.nombre, x.dispositivo.alias].filter(Boolean).join(' · ')
          : null,
        motivo: x.motivo,
        movil: x.origen === 'movil' ? (porMarcacion.get(x.id) ?? null) : null,
      })),
      // Las del celular que ya se rechazaron no cuentan, pero se ven
      ...filas
        .filter((f) => f.fecha === hoy && f.estado === 'rechazada')
        .map((f) => ({
          hora: f.hora,
          origen: 'movil' as const,
          lugar: null,
          motivo: null,
          movil: f,
        })),
    ].sort((a, b) => a.hora.localeCompare(b.hora));

    const usuario = e.usuario?.activo ? e.usuario : null;
    const habilitado = usuario
      ? (await this.acceso.efectivos(usuario)).includes('marcas.fuera')
      : false;
    const rrhh = tiene(u, 'marcas.fuera.revisar') && !propia;
    return {
      empleado: { id: e.id, nombre: e.nombre },
      hoy,
      desde,
      hasta,
      propia,
      puedeRevisar: revisa,
      /** RRHH: dar o quitar el permiso y aprobar los celulares. */
      gestiona: rrhh,
      tieneUsuario: !!usuario,
      habilitado,
      celulares: usuario ? await this.celulares.deUsuario(usuario.id) : [],
      hoyMarcas: hoyMarcas.map((x) => ({
        ...x,
        movil: x.movil
          ? { ...x.movil, puedeRevisar: revisa && x.movil.estado !== 'rechazada' }
          : null,
      })),
      marcas: filas
        .filter((f) => f.fecha >= desde && f.fecha <= hasta)
        .map((f) => ({ ...f, puedeRevisar: revisa && f.estado !== 'rechazada' })),
    };
  }

  /** Cuantas tiene por revisar (para la campana y el menu). */
  async cuantasPorRevisar(u: UsuarioSesion): Promise<number> {
    return (await this.paraRevisar(u, { estado: 'por_revisar' })).length;
  }

  /** La foto: la persona, y quien la revisa. Se borra a los 90 dias. */
  async foto(u: UsuarioSesion, id: number) {
    const m = await this.prisma.client.marcaMovil.findFirst({
      where: { id, empresaId: u.empresaId },
      select: { empleadoId: true, foto: true, fotoMime: true, fotoBorrada: true },
    });
    if (!m) throw new NotFoundException('Marca no encontrada');
    if (m.empleadoId !== u.empleadoId && !(await puedeRevisar(this.areas, u, m.empleadoId)))
      throw new NotFoundException('Marca no encontrada');
    if (!m.foto)
      throw new NotFoundException(
        m.fotoBorrada ? `La foto se borró a los ${DIAS_FOTO_MARCA_MOVIL} días` : 'Sin foto',
      );
    return { mime: m.fotoMime ?? 'image/jpeg', datos: m.foto };
  }

  async aceptar(u: UsuarioSesion, id: number) {
    const m = await this.paraResolver(u, id);
    const act = await this.prisma.client.marcaMovil.update({
      where: { id: m.id },
      data: {
        estado: 'aceptada',
        revisadoPorId: u.id,
        revisadoEn: new Date(),
        motivoRechazo: null,
      },
    });
    await this.auditar(u, 'marca_fuera.aceptar', m.id, { empleadoId: m.empleadoId });
    return { id: act.id, estado: act.estado };
  }

  /** Rechazarla borra la marca: ese dia se recalcula sin ella y sale del ERP. */
  async rechazar(u: UsuarioSesion, id: number, motivo: string) {
    const m = await this.paraResolver(u, id);
    const tz = (
      await this.prisma.client.empleado.findUnique({
        where: { id: m.empleadoId },
        select: { sucursal: { select: { timezone: true } } },
      })
    )?.sucursal.timezone;
    await this.prisma.client.$transaction(async (tx) => {
      await tx.marcaMovil.update({
        where: { id: m.id },
        data: {
          estado: 'rechazada',
          revisadoPorId: u.id,
          revisadoEn: new Date(),
          motivoRechazo: motivo,
          marcacionId: null,
        },
      });
      if (m.marcacionId)
        await tx.marcacion.deleteMany({ where: { id: m.marcacionId, origen: 'movil' } });
    });
    const local = horaParaErp(m.hora, tz ?? TZ_DEFAULT);
    await this.auditar(u, 'marca_fuera.rechazar', m.id, {
      empleadoId: m.empleadoId,
      marcacionId: m.marcacionId,
      fecha: local.slice(0, 10),
      hora: local.slice(11, 16),
      motivo,
    });
    const usuario = await this.prisma.client.usuario.findFirst({
      where: { empleadoId: m.empleadoId, activo: true },
      select: { id: true },
    });
    if (usuario) {
      await avisar(this.prisma, u.empresaId, [usuario.id], 'marca_fuera_rechazada', {
        marcaId: m.id,
        fecha: local.slice(0, 10),
        hora: local.slice(11, 16),
        motivo,
        por: u.nombreCompleto || u.email,
      });
    }
    return { id: m.id, estado: 'rechazada' as const };
  }

  /** Borra las fotos de mas de 90 dias de las marcas ya revisadas. */
  async borrarFotosVencidas(): Promise<number> {
    const limite = new Date(Date.now() - DIAS_FOTO_MARCA_MOVIL * 86_400_000);
    const r = await this.prisma.client.marcaMovil.updateMany({
      where: { hora: { lt: limite }, foto: { not: null }, estado: { not: 'por_revisar' } },
      data: { foto: null, fotoBorrada: new Date() },
    });
    if (r.count) this.log.log(`Fotos de marcas de afuera borradas: ${r.count}`);
    return r.count;
  }

  private async paraResolver(u: UsuarioSesion, id: number) {
    const m = await this.prisma.client.marcaMovil.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!m) throw new NotFoundException('Marca no encontrada');
    if (m.empleadoId === u.empleadoId)
      throw new ForbiddenException('Tus marcas las revisa tu jefe');
    if (!(await puedeRevisar(this.areas, u, m.empleadoId)))
      throw new ForbiddenException('No revisas las marcas de esta persona');
    if (m.estado === 'rechazada') throw new BadRequestException('Ya fue rechazada');
    return m;
  }

  private fila(
    m: {
      id: number;
      hora: Date;
      latitud: number;
      longitud: number;
      precisionM: number;
      simulada: boolean;
      alertas: string[];
      comentario: string | null;
      estado: EstadoMarcaFuera;
      fotoBorrada: Date | null;
      revisadoEn: Date | null;
      motivoRechazo: string | null;
      revisadoPor: { nombreCompleto: string | null; email: string } | null;
    },
    tz: string | null,
  ) {
    const local = horaParaErp(m.hora, tz ?? TZ_DEFAULT);
    return {
      id: m.id,
      fecha: local.slice(0, 10),
      hora: local.slice(11, 16),
      latitud: m.latitud,
      longitud: m.longitud,
      precisionM: Math.round(m.precisionM),
      mapa: enlaceMapa(m),
      alertas: alertasConTexto(m.alertas),
      comentario: m.comentario,
      estado: m.estado,
      foto: m.fotoBorrada ? null : `/marcas-fuera/${m.id}/foto`,
      fotoBorrada: !!m.fotoBorrada,
      revisadoPor: m.revisadoPor ? m.revisadoPor.nombreCompleto || m.revisadoPor.email : null,
      revisadoEn: m.revisadoEn?.toISOString() ?? null,
      motivoRechazo: m.motivoRechazo,
    };
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, detalle: Record<string, unknown>) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'marca_movil',
        entidadId: String(id),
        despues: JSON.parse(JSON.stringify(detalle)),
      },
    });
  }
}

/** JPEG, PNG o WEBP por sus primeros bytes. */
function esImagen(b: Buffer): boolean {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return true;
  return (
    b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}
