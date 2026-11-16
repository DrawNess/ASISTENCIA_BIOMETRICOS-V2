import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  permisosEfectivos,
  tiene,
  type EstadoCelular,
  type UsuarioSesion,
} from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { ErpAccesosService } from '../integraciones/erp-accesos.service';
import type { SesionActual } from '../auth/auth.service';
import { avisar, conPermisoRevisar } from './revisores';

/** Lo que la app le dice a la persona segun el estado de su celular. */
const TEXTO_ESTADO: Record<EstadoCelular, string> = {
  activo: 'Desde este celular puedes marcar fuera de la oficina.',
  inactivo: 'Marcas desde otro celular. Si cambiaste de celular, pide usar este.',
  pendiente: 'Pediste marcar desde este celular: falta que RR.HH. lo apruebe.',
  rechazado: 'RR.HH. no aprobó este celular para marcar.',
  revocado: 'Este celular ya no está habilitado para marcar.',
};

/** Una persona que marca desde el celular, para la pestaña Celulares de RRHH. */
export interface PersonaCelularDto {
  usuarioId: number;
  empleadoId: number;
  nombre: string;
  cargo: string | null;
  fotoUrl: string | null;
  area: string | null;
  sucursal: string;
  habilitado: boolean;
  propio: boolean;
  celulares: CelularDto[];
  ultimaMarca: string | null;
}

/** Los pedidos primero, despues el que marca, y lo dado de baja al final. */
const ORDEN: Record<EstadoCelular, number> = {
  pendiente: 0,
  activo: 1,
  inactivo: 2,
  rechazado: 3,
  revocado: 4,
};

export interface CelularDto {
  id: number;
  estado: EstadoCelular;
  nombre: string | null;
  plataforma: string | null;
  versionApp: string | null;
  motivo: string | null;
  creado: string;
  ultimoUso: string | null;
  resueltoPor: string | null;
  resueltoEn: string | null;
}

/**
 * Los celulares desde los que se marca fuera de la oficina (ADR-066). Cada
 * persona tiene uno activo. El primero queda activo solo; para cambiarlo la
 * persona lo pide desde el celular nuevo (con un motivo) y RRHH lo aprueba: el
 * anterior queda dado de baja.
 */
@Injectable()
export class CelularesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
    private readonly accesosErp: ErpAccesosService,
  ) {}

  /** El celular de esta sesion de la app y si puede marcar desde ahi. */
  async mio(u: UsuarioSesion, sesion: SesionActual) {
    const c = sesion.celularId
      ? await this.prisma.client.celular.findFirst({
          where: { id: sesion.celularId, usuarioId: u.id },
        })
      : null;
    const activo = await this.prisma.client.celular.findFirst({
      where: { usuarioId: u.id, estado: 'activo' },
      select: { nombre: true, ultimoUso: true },
    });
    const marcaFuera = tiene(u, 'marcas.fuera');
    return {
      celular: c ? this.dto(c, null) : null,
      puedeMarcar: !!c && c.estado === 'activo' && marcaFuera && !!u.empleadoId,
      marcaFuera,
      mensaje: !marcaFuera
        ? 'No tienes habilitado marcar fuera de la oficina.'
        : !c
          ? 'Entra desde la app del celular para marcar.'
          : TEXTO_ESTADO[c.estado],
      /** El que esta activo, si es otro (para decirle desde cual marca). */
      otroActivo:
        c?.estado !== 'activo' && activo
          ? { nombre: activo.nombre, ultimoUso: activo.ultimoUso?.toISOString() ?? null }
          : null,
    };
  }

  /** Pedir marcar desde el celular de esta sesion. */
  async pedirCambio(u: UsuarioSesion, sesion: SesionActual, motivo: string) {
    if (!sesion.celularId) throw new BadRequestException('Se pide desde la app del celular');
    const c = await this.prisma.client.celular.findFirst({
      where: { id: sesion.celularId, usuarioId: u.id },
    });
    if (!c) throw new NotFoundException('Celular no encontrado');
    if (c.estado === 'activo')
      throw new BadRequestException('Este celular ya está habilitado para marcar');
    if (c.estado === 'pendiente')
      throw new BadRequestException('Ya lo pediste: falta que RR.HH. lo apruebe');
    const act = await this.prisma.client.celular.update({
      where: { id: c.id },
      data: { estado: 'pendiente', motivo, resueltoPorId: null, resueltoEn: null },
    });
    await this.auditar(u, 'celular.pedir', c.id, { motivo, nombre: c.nombre });
    await avisar(
      this.prisma,
      u.empresaId,
      await conPermisoRevisar(this.prisma, this.acceso, u.empresaId),
      'celular_pedido',
      {
        celularId: c.id,
        de: u.nombreCompleto || u.email,
        nombre: c.nombre,
        motivo,
      },
    );
    return this.dto(act, null);
  }

  /** RRHH: los celulares de todos, los pedidos primero. */
  async listar(u: UsuarioSesion, estado?: EstadoCelular) {
    this.exigirRevisar(u);
    const filas = await this.prisma.client.celular.findMany({
      where: { empresaId: u.empresaId, ...(estado ? { estado } : {}) },
      include: {
        usuario: {
          select: {
            id: true,
            nombreCompleto: true,
            email: true,
            empleado: { select: { id: true, nombre: true } },
          },
        },
        resueltoPor: { select: { nombreCompleto: true, email: true } },
      },
      orderBy: [{ creado: 'desc' }],
      take: 500,
    });
    return filas
      .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado])
      .map((c) => ({
        ...this.dto(c, c.resueltoPor),
        usuario: {
          id: c.usuario.id,
          nombre: c.usuario.empleado?.nombre ?? c.usuario.nombreCompleto ?? c.usuario.email,
          empleadoId: c.usuario.empleado?.id ?? null,
        },
      }));
  }

  /**
   * RRHH: quién marca desde el celular, persona por persona. Va quien tiene el
   * permiso "Marcar fuera de la oficina" o algún celular registrado; los que
   * piden un cambio, primero. `otros` es el resto de la gente con usuario,
   * para habilitar a alguien nuevo.
   */
  async personas(u: UsuarioSesion) {
    this.exigirRevisar(u);
    const [usuarios, celulares, ajustes, ultimas] = await Promise.all([
      this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId, activo: true, empleado: { activo: true } },
        select: {
          id: true,
          rol: true,
          canEditMarks: true,
          empleado: {
            select: {
              id: true,
              nombre: true,
              ficha: { select: { cargo: true, fotoUrl: true } },
              area: { select: { nombre: true } },
              sucursal: { select: { nombre: true } },
            },
          },
        },
      }),
      this.prisma.client.celular.findMany({
        where: { empresaId: u.empresaId },
        include: { resueltoPor: { select: { nombreCompleto: true, email: true } } },
        orderBy: { creado: 'desc' },
      }),
      this.acceso.ajustes(u.empresaId),
      this.prisma.client.marcaMovil.groupBy({
        by: ['empleadoId'],
        where: { empresaId: u.empresaId },
        _max: { hora: true },
      }),
    ]);
    const ultima = new Map(ultimas.map((x) => [x.empleadoId, x._max.hora]));
    const personas: PersonaCelularDto[] = [];
    const otros: Array<{ empleadoId: number; nombre: string; cargo: string | null; fotoUrl: string | null }> = [];
    for (const x of usuarios) {
      const e = x.empleado;
      if (!e) continue;
      const habilitado = permisosEfectivos(x, ajustes).includes('marcas.fuera');
      const suyos = celulares
        .filter((c) => c.usuarioId === x.id)
        .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado]);
      if (!habilitado && !suyos.length) {
        otros.push({ empleadoId: e.id, nombre: e.nombre, cargo: e.ficha?.cargo ?? null, fotoUrl: e.ficha?.fotoUrl ?? null });
        continue;
      }
      personas.push({
        usuarioId: x.id,
        empleadoId: e.id,
        nombre: e.nombre,
        cargo: e.ficha?.cargo ?? null,
        fotoUrl: e.ficha?.fotoUrl ?? null,
        area: e.area?.nombre ?? null,
        sucursal: e.sucursal.nombre,
        habilitado,
        propio: x.id === u.id,
        celulares: suyos.map((c) => this.dto(c, c.resueltoPor)),
        ultimaMarca: ultima.get(e.id)?.toISOString() ?? null,
      });
    }
    const pide = (p: PersonaCelularDto) =>
      p.celulares.some((c) => c.estado === 'pendiente') ? 0 : p.habilitado ? 1 : 2;
    personas.sort((a, b) => pide(a) - pide(b) || a.nombre.localeCompare(b.nombre));
    otros.sort((a, b) => a.nombre.localeCompare(b.nombre));
    return { personas, otros };
  }

  /**
   * RRHH le da o le quita a una persona el permiso "Marcar fuera de la
   * oficina" (ADR-066). Es el mismo permiso de Configuración → Permisos.
   */
  async habilitar(u: UsuarioSesion, empleadoId: number, habilitado: boolean) {
    this.exigirRevisar(u);
    const x = await this.prisma.client.usuario.findFirst({
      where: { empresaId: u.empresaId, empleadoId, activo: true },
      select: { id: true, empresaId: true, rol: true, canEditMarks: true },
    });
    if (!x)
      throw new BadRequestException(
        'No tiene usuario para entrar a la app: créalo en Configuración → Usuarios',
      );
    if (x.id === u.id)
      throw new ForbiddenException('Tu permiso para marcar afuera lo cambia otra persona');
    // Si los permisos los define el ERP, se guarda alla y queda igual en los dos lados (ADR-119).
    await this.accesosErp.fijarFuera(u, x, habilitado);
    const queda = (await this.acceso.efectivos(x)).includes('marcas.fuera');
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: queda ? 'marca_fuera.habilitar' : 'marca_fuera.quitar',
        entidad: 'empleado',
        entidadId: String(empleadoId),
        despues: { usuarioId: x.id, habilitado: queda },
      },
    });
    return { habilitado: queda };
  }

  /** Los celulares de una persona, los pedidos primero (para su ficha). */
  async deUsuario(usuarioId: number): Promise<CelularDto[]> {
    const filas = await this.prisma.client.celular.findMany({
      where: { usuarioId },
      include: { resueltoPor: { select: { nombreCompleto: true, email: true } } },
      orderBy: { creado: 'desc' },
    });
    return filas
      .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado])
      .map((c) => this.dto(c, c.resueltoPor));
  }

  /** Cuántos cambios de celular esperan a RRHH (para el menú y el inicio). */
  async pedidos(u: UsuarioSesion): Promise<number> {
    if (!tiene(u, 'marcas.fuera.revisar')) return 0;
    return this.prisma.client.celular.count({
      where: { empresaId: u.empresaId, estado: 'pendiente' },
    });
  }

  /** RRHH aprueba: este queda activo y el que estaba activo, dado de baja. */
  async aprobar(u: UsuarioSesion, id: number) {
    this.exigirRevisar(u);
    const c = await this.prisma.client.celular.findFirst({ where: { id, empresaId: u.empresaId } });
    if (!c) throw new NotFoundException('Celular no encontrado');
    if (c.estado === 'activo') throw new BadRequestException('Ya está activo');
    const ahora = new Date();
    const [, act] = await this.prisma.client.$transaction([
      this.prisma.client.celular.updateMany({
        where: { usuarioId: c.usuarioId, estado: 'activo' },
        data: { estado: 'revocado', resueltoPorId: u.id, resueltoEn: ahora },
      }),
      this.prisma.client.celular.update({
        where: { id: c.id },
        data: { estado: 'activo', resueltoPorId: u.id, resueltoEn: ahora },
      }),
    ]);
    await this.auditar(u, 'celular.aprobar', c.id, { usuarioId: c.usuarioId, nombre: c.nombre });
    await avisar(this.prisma, u.empresaId, [c.usuarioId], 'celular_resuelto', {
      celularId: c.id,
      estado: 'activo',
      nombre: c.nombre,
    });
    return this.dto(act, { nombreCompleto: u.nombreCompleto, email: u.email });
  }

  /** RRHH rechaza un pedido, o da de baja el celular activo. */
  async rechazar(u: UsuarioSesion, id: number, motivo: string | null) {
    this.exigirRevisar(u);
    const c = await this.prisma.client.celular.findFirst({ where: { id, empresaId: u.empresaId } });
    if (!c) throw new NotFoundException('Celular no encontrado');
    if (c.estado === 'rechazado' || c.estado === 'revocado')
      throw new BadRequestException('Ya no está habilitado');
    const estado: EstadoCelular = c.estado === 'activo' ? 'revocado' : 'rechazado';
    const act = await this.prisma.client.celular.update({
      where: { id: c.id },
      data: { estado, resueltoPorId: u.id, resueltoEn: new Date(), ...(motivo ? { motivo } : {}) },
    });
    await this.auditar(
      u,
      estado === 'revocado' ? 'celular.dar_de_baja' : 'celular.rechazar',
      c.id,
      { usuarioId: c.usuarioId, nombre: c.nombre, motivo },
    );
    await avisar(this.prisma, u.empresaId, [c.usuarioId], 'celular_resuelto', {
      celularId: c.id,
      estado,
      nombre: c.nombre,
      motivo,
    });
    return this.dto(act, { nombreCompleto: u.nombreCompleto, email: u.email });
  }

  private exigirRevisar(u: UsuarioSesion): void {
    if (!tiene(u, 'marcas.fuera.revisar'))
      throw new ForbiddenException('Los celulares los aprueba RR.HH.');
  }

  private dto(
    c: {
      id: number;
      estado: EstadoCelular;
      nombre: string | null;
      plataforma: string | null;
      versionApp: string | null;
      motivo: string | null;
      creado: Date;
      ultimoUso: Date | null;
      resueltoEn: Date | null;
    },
    resueltoPor: { nombreCompleto: string | null; email: string } | null,
  ): CelularDto {
    return {
      id: c.id,
      estado: c.estado,
      nombre: c.nombre,
      plataforma: c.plataforma,
      versionApp: c.versionApp,
      motivo: c.motivo,
      creado: c.creado.toISOString(),
      ultimoUso: c.ultimoUso?.toISOString() ?? null,
      resueltoPor: resueltoPor ? resueltoPor.nombreCompleto || resueltoPor.email : null,
      resueltoEn: c.resueltoEn?.toISOString() ?? null,
    };
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, detalle: Record<string, unknown>) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'celular',
        entidadId: String(id),
        despues: JSON.parse(JSON.stringify(detalle)),
      },
    });
  }

  /** Guarda el token de Firebase del celular de esta sesion (ADR-077). Desde la web no hay celular. */
  async registrarPush(s: SesionActual, token: string) {
    if (!s.celularId) throw new BadRequestException('El push es solo para la app del celular');
    await this.prisma.client.celular.update({ where: { id: s.celularId }, data: { pushToken: token, pushActualizado: new Date() } });
    return { ok: true };
  }

  async quitarPush(s: SesionActual) {
    if (s.celularId) {
      await this.prisma.client.celular.update({ where: { id: s.celularId }, data: { pushToken: null, pushActualizado: new Date() } });
    }
    return { ok: true };
  }
}
