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
   * El organigrama por cargos, como el oficial (ADR-024): cada cargo del
   * catalogo con quien lo ocupa, a que cargo reporta, su nivel y su area (el
   * color). La gente con un cargo fuera del catalogo y la gente sin cargo
   * tambien se lista, para que se pueda arrastrar a su lugar. Por persona va
   * su jefe directo y quien le aprueba los permisos.
   */
  async flujoPermisos(empresaId: number) {
    const db = this.prisma.client;
    const [areas, rrhh, empresa, jefesArea, personas, catalogo, jefesDirectos, supervisores, sinUsuarioConGente, aprobadores] =
      await Promise.all([
        db.area.findMany({
          where: { empresaId },
          select: { id: true, nombre: true, color: true },
          orderBy: { nombre: 'asc' },
        }),
        db.usuario.findMany({
          where: { empresaId, activo: true, rol: { in: ['rrhh', 'admin'] } },
          select: { id: true, nombreCompleto: true, email: true, rol: true, empleadoId: true },
          orderBy: { id: 'asc' },
        }),
        db.empresa.findUnique({ where: { id: empresaId }, select: { nombre: true } }),
        // Todos con rol "jefe de area": se cruzan con quienes de verdad tienen gente a cargo.
        db.usuario.findMany({
          where: { empresaId, activo: true, rol: 'jefe_area' },
          select: { id: true, nombreCompleto: true, email: true },
          orderBy: { nombreCompleto: 'asc' },
        }),
        db.empleado.findMany({
          where: { empresaId, activo: true },
          select: {
            id: true,
            nombre: true,
            pin: true,
            areaId: true,
            sucursal: { select: { codigo: true } },
            ficha: { select: { cargo: true } },
            usuario: { select: { id: true } },
          },
          orderBy: { nombre: 'asc' },
        }),
        this.areas.cargos(empresaId),
        this.areas.superioresInmediatos(empresaId),
        this.areas.supervisores(empresaId),
        this.areas.jefesDirectosSinUsuario(empresaId),
        this.areas.aprobadoresPorEmpleado(empresaId),
      ]);
    const areaDe = new Map(areas.map((a) => [a.id, a]));
    const clave = (x: string) => x.trim().toLowerCase();
    const cargoDeUsuario = new Map<number, string | null>();
    for (const e of personas) {
      if (e.usuario) cargoDeUsuario.set(e.usuario.id, e.ficha?.cargo?.trim() || null);
    }
    const personaDe = (e: (typeof personas)[number]) => ({
      id: e.id,
      nombre: e.nombre,
      pin: e.pin,
      sucursal: e.sucursal.codigo,
      areaId: e.areaId,
      areaNombre: e.areaId !== null ? (areaDe.get(e.areaId)?.nombre ?? null) : null,
      usuarioId: e.usuario?.id ?? null,
      jefeDirecto: this.areas.describirSuperior(jefesDirectos.get(e.id) ?? null),
      aprueba: this.areas.describirAprobador(aprobadores.get(e.id) ?? null),
    });
    type Persona = ReturnType<typeof personaDe>;
    // La gente agrupada por su cargo; sin cargo aparte.
    const porCargo = new Map<string, Persona[]>();
    const nombreReal = new Map<string, string>();
    const sinCargo: Persona[] = [];
    for (const e of personas) {
      const cargo = e.ficha?.cargo?.trim() ?? '';
      if (!cargo) {
        sinCargo.push(personaDe(e));
        continue;
      }
      porCargo.set(clave(cargo), [...(porCargo.get(clave(cargo)) ?? []), personaDe(e)]);
      nombreReal.set(clave(cargo), cargo);
    }
    const cargos = catalogo.map((c) => {
      const gente = porCargo.get(clave(c.nombre)) ?? [];
      porCargo.delete(clave(c.nombre));
      const area = c.areaId !== null ? areaDe.get(c.areaId) : undefined;
      return {
        nombre: c.nombre,
        areaId: c.areaId,
        areaNombre: area?.nombre ?? null,
        color: area?.color ?? null,
        jefatura: c.jefatura,
        reportaA: c.reportaA,
        nivel: c.nivel,
        relacion: c.relacion,
        enCatalogo: true,
        vacante: gente.length === 0,
        personas: gente,
      };
    });
    // Cargos que tiene la gente pero no estan en el catalogo: se dibujan igual, marcados.
    for (const [k, gente] of porCargo) {
      const area = gente[0]!.areaId !== null ? areaDe.get(gente[0]!.areaId!) : undefined;
      cargos.push({
        nombre: nombreReal.get(k)!,
        areaId: area?.id ?? null,
        areaNombre: area?.nombre ?? null,
        color: area?.color ?? null,
        jefatura: false,
        reportaA: null,
        nivel: null,
        relacion: 'jerarquica',
        enCatalogo: false,
        vacante: false,
        personas: gente,
      });
    }
    return {
      empresa: empresa?.nombre ?? '',
      rrhh: rrhh.map((r) => ({ ...r, cargo: cargoDeUsuario.get(r.id) ?? null })),
      areas,
      cargos,
      sinCargo,
      // Con rol de jefe pero sin nadie a cargo (se corrige solo al proximo cambio del organigrama).
      rolJefeSinGente: jefesArea.filter((j) => !supervisores.has(j.id)),
      // Tienen gente abajo pero no tienen usuario: sus permisos suben al siguiente escalon.
      sinUsuarioConGente,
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
