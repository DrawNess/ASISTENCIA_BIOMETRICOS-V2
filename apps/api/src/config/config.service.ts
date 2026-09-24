import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from './areas.service';

export interface FeriadoInput {
  fecha: string;
  nombre: string;
  recargo?: number;
}

export interface ToleranciaInput {
  ambito: 'empresa' | 'sucursal' | 'empleado';
  sucursalId?: number | null;
  empleadoId?: number | null;
  vigenteDesde?: string | null;
  vigenteHasta?: string | null;
  entradaMin: number;
  almuerzoMin: number;
  ventanaEntradaMin: number;
  ventanaAlmuerzoMin: number;
  ventanaSalidaMin: number;
}

function fecha(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

@Injectable()
export class ConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
  ) {}

  // ---------- Feriados ----------

  feriados(empresaId: number) {
    return this.prisma.client.feriado.findMany({
      where: { empresaId },
      orderBy: { fecha: 'asc' },
    });
  }

  async crearFeriado(u: UsuarioSesion, input: FeriadoInput) {
    try {
      const feriado = await this.prisma.client.feriado.create({
        data: {
          empresaId: u.empresaId,
          fecha: fecha(input.fecha),
          nombre: input.nombre,
          recargo: input.recargo ?? 2.0,
        },
      });
      await this.auditar(u, 'feriado.crear', 'feriado', feriado.id, null, feriado);
      return feriado;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new BadRequestException('Ya existe un feriado en esa fecha');
      }
      throw e;
    }
  }

  async editarFeriado(u: UsuarioSesion, id: number, input: Partial<FeriadoInput>) {
    const previo = await this.prisma.client.feriado.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const feriado = await this.prisma.client.feriado.update({
      where: { id },
      data: {
        nombre: input.nombre,
        recargo: input.recargo,
        ...(input.fecha ? { fecha: fecha(input.fecha) } : {}),
      },
    });
    await this.auditar(u, 'feriado.editar', 'feriado', id, previo, feriado);
    return feriado;
  }

  async borrarFeriado(u: UsuarioSesion, id: number) {
    const previo = await this.prisma.client.feriado.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    await this.prisma.client.feriado.delete({ where: { id } });
    await this.auditar(u, 'feriado.borrar', 'feriado', id, previo, null);
    return { ok: true };
  }

  // ---------- Tolerancias ----------

  tolerancias(empresaId: number) {
    return this.prisma.client.reglaTolerancia.findMany({
      where: { empresaId },
      include: {
        sucursal: { select: { codigo: true, nombre: true } },
        empleado: { select: { nombre: true, pin: true } },
      },
      orderBy: { id: 'asc' },
    });
  }

  async crearTolerancia(u: UsuarioSesion, input: ToleranciaInput) {
    this.validarAmbito(input);
    const regla = await this.prisma.client.reglaTolerancia.create({
      data: this.datosTolerancia(u.empresaId, input),
    });
    await this.auditar(u, 'tolerancia.crear', 'regla_tolerancia', regla.id, null, regla);
    return regla;
  }

  async editarTolerancia(u: UsuarioSesion, id: number, input: ToleranciaInput) {
    this.validarAmbito(input);
    const previo = await this.prisma.client.reglaTolerancia.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const regla = await this.prisma.client.reglaTolerancia.update({
      where: { id },
      data: this.datosTolerancia(u.empresaId, input),
    });
    await this.auditar(u, 'tolerancia.editar', 'regla_tolerancia', id, previo, regla);
    return regla;
  }

  async borrarTolerancia(u: UsuarioSesion, id: number) {
    const previo = await this.prisma.client.reglaTolerancia.findFirst({
      where: { id, empresaId: u.empresaId, ambito: { not: 'empresa' } },
    });
    if (!previo) {
      throw new BadRequestException('No se puede borrar la tolerancia base de la empresa');
    }
    await this.prisma.client.reglaTolerancia.delete({ where: { id } });
    await this.auditar(u, 'tolerancia.borrar', 'regla_tolerancia', id, previo, null);
    return { ok: true };
  }

  // ---------- Jefes de area (destraba el flujo de permisos) ----------

  private areasConJefesBase(empresaId: number) {
    return this.prisma.client.area.findMany({
      where: { empresaId },
      include: {
        jefes: {
          include: {
            usuario: { select: { id: true, nombreCompleto: true, email: true, rol: true } },
          },
        },
        _count: { select: { empleados: true } },
      },
      orderBy: { nombre: 'asc' },
    });
  }

  /**
   * Organigrama del flujo de permisos: por donde pasa la solicitud de cada
   * area. Un area sin jefe no bloquea a nadie — su etapa 1 no existe y el
   * permiso va directo a RRHH (ADR-010) — pero se marca `directoARrhh` para
   * que el hueco se vea en el mapa.
   */
  async flujoPermisos(empresaId: number) {
    const db = this.prisma.client;
    const [
      areas,
      efectivos,
      rrhh,
      sinArea,
      empresa,
      jefesArea,
      personas,
      catalogo,
      superiores,
      jefesDirectos,
      supervisores,
      sinUsuarioConGente,
      aprobadores,
    ] = await Promise.all([
      db.area.findMany({
        where: { empresaId },
        include: {
          jefes: {
            include: {
              usuario: {
                select: { id: true, nombreCompleto: true, email: true, rol: true, empleadoId: true },
              },
            },
          },
          _count: { select: { empleados: { where: { activo: true } } } },
        },
        orderBy: { nombre: 'asc' },
      }),
      this.areas.efectivosPorArea(empresaId),
      db.usuario.findMany({
        where: { empresaId, activo: true, rol: { in: ['rrhh', 'admin'] } },
        select: { id: true, nombreCompleto: true, email: true, rol: true, empleadoId: true },
        orderBy: { id: 'asc' },
      }),
      db.empleado.count({ where: { empresaId, activo: true, areaId: null } }),
      db.empresa.findUnique({ where: { id: empresaId }, select: { nombre: true } }),
      // Todos con rol "jefe de area": se cruzan con quienes de verdad tienen gente a cargo.
      db.usuario.findMany({
        where: { empresaId, activo: true, rol: 'jefe_area' },
        select: { id: true, nombreCompleto: true, email: true },
        orderBy: { nombreCompleto: 'asc' },
      }),
      // Para dibujar el organigrama como el oficial: cada area con sus cargos y quien los ocupa.
      db.empleado.findMany({
        where: { empresaId, activo: true },
        select: {
          id: true,
          nombre: true,
          pin: true,
          areaId: true,
          ficha: { select: { cargo: true } },
          usuario: { select: { id: true } },
        },
        orderBy: { nombre: 'asc' },
      }),
      // El catalogo agrupado por area: dibuja tambien los cargos vacantes y marca la jefatura.
      this.areas.cargos(empresaId),
      // A quien reporta cada area: el jefe del area de arriba.
      this.areas.superioresPorArea(empresaId),
      // A quien reporta cada persona (cadena de cargos, jefe del area, area de arriba).
      this.areas.superioresInmediatos(empresaId),
      this.areas.supervisores(empresaId),
      this.areas.jefesDirectosSinUsuario(empresaId),
      this.areas.aprobadoresPorEmpleado(empresaId),
    ]);
    // Cargo de cada usuario-jefe, si esta vinculado a un empleado con ficha.
    const cargoDeUsuario = new Map<number, string | null>();
    for (const e of personas) {
      if (e.usuario) cargoDeUsuario.set(e.usuario.id, e.ficha?.cargo?.trim() || null);
    }
    const areaDeEmpleado = new Map(personas.map((e) => [e.id, e.areaId]));
    const nombreDeArea = new Map(areas.map((a) => [a.id, a.nombre]));
    const clave = (s: string) => s.trim().toLowerCase();
    // A que area pertenece cada cargo segun el catalogo (para avisar "cargo de otra area").
    const areaDeCargo = new Map(
      catalogo.filter((c) => c.areaId !== null).map((c) => [clave(c.nombre), c.areaId!]),
    );
    const jefaturasDe = (areaId: number) =>
      catalogo.filter((c) => c.jefatura && c.areaId === areaId).map((c) => clave(c.nombre));
    type Persona = {
      id: number;
      nombre: string;
      pin: string;
      jefeDirecto: { nombres: string; via: string } | null;
      /** Quien aprueba sus permisos (el primero de la cadena con usuario). */
      aprueba: { nombres: string; via: string } | null;
    };
    const personaDe = (e: { id: number; nombre: string; pin: string }): Persona => ({
      id: e.id,
      nombre: e.nombre,
      pin: e.pin,
      jefeDirecto: this.areas.describirSuperior(jefesDirectos.get(e.id) ?? null),
      aprueba: this.areas.describirAprobador(aprobadores.get(e.id) ?? null),
    });
    // Una persona con usuario y registro del biometrico es UNA persona: si es
    // jefe del area, se dibuja como jefe y no otra vez en la caja de su cargo.
    // Las cajas son los cargos del catalogo de esa area (vacantes incluidos,
    // como en el organigrama oficial) mas los cargos que tenga su gente aunque
    // el catalogo los ubique en otra area.
    const cargosDeArea = (areaId: number, excluir: Set<number>, cargosDeJefes: Set<string>) => {
      const grupos = new Map<string, Persona[]>();
      const nombreReal = new Map<string, string>();
      for (const e of personas) {
        if (e.areaId !== areaId || excluir.has(e.id)) continue;
        const cargo = e.ficha?.cargo?.trim() || 'Sin cargo';
        grupos.set(clave(cargo), [...(grupos.get(clave(cargo)) ?? []), personaDe(e)]);
        nombreReal.set(clave(cargo), cargo);
      }
      const salida: Array<{
        nombre: string;
        jefatura: boolean;
        vacante: boolean;
        deArea: string | null;
        reportaA: string | null;
        nivel: string | null;
        relacion: string;
        personas: Persona[];
      }> = [];
      for (const c of catalogo) {
        if (c.areaId !== areaId) continue;
        const gente = grupos.get(clave(c.nombre)) ?? [];
        grupos.delete(clave(c.nombre));
        // La jefatura ocupada por el jefe nombrado ya se dibuja arriba: no va como caja vacia.
        if (c.jefatura && gente.length === 0 && cargosDeJefes.has(clave(c.nombre))) continue;
        salida.push({
          nombre: c.nombre,
          jefatura: c.jefatura,
          vacante: gente.length === 0,
          deArea: null,
          reportaA: c.reportaA,
          nivel: c.nivel,
          relacion: c.relacion,
          personas: gente,
        });
      }
      const extras = [...grupos.entries()]
        .map(([k, gente]) => {
          const otra = areaDeCargo.get(k);
          return {
            nombre: nombreReal.get(k)!,
            jefatura: false,
            vacante: false,
            deArea: otra !== undefined && otra !== areaId ? (nombreDeArea.get(otra) ?? null) : null,
            reportaA: null,
            nivel: null,
            relacion: 'jerarquica',
            personas: gente,
          };
        })
        .sort((a, b) => b.personas.length - a.personas.length || a.nombre.localeCompare(b.nombre));
      // "Sin cargo" siempre al final.
      return [...salida, ...extras.filter((c) => c.nombre !== 'Sin cargo'), ...extras.filter((c) => c.nombre === 'Sin cargo')];
    };
    // Quien ocupa la jefatura del area (por su cargo) sin estar nombrado jefe: se sugiere nombrarlo.
    const sugerenciasJefe = (areaId: number, jefesIds: Set<number>) => {
      const jefaturas = jefaturasDe(areaId);
      if (jefaturas.length === 0) return [];
      return personas
        .filter((e) => e.areaId === areaId && jefaturas.includes(clave(e.ficha?.cargo ?? '')))
        .filter((e) => !e.usuario || !jefesIds.has(e.usuario.id))
        .map((e) => ({
          empleadoId: e.id,
          nombre: e.nombre,
          cargo: e.ficha?.cargo?.trim() ?? '',
          usuarioId: e.usuario?.id ?? null,
        }));
    };
    return {
      empresa: empresa?.nombre ?? '',
      // Con rol de jefe pero sin nadie a cargo (se corrige solo al proximo cambio del organigrama).
      jefesSinArea: jefesArea.filter((j) => !supervisores.has(j.id)),
      // Tienen gente abajo pero no tienen usuario: sus permisos suben al siguiente escalon.
      sinUsuarioConGente,
      rrhh: rrhh.map((r) => ({ ...r, cargo: cargoDeUsuario.get(r.id) ?? null })),
      // Estos no tienen etapa 1 posible: su permiso arranca en RRHH.
      sinArea,
      areas: areas.map((a) => {
        const efectivo = efectivos.get(a.id) ?? null;
        return {
          id: a.id,
          nombre: a.nombre,
          color: a.color,
          padreId: a.padreId,
          empleados: a._count.empleados,
          jefes: a.jefes.map((j) => {
            const empleadoAreaId =
              j.usuario.empleadoId !== null ? (areaDeEmpleado.get(j.usuario.empleadoId) ?? null) : null;
            return {
              ...j.usuario,
              esSuplente: j.esSuplente,
              cargo: cargoDeUsuario.get(j.usuario.id) ?? null,
              // Donde esta su registro: si no coincide con el area que dirige, el mapa avisa.
              empleadoAreaId,
              empleadoArea: empleadoAreaId !== null ? (nombreDeArea.get(empleadoAreaId) ?? null) : null,
            };
          }),
          cargos: cargosDeArea(
            a.id,
            new Set(a.jefes.map((j) => j.usuario.empleadoId).filter((x): x is number => x !== null)),
            new Set(a.jefes.map((j) => clave(cargoDeUsuario.get(j.usuario.id) ?? ''))),
          ),
          sugerenciasJefe: sugerenciasJefe(a.id, new Set(a.jefes.map((j) => j.usuario.id))),
          // A quien reporta el area (y su jefe): el jefe del area de arriba. null = es la cabeza.
          reportaA: (() => {
            const s = superiores.get(a.id) ?? null;
            return s ? { jefes: s.jefes, area: { id: s.areaId, nombre: s.nombre } } : null;
          })(),
          // Quien aprueba de verdad la etapa 1: jefe propio o heredado del area madre (ADR-023).
          aprueba: efectivo
            ? {
                jefes: efectivo.jefes,
                viaArea: efectivo.heredado ? { id: efectivo.areaId, nombre: efectivo.nombre } : null,
              }
            : null,
          directoARrhh: efectivo === null,
        };
      }),
    };
  }

  /** Candidatos a jefe: usuarios que pueden aprobar (jefe_area/rrhh/admin). */
  /** Areas con sus jefes propios y quien aprueba de verdad (propio o heredado). */
  async areasConJefes(empresaId: number) {
    const [areas, efectivos] = await Promise.all([
      this.areasConJefesBase(empresaId),
      this.areas.efectivosPorArea(empresaId),
    ]);
    return areas.map((a) => {
      const e = efectivos.get(a.id) ?? null;
      return {
        ...a,
        aprueba: e
          ? { jefes: e.jefes, viaArea: e.heredado ? { id: e.areaId, nombre: e.nombre } : null }
          : null,
      };
    });
  }

  /** Cualquier usuario activo puede ser jefe: al nombrarlo, el rol lo sigue (ADR-023). */
  candidatosJefe(empresaId: number) {
    return this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, nombreCompleto: true, email: true, rol: true },
      orderBy: [{ nombreCompleto: 'asc' }, { email: 'asc' }],
    });
  }

  async agregarJefe(u: UsuarioSesion, areaId: number, usuarioId: number, esSuplente: boolean) {
    const area = await this.prisma.client.area.findFirst({
      where: { id: areaId, empresaId: u.empresaId },
    });
    const usuario = await this.prisma.client.usuario.findFirst({
      where: { id: usuarioId, empresaId: u.empresaId },
    });
    if (!area || !usuario) throw new NotFoundException();
    await this.prisma.client.areaJefe.upsert({
      where: { areaId_usuarioId: { areaId, usuarioId } },
      update: { esSuplente },
      create: { areaId, usuarioId, esSuplente },
    });
    await this.auditar(u, 'area.agregar_jefe', 'area', areaId, null, { usuarioId, esSuplente });
    // El usuario y su registro del biometrico son la misma persona: el jefe
    // pertenece al area que dirige, asi no aparece en dos lugares.
    let movido = false;
    if (usuario.empleadoId !== null) {
      const emp = await this.prisma.client.empleado.findUnique({ where: { id: usuario.empleadoId } });
      if (emp && emp.areaId !== areaId) {
        await this.prisma.client.empleado.update({ where: { id: emp.id }, data: { areaId } });
        await this.auditar(u, 'empleado.editar', 'empleado', emp.id, { areaId: emp.areaId }, { areaId, motivo: 'nombrado jefe' });
        movido = true;
      }
    }
    // El rol acompana al organigrama (ADR-024).
    const cambios = await this.areas.sincronizarRoles(u.empresaId, u.id);
    const ascendido = cambios.some((c) => c.usuarioId === usuarioId && c.a === 'jefe_area');
    return { ok: true, movido, ascendido };
  }

  async quitarJefe(u: UsuarioSesion, areaId: number, usuarioId: number) {
    const area = await this.prisma.client.area.findFirst({
      where: { id: areaId, empresaId: u.empresaId },
    });
    if (!area) throw new NotFoundException();
    await this.prisma.client.areaJefe
      .delete({ where: { areaId_usuarioId: { areaId, usuarioId } } })
      .catch(() => undefined);
    await this.auditar(u, 'area.quitar_jefe', 'area', areaId, { usuarioId }, null);
    // Si ya no tiene gente a cargo, deja de ser jefe de area (ADR-024; rrhh/admin no cambian).
    const cambios = await this.areas.sincronizarRoles(u.empresaId, u.id);
    const descendido = cambios.some((c) => c.usuarioId === usuarioId && c.a === 'trabajador');
    return { ok: true, descendido };
  }

  // ---------- helpers ----------

  private validarAmbito(input: ToleranciaInput): void {
    if (input.ambito === 'sucursal' && !input.sucursalId) {
      throw new BadRequestException('Elige la sucursal para esta tolerancia');
    }
    if (input.ambito === 'empleado' && !input.empleadoId) {
      throw new BadRequestException('Elige el empleado para esta tolerancia');
    }
  }

  private datosTolerancia(empresaId: number, input: ToleranciaInput) {
    return {
      empresaId,
      ambito: input.ambito,
      sucursalId: input.ambito === 'sucursal' ? input.sucursalId : null,
      empleadoId: input.ambito === 'empleado' ? input.empleadoId : null,
      vigenteDesde: input.vigenteDesde ? fecha(input.vigenteDesde) : null,
      vigenteHasta: input.vigenteHasta ? fecha(input.vigenteHasta) : null,
      entradaMin: input.entradaMin,
      almuerzoMin: input.almuerzoMin,
      ventanaEntradaMin: input.ventanaEntradaMin,
      ventanaAlmuerzoMin: input.ventanaAlmuerzoMin,
      ventanaSalidaMin: input.ventanaSalidaMin,
    };
  }

  private auditar(
    u: UsuarioSesion,
    accion: string,
    entidad: string,
    id: number,
    antes: unknown,
    despues: unknown,
  ) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad,
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}
