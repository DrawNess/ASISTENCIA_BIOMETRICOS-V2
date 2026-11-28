import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CargoDelOrganigrama } from '@asistencia/domain';
import {
  nivelOrganizacional,
  esRelacionCargo,
  type NivelOrganizacional,
  type RelacionCargo,
  tiene,
} from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { canalPersonasActivo, erpActivo } from '../integraciones/ajuste-erp';

export interface JefeInfo {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol: string;
  esSuplente: boolean;
}

/** Quien aprueba la etapa 1 de un area: sus propios jefes o los heredados. */
export interface JefeEfectivo {
  /** Area cuyos jefes aprueban (la propia o una madre). */
  areaId: number;
  nombre: string;
  jefes: JefeInfo[];
  /** true si los jefes vienen de un area madre. */
  heredado: boolean;
}

/** Un cargo del catalogo: a que area pertenece y si es la jefatura de esa area. */
export interface CargoDef {
  nombre: string;
  areaId: number | null;
  jefatura: boolean;
  /** Cargo al que reporta (la cadena dentro del area: Cajero → Jefe de Tesoreria). */
  reportaA: string | null;
  nivel: NivelOrganizacional | null;
  /** Jerarquica manda; staff y externa se dibujan punteadas y no son jefes de nadie. */
  relacion: RelacionCargo;
  /** Usuarios que cubren el cargo: aprueban y ven al equipo junto al titular, o en su lugar si esta vacante. */
  suplentes: number[];
  /**
   * El cargo que da el visto bueno a las solicitudes de este (ADR-097): quien lo
   * ocupa en la misma sede que el que pide (Cajero → Encargado Operativo de Sucursal).
   */
  vistoBuenoDe: string | null;
  /**
   * Los cargos que se enteran cuando se aprueba un permiso de este (el
   * "notificado propio" de la matriz, ADR-099): Cajero → Jefe de Operaciones.
   */
  avisarA: string[];
  /** Entre los jefes de alguien con varios cargos, este decide (ADR-131, fase 4; `final_say` del ERP). */
  ultimaPalabra?: boolean;
}

export interface PersonaCadena {
  nombre: string;
  usuarioId: number | null;
  empleadoId: number | null;
  cargo: string | null;
  /** Foto de perfil (la de su ficha). */
  fotoUrl?: string | null;
  /** Cubre el cargo sin ocuparlo (suplente del catalogo). */
  suplente?: boolean;
}

/** Un escalon de la cadena de mando: quienes estan ahi y por donde llega. */
export interface Escalon {
  personas: PersonaCadena[];
  via: { tipo: 'cargo' | 'area' | 'superior'; nombre: string };
  areaId: number | null;
}

/** El jefe directo de una persona (organigrama) y por donde le llega. */
export interface SuperiorInmediato {
  personas: PersonaCadena[];
  via: Escalon['via'];
}

/** Quien aprueba la etapa 1: el primer escalon con usuario. */
export interface Aprobador {
  usuarioIds: number[];
  personas: PersonaCadena[];
  via: Escalon['via'];
  areaId: number | null;
  /** Como se muestra la etapa: el cargo de arriba, o "Jefe de <area>". */
  etiqueta: string;
}

/**
 * Un grupo que tiene que aprobar (ADR-131, fase 4): con varios cargos, uno por
 * cada jefatura distinta. Dentro del grupo aprueba cualquiera.
 */
export interface GrupoAprobacion {
  /** El cargo de la persona por el que aprueba este grupo. */
  cargo: string | null;
  via: string;
  usuarioIds: number[];
  nombres: string;
  /** Este grupo tiene la ultima palabra: decide (y es el unico que rechaza); los demas dan su ok. */
  final: boolean;
  /**
   * Da su conformidad despues de los jefes (2026-11-27, `after_approval` del ERP): le llega cuando
   * todos los demas aprobaron, solo da su ok (no rechaza) y recien despues pasa a RR.HH.
   */
  conformidad: boolean;
}

/** Quien da el visto bueno antes del jefe (ADR-097). */
export interface VistoBueno {
  /** Vacio = el cargo pide visto bueno pero nadie con cuenta puede darlo: va directo al jefe. */
  usuarioIds: number[];
  personas: PersonaCadena[];
  /** El cargo que lo da: "Encargado Operativo de Sucursal". */
  etiqueta: string;
  /** Sin nadie que lo de, se avisa a quien esta arriba de ese cargo (el Jefe de Operaciones). */
  copiaUsuarioIds: number[];
}

interface EmpleadoCadena {
  id: number;
  nombre: string;
  areaId: number | null;
  sucursalId: number;
  cargo: string | null;
  /** Sus otros cargos (ADR-131, fase 4): cuenta como ocupante y sus jefes tambien aprueban. */
  otrosCargos: string[];
  /** Su codigo en el ERP, para encontrarlo en `conformidadDe` de otros. */
  erpEmpleado: string | null;
  /** Quienes le dan la conformidad despues del jefe (codigos del ERP, 2026-11-27). */
  conformidadDe: string[];
  /** El ERP dice si lleva visto bueno previo (persona por persona); null = no lo dice: manda su cargo. */
  vistoBuenoErp: boolean | null;
  usuarioId: number | null;
  fotoUrl: string | null;
}

interface CtxCadena {
  catalogo: CargoDef[];
  porClave: Map<string, CargoDef>;
  empleados: EmpleadoCadena[];
  porArea: Map<number, EmpleadoCadena[]>;
  porUsuario: Map<number, EmpleadoCadena>;
  /** Usuarios activos, para nombrar a un suplente que no tiene registro del biometrico. */
  usuarios: Map<number, { nombreCompleto: string | null; email: string }>;
}

function fotoDeUnico(personas: PersonaCadena[]): string | null {
  return personas.length === 1 ? (personas[0]!.fotoUrl ?? null) : null;
}

function nombresDe(personas: PersonaCadena[]): string {
  return personas.map((p) => (p.suplente ? `${p.nombre} (suplente)` : p.nombre)).join(', ');
}

/** Un grupo del organigrama al que se puede invitar de una vez. */
export interface GrupoRef {
  tipo: 'equipo' | 'area' | 'cargo' | 'empresa';
  areaId?: number | null;
  cargo?: string | null;
  etiqueta?: string;
}

export interface GrupoOrganigrama extends GrupoRef {
  etiqueta: string;
  /** Cuantos tienen cuenta (les llega la invitacion) y quienes no. */
  conCuenta: number;
  sinCuenta: string[];
}

function etiquetaVia(via: Escalon['via']): string {
  return via.tipo === 'cargo' ? via.nombre : `Jefe de ${via.nombre}`;
}

const clave = (s: string) => s.trim().toLowerCase();

interface AreaConJefes {
  id: number;
  nombre: string;
  padreId: number | null;
  jefes: JefeInfo[];
}

/**
 * Jerarquia de areas (ADR-023). Un area puede depender de otra; si no tiene
 * jefe propio, la etapa 1 de sus permisos la aprueba el jefe del area madre
 * mas cercana que tenga uno. Asi el organigrama real (Comercial → Ventas,
 * Marketing) se configura tal cual y no hace falta repetir jefes.
 *
 * Tambien guarda el catalogo de cargos de la empresa (ajuste 'cargos').
 */
@Injectable()
export class AreasService {
  private readonly log = new Logger('Areas');
  constructor(private readonly prisma: PrismaService) {}

  /** Todas las areas de la empresa con sus jefes, indexadas por id. */
  async mapa(empresaId: number): Promise<Map<number, AreaConJefes>> {
    const areas = await this.prisma.client.area.findMany({
      where: { empresaId },
      include: {
        jefes: {
          include: {
            usuario: { select: { id: true, nombreCompleto: true, email: true, rol: true } },
          },
        },
      },
    });
    return new Map(
      areas.map((a) => [
        a.id,
        {
          id: a.id,
          nombre: a.nombre,
          padreId: a.padreId,
          jefes: a.jefes.map((j) => ({ ...j.usuario, esSuplente: j.esSuplente })),
        },
      ]),
    );
  }

  /** Jefe efectivo de un area (null si nadie en la cadena tiene jefe). */
  async jefesEfectivos(empresaId: number, areaId: number | null): Promise<JefeEfectivo | null> {
    if (areaId === null) return null;
    return resolver(await this.mapa(empresaId), areaId);
  }

  /** Jefe efectivo de TODAS las areas de una vez (para listas). */
  async efectivosPorArea(empresaId: number): Promise<Map<number, JefeEfectivo | null>> {
    const mapa = await this.mapa(empresaId);
    return new Map([...mapa.keys()].map((id) => [id, resolver(mapa, id)]));
  }

  /**
   * Areas cuya etapa 1 aprueba este usuario: las que dirige y, hacia abajo,
   * las que dependen de ellas sin jefe propio (una hija con jefe propio corta
   * la herencia).
   */
  async cubiertasPor(empresaId: number, usuarioId: number): Promise<number[]> {
    const mapa = await this.mapa(empresaId);
    const hijasDe = new Map<number, AreaConJefes[]>();
    for (const a of mapa.values()) {
      if (a.padreId === null) continue;
      hijasDe.set(a.padreId, [...(hijasDe.get(a.padreId) ?? []), a]);
    }
    const salida = new Set<number>();
    const pendientes = [...mapa.values()].filter((a) => a.jefes.some((j) => j.id === usuarioId));
    while (pendientes.length > 0) {
      const a = pendientes.pop()!;
      if (salida.has(a.id)) continue;
      salida.add(a.id);
      for (const h of hijasDe.get(a.id) ?? []) {
        if (h.jefes.length === 0) pendientes.push(h);
      }
    }
    return [...salida];
  }

  /** Jefes directos de un area (sin herencia); null si no tiene o no existe. */
  async jefesDirectos(empresaId: number, areaId: number | null): Promise<JefeEfectivo | null> {
    if (areaId === null) return null;
    const a = (await this.mapa(empresaId)).get(areaId);
    if (!a || a.jefes.length === 0) return null;
    return { areaId: a.id, nombre: a.nombre, jefes: a.jefes, heredado: false };
  }

  /** Areas donde el usuario es jefe (titular o suplente), sin herencia. */
  async areasDondeEsJefe(empresaId: number, usuarioId: number): Promise<number[]> {
    const mapa = await this.mapa(empresaId);
    return [...mapa.values()].filter((a) => a.jefes.some((j) => j.id === usuarioId)).map((a) => a.id);
  }

  /**
   * A quien le llega la solicitud de una persona: sube desde su area hasta la
   * primera que tenga un jefe distinto del que pide. Un jefe no se aprueba a
   * si mismo: su permiso va al jefe del area de arriba (el gerente, por
   * ejemplo). null = no hay nadie, va directo a RRHH.
   */
  async aprobadorPara(
    empresaId: number,
    areaId: number | null,
    solicitanteId: number,
  ): Promise<JefeEfectivo | null> {
    if (areaId === null) return null;
    const mapa = await this.mapa(empresaId);
    const vistos = new Set<number>();
    let actual = mapa.get(areaId);
    let heredado = false;
    while (actual && !vistos.has(actual.id)) {
      vistos.add(actual.id);
      const otros = actual.jefes.filter((j) => j.id !== solicitanteId);
      if (otros.length > 0) {
        return { areaId: actual.id, nombre: actual.nombre, jefes: otros, heredado };
      }
      actual = actual.padreId !== null ? mapa.get(actual.padreId) : undefined;
      heredado = true;
    }
    return null;
  }

  // ---------- cadena de mando (ADR-024) ----------

  private async contextoCadena(empresaId: number): Promise<CtxCadena> {
    const [catalogo, usuarios, filas, conCanal] = await Promise.all([
      this.cargos(empresaId),
      this.prisma.client.usuario.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombreCompleto: true, email: true },
      }),
      this.prisma.client.empleado.findMany({
        where: { empresaId, activo: true },
        select: {
          id: true,
          nombre: true,
          areaId: true,
          sucursalId: true,
          ficha: { select: { cargo: true, fotoUrl: true } },
          usuario: { select: { id: true } },
          erpVinculo: { select: { otrosCargos: true, conformidadDe: true, erpEmpleado: true, vistoBuenoErp: true } },
        },
      }),
      // Otros cargos y conformidad vienen del canal de personas: con su casilla apagada no cuentan.
      canalPersonasActivo(this.prisma, empresaId),
    ]);
    const empleados: EmpleadoCadena[] = filas.map((e) => ({
      id: e.id,
      nombre: e.nombre,
      areaId: e.areaId,
      sucursalId: e.sucursalId,
      cargo: e.ficha?.cargo?.trim() || null,
      otrosCargos: conCanal ? (e.erpVinculo?.otrosCargos ?? []).filter((c) => clave(c) !== clave(e.ficha?.cargo ?? '')) : [],
      erpEmpleado: e.erpVinculo?.erpEmpleado ?? null,
      conformidadDe: conCanal ? (e.erpVinculo?.conformidadDe ?? []) : [],
      vistoBuenoErp: conCanal ? (e.erpVinculo?.vistoBuenoErp ?? null) : null,
      usuarioId: e.usuario?.id ?? null,
      fotoUrl: e.ficha?.fotoUrl ?? null,
    }));
    const porArea = new Map<number, EmpleadoCadena[]>();
    for (const e of empleados) {
      if (e.areaId === null) continue;
      porArea.set(e.areaId, [...(porArea.get(e.areaId) ?? []), e]);
    }
    return {
      catalogo,
      porClave: new Map(catalogo.map((c) => [clave(c.nombre), c])),
      empleados,
      porArea,
      porUsuario: new Map(empleados.filter((e) => e.usuarioId !== null).map((e) => [e.usuarioId!, e])),
      usuarios: new Map(usuarios.map((u) => [u.id, { nombreCompleto: u.nombreCompleto, email: u.email }])),
    };
  }

  /**
   * Los escalones que hay arriba de una persona, siguiendo solo el catalogo
   * de cargos: en cada cargo de arriba, quienes lo ocupan (prefiriendo los de
   * su misma area) mas los suplentes del cargo; si nadie lo ocupa ni lo
   * cubre, el siguiente. Staff y asesoria externa no mandan. Quien no tiene
   * un cargo del catalogo arranca en la jefatura de su area.
   */
  private escalonesDe(ctx: CtxCadena, e: EmpleadoCadena, porCargo?: string): Escalon[] {
    const salida: Escalon[] = [];
    const persona = (x: EmpleadoCadena): PersonaCadena => ({
      nombre: x.nombre,
      usuarioId: x.usuarioId,
      empleadoId: x.id,
      cargo: x.cargo,
      fotoUrl: x.fotoUrl,
    });
    const suplente = (id: number): PersonaCadena => {
      const x = ctx.porUsuario.get(id);
      const u = ctx.usuarios.get(id);
      return {
        nombre: x?.nombre ?? u?.nombreCompleto?.trim() ?? u?.email ?? `usuario ${id}`,
        usuarioId: id,
        empleadoId: x?.id ?? null,
        cargo: x?.cargo ?? null,
        fotoUrl: x?.fotoUrl ?? null,
        suplente: true,
      };
    };
    const escalonDe = (cargo: CargoDef): Escalon | null => {
      if (cargo.relacion !== 'jerarquica') return null;
      // Quien lo tiene como otro cargo tambien lo ocupa (ADR-131, fase 4).
      const todos = ctx.empleados.filter(
        (x) => x.id !== e.id && (clave(x.cargo ?? '') === clave(cargo.nombre) || x.otrosCargos.some((o) => clave(o) === clave(cargo.nombre))),
      );
      const mismos = todos.filter((x) => x.areaId === e.areaId);
      const delArea = mismos.length > 0 ? mismos : todos;
      // Un cargo que hay en varias sedes (Encargado de Almacen) manda en la suya (ADR-097).
      const deSuSede = delArea.filter((x) => x.sucursalId === e.sucursalId);
      const titulares = (deSuSede.length > 0 ? deSuSede : delArea).map(persona);
      const suplentes = cargo.suplentes
        .filter((id) => id !== e.usuarioId && !titulares.some((t) => t.usuarioId === id))
        .map(suplente);
      const personas = [...titulares, ...suplentes];
      if (personas.length === 0) return null;
      return { personas, via: { tipo: 'cargo', nombre: cargo.nombre }, areaId: cargo.areaId ?? e.areaId };
    };
    const subir = (desde: CargoDef, incluirDesde: boolean) => {
      const vistos = new Set<string>();
      let c: CargoDef | undefined = desde;
      if (incluirDesde) {
        const esc = escalonDe(c);
        if (esc) salida.push(esc);
      }
      while (c && c.reportaA && !vistos.has(clave(c.nombre))) {
        vistos.add(clave(c.nombre));
        const padre: CargoDef | undefined = ctx.porClave.get(clave(c.reportaA));
        if (!padre) break;
        const esc = escalonDe(padre);
        if (esc) salida.push(esc);
        c = padre;
      }
    };
    const delCargo = porCargo ?? e.cargo;
    const propio = delCargo ? ctx.porClave.get(clave(delCargo)) : undefined;
    if (propio) {
      subir(propio, false);
    } else if (e.areaId !== null) {
      // Sin cargo del catalogo: manda la jefatura de su area, y de ahi para arriba.
      const jefatura = ctx.catalogo.find((c) => c.jefatura && c.areaId === e.areaId);
      if (jefatura) subir(jefatura, true);
    }
    return salida;
  }

  /** Los escalones de todos sus cargos: el principal y los otros (ADR-131, fase 4). */
  private escalonesDeTodos(ctx: CtxCadena, e: EmpleadoCadena): Escalon[] {
    return [...this.escalonesDe(ctx, e), ...e.otrosCargos.flatMap((c) => this.escalonesDe(ctx, e, c))];
  }

  /**
   * Los grupos que aprueban los permisos de una persona (ADR-131, fase 4): el
   * de su cargo principal y uno por cada otro cargo con una jefatura distinta.
   * Con un solo cargo (o el mismo jefe), un solo grupo: como siempre.
   */
  private gruposEn(ctx: CtxCadena, e: EmpleadoCadena, excluirUsuarioId: number | null): GrupoAprobacion[] {
    const salida: GrupoAprobacion[] = [];
    for (const cargo of [e.cargo, ...e.otrosCargos]) {
      const a = this.aprobadorEn(this.escalonesDe(ctx, e, cargo ?? undefined), excluirUsuarioId);
      if (!a) continue;
      const firma = [...a.usuarioIds].sort((x, y) => x - y).join(',');
      if (salida.some((g) => [...g.usuarioIds].sort((x, y) => x - y).join(',') === firma)) continue;
      const final = a.via.tipo === 'cargo' && !!ctx.porClave.get(clave(a.via.nombre))?.ultimaPalabra;
      salida.push({ cargo, via: a.etiqueta, usuarioIds: a.usuarioIds, nombres: nombresDe(a.personas), final, conformidad: false });
    }
    // El que tiene la ultima palabra va al final; los demas, en el orden de sus cargos.
    const jefes = salida.length < 2 ? salida.map((g) => ({ ...g, final: false })) : [...salida.filter((g) => !g.final), ...salida.filter((g) => g.final)];
    // Sin jefe no hay etapa del jefe ni conformidad despues de ella: lo confirma RR.HH.
    const conformidad = jefes.length ? this.conformidadEn(ctx, e, excluirUsuarioId, jefes) : null;
    return conformidad ? [...jefes, conformidad] : jefes;
  }

  /**
   * Quien da su conformidad despues de los jefes (2026-11-27): las personas que el ERP nombra en
   * `after_approval`, con cuenta activa y que no sean quien pide ni alguno de sus jefes. Sin nadie
   * asi (puesto vacio o cuenta suspendida) la etapa se salta: null.
   */
  private conformidadEn(ctx: CtxCadena, e: EmpleadoCadena, excluirUsuarioId: number | null, jefes: GrupoAprobacion[] = []): GrupoAprobacion | null {
    if (!e.conformidadDe.length) return null;
    const deJefes = new Set(jefes.flatMap((g) => g.usuarioIds));
    const personas = ctx.empleados.filter(
      (x) =>
        x.id !== e.id &&
        x.erpEmpleado !== null &&
        e.conformidadDe.includes(x.erpEmpleado) &&
        x.usuarioId !== null &&
        x.usuarioId !== excluirUsuarioId &&
        x.usuarioId !== e.usuarioId &&
        ctx.usuarios.has(x.usuarioId) &&
        !deJefes.has(x.usuarioId),
    );
    if (!personas.length) return null;
    const cargos = [...new Set(personas.map((x) => x.cargo).filter((c): c is string => !!c))];
    return {
      cargo: null,
      via: cargos.join(' / ') || 'Conformidad',
      usuarioIds: [...new Set(personas.map((x) => x.usuarioId!))],
      nombres: personas.map((x) => x.nombre).join(', '),
      final: false,
      conformidad: true,
    };
  }

  async gruposDeAprobacion(empresaId: number, empleadoId: number, solicitanteUsuarioId: number | null): Promise<GrupoAprobacion[]> {
    const ctx = await this.contextoCadena(empresaId);
    const e = ctx.empleados.find((x) => x.id === empleadoId);
    return e ? this.gruposEn(ctx, e, solicitanteUsuarioId) : [];
  }

  /**
   * Los jefes directos de cada persona (ADR-132): quienes aprueban sus permisos, uno por
   * cada cargo (sin quien da la conformidad). Ellos reciben el aviso de cada marca fuera
   * del horario y deciden, igual que RR.HH., si cuenta como hora extra. Vacio: nadie arriba.
   */
  async jefesDirectosPorEmpleado(empresaId: number): Promise<Map<number, number[]>> {
    const ctx = await this.contextoCadena(empresaId);
    return new Map(
      ctx.empleados.map((e) => [
        e.id,
        [...new Set(this.gruposEn(ctx, e, e.usuarioId).filter((g) => !g.conformidad).flatMap((g) => g.usuarioIds))],
      ]),
    );
  }

  /** El primer escalon con alguien que tenga usuario (y no sea quien pide): ese aprueba. */
  private aprobadorEn(escalones: Escalon[], excluirUsuarioId: number | null): Aprobador | null {
    for (const esc of escalones) {
      const con = esc.personas.filter((p) => p.usuarioId !== null && p.usuarioId !== excluirUsuarioId);
      if (con.length > 0) {
        return {
          usuarioIds: [...new Set(con.map((p) => p.usuarioId!))],
          personas: con,
          via: esc.via,
          areaId: esc.areaId,
          etiqueta: etiquetaVia(esc.via),
        };
      }
    }
    return null;
  }

  /** Jefe directo (organigrama) de cada persona: el primer escalon, tenga usuario o no. */
  async superioresInmediatos(empresaId: number): Promise<Map<number, SuperiorInmediato | null>> {
    const ctx = await this.contextoCadena(empresaId);
    return new Map(
      ctx.empleados.map((e) => {
        const [primero] = this.escalonesDe(ctx, e);
        return [e.id, primero ? { personas: primero.personas, via: primero.via } : null];
      }),
    );
  }

  async superiorInmediato(empresaId: number, empleadoId: number): Promise<SuperiorInmediato | null> {
    return (await this.superioresInmediatos(empresaId)).get(empleadoId) ?? null;
  }

  /** Quien aprueba la etapa 1 de los permisos de una persona (ADR-024). */
  async aprobadorDe(
    empresaId: number,
    empleadoId: number,
    solicitanteUsuarioId: number | null,
  ): Promise<Aprobador | null> {
    const ctx = await this.contextoCadena(empresaId);
    const e = ctx.empleados.find((x) => x.id === empleadoId);
    if (!e) return null;
    return this.aprobadorEn(this.escalonesDe(ctx, e), solicitanteUsuarioId);
  }

  /**
   * Quien da el visto bueno a las solicitudes de una persona (ADR-097): el
   * cargo que diga su cargo en el catalogo, ocupado por alguien de su misma
   * sede con cuenta. Si en su sede no hay, los suplentes de ese cargo (el
   * interino). Si tampoco, nadie: la solicitud va directo al jefe y se avisa a
   * quien esta arriba de ese cargo. null = su cargo no pide visto bueno.
   */
  async vistoBuenoDe(
    empresaId: number,
    empleadoId: number,
    solicitanteUsuarioId: number | null,
  ): Promise<VistoBueno | null> {
    const ctx = await this.contextoCadena(empresaId);
    const e = ctx.empleados.find((x) => x.id === empleadoId);
    return e ? this.vistoBuenoEn(ctx, e, solicitanteUsuarioId) : null;
  }

  /**
   * Las personas a las que un usuario les da el visto bueno (ADR-097): el
   * Encargado Operativo y la gente de su sede. Las tiene a cargo: ve e imprime
   * su asistencia (pedido del usuario, 2026-11-21) y por eso pasa a jefe.
   */
  private coordinaA(ctx: CtxCadena, e: EmpleadoCadena, usuarioId: number): boolean {
    if (e.usuarioId === usuarioId) return false;
    if (this.vistoBuenoEn(ctx, e, e.usuarioId)?.usuarioIds.includes(usuarioId)) return true;
    // Y la gente a la que le da la conformidad despues del jefe (2026-11-27).
    const yo = ctx.porUsuario.get(usuarioId);
    return !!yo?.erpEmpleado && e.conformidadDe.includes(yo.erpEmpleado);
  }

  private vistoBuenoEn(ctx: CtxCadena, e: EmpleadoCadena, solicitanteUsuarioId: number | null): VistoBueno | null {
    // El ERP dice que esta persona no lleva visto bueno previo (2026-11-27: los digitales de LPZ
    // dan la conformidad despues): no lo lleva, aunque su cargo lo pida en otras sucursales.
    if (e.vistoBuenoErp === false) return null;
    // Con varios cargos (ADR-131, fase 4), el primero de sus cargos que pida visto bueno.
    const propio = e
      ? [e.cargo, ...e.otrosCargos]
          .map((c) => (c ? ctx.porClave.get(clave(c)) : undefined))
          .find((c) => !!c?.vistoBuenoDe)
      : undefined;
    const cargo = propio?.vistoBuenoDe ? ctx.porClave.get(clave(propio.vistoBuenoDe)) : undefined;
    if (!e || !cargo) return null;
    const fuera = (id: number | null) => id === null || id === solicitanteUsuarioId || id === e.usuarioId;
    const ocupa = (x: EmpleadoCadena, nombre: string) =>
      clave(x.cargo ?? '') === clave(nombre) || x.otrosCargos.some((o) => clave(o) === clave(nombre));
    const titulares = ctx.empleados.filter(
      (x) => x.id !== e.id && x.sucursalId === e.sucursalId && ocupa(x, cargo.nombre) && !fuera(x.usuarioId),
    );
    const personas: PersonaCadena[] =
      titulares.length > 0
        ? titulares.map((x) => ({ nombre: x.nombre, usuarioId: x.usuarioId, empleadoId: x.id, cargo: x.cargo, fotoUrl: x.fotoUrl }))
        : cargo.suplentes
            .filter((id) => !fuera(id))
            .map((id) => {
              const x = ctx.porUsuario.get(id);
              const u = ctx.usuarios.get(id);
              return {
                nombre: x?.nombre ?? u?.nombreCompleto?.trim() ?? u?.email ?? `usuario ${id}`,
                usuarioId: id,
                empleadoId: x?.id ?? null,
                cargo: x?.cargo ?? null,
                fotoUrl: x?.fotoUrl ?? null,
                suplente: true,
              };
            });
    let copiaUsuarioIds: number[] = [];
    if (personas.length === 0 && cargo.reportaA) {
      // Quien ocupa el cargo de arriba del que da el visto bueno (Jefe de Operaciones).
      const arriba = ctx.porClave.get(clave(cargo.reportaA));
      copiaUsuarioIds = arriba
        ? [
            ...ctx.empleados.filter((x) => ocupa(x, arriba.nombre)).map((x) => x.usuarioId),
            ...arriba.suplentes,
          ].filter((id): id is number => id !== null && !fuera(id))
        : [];
    }
    return {
      usuarioIds: [...new Set(personas.map((p) => p.usuarioId!))],
      personas,
      etiqueta: cargo.nombre,
      copiaUsuarioIds: [...new Set(copiaUsuarioIds)],
    };
  }

  /**
   * A quienes se avisa cuando se aprueba un permiso de esta persona (ADR-099):
   * quienes ocupan los cargos de "Avisar tambien a" de su cargo (el notificado
   * propio de la matriz) y la lista fija de la empresa (Gerencia General...).
   * Sin la persona misma; con cuenta y activos.
   */
  async avisadosDePermiso(empresaId: number, empleadoId: number): Promise<number[]> {
    const [ctx, fija] = await Promise.all([this.contextoCadena(empresaId), this.avisosPermisos(empresaId)]);
    const e = ctx.empleados.find((x) => x.id === empleadoId);
    const propio = e?.cargo ? ctx.porClave.get(clave(e.cargo)) : undefined;
    const cargos = new Set([...(propio?.avisarA ?? []), ...fija.cargos].map(clave));
    const ids = [
      ...ctx.empleados.filter((x) => cargos.has(clave(x.cargo ?? ''))).map((x) => x.usuarioId),
      ...fija.usuarioIds,
    ].filter((id): id is number => id !== null && id !== e?.usuarioId && ctx.usuarios.has(id));
    return [...new Set(ids)];
  }

  /** La lista fija: a quien se avisa de todo permiso aprobado, sea de quien sea (ADR-099). */
  async avisosPermisos(empresaId: number): Promise<{ cargos: string[]; usuarioIds: number[] }> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: 'avisos_permisos' } },
    });
    const v = (fila?.valor ?? {}) as { cargos?: unknown; usuarioIds?: unknown };
    return {
      cargos: Array.isArray(v.cargos) ? v.cargos.filter((x): x is string => typeof x === 'string') : [],
      usuarioIds: Array.isArray(v.usuarioIds) ? v.usuarioIds.filter((x): x is number => typeof x === 'number') : [],
    };
  }

  async guardarAvisosPermisos(empresaId: number, input: { cargos: string[]; usuarioIds: number[] }) {
    const [catalogo, usuarios] = await Promise.all([
      this.cargos(empresaId),
      this.prisma.client.usuario.findMany({ where: { empresaId, activo: true }, select: { id: true } }),
    ]);
    const porClave = new Map(catalogo.map((c) => [clave(c.nombre), c.nombre]));
    const activos = new Set(usuarios.map((u) => u.id));
    const valor = {
      cargos: [...new Set(input.cargos.map((n) => porClave.get(clave(n))).filter((n): n is string => !!n))],
      usuarioIds: [...new Set(input.usuarioIds.filter((id) => activos.has(id)))],
    };
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: 'avisos_permisos' } },
      create: { empresaId, clave: 'avisos_permisos', valor },
      update: { valor },
    });
    return valor;
  }

  /** Aprobador de cada persona (excluyendose a si misma), para el organigrama y la ficha. */
  async aprobadoresPorEmpleado(empresaId: number): Promise<Map<number, Aprobador | null>> {
    const ctx = await this.contextoCadena(empresaId);
    return new Map(ctx.empleados.map((e) => [e.id, this.aprobadorEn(this.escalonesDe(ctx, e), e.usuarioId)]));
  }

  /** Todos los usuarios por encima de una persona: un jefe de arriba puede resolver en lugar del directo. */
  async cadenaDeMando(empresaId: number, empleadoId: number): Promise<number[]> {
    const ctx = await this.contextoCadena(empresaId);
    const e = ctx.empleados.find((x) => x.id === empleadoId);
    if (!e) return [];
    return [
      ...new Set(
        this.escalonesDeTodos(ctx, e)
          .flatMap((esc) => esc.personas.map((p) => p.usuarioId))
          .filter((x): x is number => x !== null),
      ),
    ];
  }

  /** Usuarios con gente a cargo segun el organigrama: aprueban a alguien o dirigen un area. */
  async supervisores(empresaId: number): Promise<Set<number>> {
    const ctx = await this.contextoCadena(empresaId);
    const salida = new Set<number>();
    for (const e of ctx.empleados) {
      for (const g of this.gruposEn(ctx, e, e.usuarioId)) for (const id of g.usuarioIds) salida.add(id);
      // Quien da el visto bueno tambien tiene gente a cargo (2026-11-21).
      for (const id of this.vistoBuenoEn(ctx, e, e.usuarioId)?.usuarioIds ?? []) salida.add(id);
    }
    return salida;
  }

  /** Tienen a alguien abajo en el organigrama pero no tienen usuario: no pueden aprobar. */
  async jefesDirectosSinUsuario(
    empresaId: number,
  ): Promise<Array<{ empleadoId: number; nombre: string; cargo: string | null; aCargo: number }>> {
    const ctx = await this.contextoCadena(empresaId);
    const cuenta = new Map<number, number>();
    for (const e of ctx.empleados) {
      const [primero] = this.escalonesDe(ctx, e);
      for (const p of primero?.personas ?? []) {
        if (p.usuarioId === null && p.empleadoId !== null) cuenta.set(p.empleadoId, (cuenta.get(p.empleadoId) ?? 0) + 1);
      }
    }
    return [...cuenta.entries()].map(([id, n]) => {
      const e = ctx.empleados.find((x) => x.id === id)!;
      return { empleadoId: id, nombre: e.nombre, cargo: e.cargo, aCargo: n };
    });
  }

  /**
   * La gente a cargo de un usuario segun el organigrama: todos los que lo
   * tienen en algun escalon de su cadena (directos e indirectos), como
   * titular o como suplente. Es el alcance de tareas, agenda y anuncios
   * (ADR-024).
   */
  async equipoDe(
    empresaId: number,
    usuarioId: number,
  ): Promise<{ empleadoIds: number[]; usuarioIds: number[]; areaIds: number[] }> {
    const ctx = await this.contextoCadena(empresaId);
    const empleadoIds = new Set<number>();
    const usuarioIds = new Set<number>();
    const areaIds = new Set<number>();
    const sumar = (e: EmpleadoCadena) => {
      empleadoIds.add(e.id);
      if (e.usuarioId !== null && e.usuarioId !== usuarioId) usuarioIds.add(e.usuarioId);
      if (e.areaId !== null) areaIds.add(e.areaId);
    };
    for (const e of ctx.empleados) {
      if (e.usuarioId === usuarioId) continue;
      // Los jefes de sus otros cargos tambien lo tienen a cargo (ADR-131, fase 4).
      if (this.escalonesDeTodos(ctx, e).some((esc) => esc.personas.some((p) => p.usuarioId === usuarioId))) sumar(e);
      // Y la gente a la que le da el visto bueno: la ve y la imprime (2026-11-21).
      else if (this.coordinaA(ctx, e, usuarioId)) sumar(e);
    }
    return { empleadoIds: [...empleadoIds], usuarioIds: [...usuarioIds], areaIds: [...areaIds] };
  }

  // ---------- grupos del organigrama (para invitar a eventos) ----------

  /**
   * Los grupos a los que este usuario puede invitar de una vez: su equipo
   * (todos los que lo tienen en su cadena), cada area donde tiene gente, los
   * cargos que estan enteramente debajo suyo, y toda la empresa si es rrhh o
   * admin. Cada grupo trae cuantos tienen cuenta y cuantos no.
   */
  async gruposDe(empresaId: number, u: { id: number; permisos?: readonly string[] }): Promise<GrupoOrganigrama[]> {
    const gestion = tiene(u, 'eventos.ajenos');
    if (!gestion && !tiene(u, 'eventos.grupos')) return [];
    const [ctx, equipo, areas] = await Promise.all([
      this.contextoCadena(empresaId),
      this.equipoDe(empresaId, u.id),
      this.prisma.client.area.findMany({ where: { empresaId }, select: { id: true, nombre: true } }),
    ]);
    const enEquipo = new Set(equipo.empleadoIds);
    const resumen = (gente: EmpleadoCadena[]) => ({
      conCuenta: gente.filter((e) => e.usuarioId !== null && e.usuarioId !== u.id).length,
      sinCuenta: gente.filter((e) => e.usuarioId === null).map((e) => e.nombre),
    });
    const salida: GrupoOrganigrama[] = [];
    const miEquipo = ctx.empleados.filter((e) => enEquipo.has(e.id));
    if (miEquipo.length > 0) {
      salida.push({ tipo: 'equipo', etiqueta: 'Mi equipo', ...resumen(miEquipo) });
    }
    for (const a of areas.sort((x, y) => x.nombre.localeCompare(y.nombre))) {
      const gente = ctx.porArea.get(a.id) ?? [];
      if (gente.length === 0) continue;
      if (!gestion && !gente.some((e) => enEquipo.has(e.id))) continue;
      salida.push({ tipo: 'area', areaId: a.id, etiqueta: `Area ${a.nombre}`, ...resumen(gente) });
    }
    for (const c of ctx.catalogo) {
      const gente = ctx.empleados.filter((e) => clave(e.cargo ?? '') === clave(c.nombre));
      if (gente.length === 0) continue;
      if (!gestion && !gente.every((e) => enEquipo.has(e.id))) continue;
      salida.push({ tipo: 'cargo', cargo: c.nombre, etiqueta: `Cargo ${c.nombre}`, ...resumen(gente) });
    }
    if (gestion) {
      const todos = await this.prisma.client.usuario.count({ where: { empresaId, activo: true, id: { not: u.id } } });
      salida.push({
        tipo: 'empresa',
        etiqueta: 'Toda la empresa',
        conCuenta: todos,
        sinCuenta: ctx.empleados.filter((e) => e.usuarioId === null).map((e) => e.nombre),
      });
    }
    return salida;
  }

  /**
   * Expande grupos a usuarios (solo con cuenta), validando que el usuario
   * pueda invitar a cada uno. Devuelve tambien los nombres sin cuenta, para
   * avisar que a esos no les llega.
   */
  async expandirGrupos(
    empresaId: number,
    u: { id: number; permisos?: readonly string[] },
    grupos: GrupoRef[],
  ): Promise<{ usuarioIds: number[]; sinCuenta: string[]; etiquetas: GrupoRef[] }> {
    if (grupos.length === 0) return { usuarioIds: [], sinCuenta: [], etiquetas: [] };
    const permitidos = await this.gruposDe(empresaId, u);
    const ctx = await this.contextoCadena(empresaId);
    const equipo = await this.equipoDe(empresaId, u.id);
    const usuarioIds = new Set<number>();
    const sinCuenta = new Set<string>();
    const etiquetas: GrupoRef[] = [];
    const sumar = (gente: EmpleadoCadena[]) => {
      for (const e of gente) {
        if (e.usuarioId !== null) usuarioIds.add(e.usuarioId);
        else sinCuenta.add(e.nombre);
      }
    };
    for (const g of grupos) {
      const ok = permitidos.find(
        (p) =>
          p.tipo === g.tipo &&
          (g.tipo !== 'area' || p.areaId === g.areaId) &&
          (g.tipo !== 'cargo' || clave(p.cargo ?? '') === clave(g.cargo ?? '')),
      );
      if (!ok) throw new ForbiddenException(`No puedes invitar a ese grupo (${g.tipo})`);
      etiquetas.push({ ...g, cargo: ok.cargo, areaId: ok.areaId, etiqueta: ok.etiqueta });
      if (g.tipo === 'equipo') {
        sumar(ctx.empleados.filter((e) => equipo.empleadoIds.includes(e.id)));
      } else if (g.tipo === 'area') {
        sumar(ctx.porArea.get(g.areaId!) ?? []);
      } else if (g.tipo === 'cargo') {
        sumar(ctx.empleados.filter((e) => clave(e.cargo ?? '') === clave(ok.cargo ?? '')));
      } else {
        const todos = await this.prisma.client.usuario.findMany({
          where: { empresaId, activo: true },
          select: { id: true },
        });
        for (const x of todos) usuarioIds.add(x.id);
        for (const e of ctx.empleados) if (e.usuarioId === null) sinCuenta.add(e.nombre);
      }
    }
    usuarioIds.delete(u.id);
    return { usuarioIds: [...usuarioIds], sinCuenta: [...sinCuenta], etiquetas };
  }

  /** Texto corto para pantallas: "Maria Perez" + "Encargado de Almacen" / "Jefe de Comercial". */
  /** Con una sola persona arriba va tambien su foto (con varias, solo los nombres). */
  describirSuperior(s: SuperiorInmediato | null): { nombres: string; via: string; fotoUrl: string | null } | null {
    if (!s) return null;
    return { nombres: nombresDe(s.personas), via: etiquetaVia(s.via), fotoUrl: fotoDeUnico(s.personas) };
  }

  describirAprobador(a: Aprobador | null): { nombres: string; via: string; fotoUrl: string | null } | null {
    if (!a) return null;
    return { nombres: nombresDe(a.personas), via: a.etiqueta, fotoUrl: fotoDeUnico(a.personas) };
  }

  /**
   * El rol acompana al organigrama (ADR-024): quien tiene gente a cargo (aprueba
   * la etapa 1 de alguien o dirige un area) es Jefe de area; quien no, Trabajador.
   * RRHH y admin no cambian. Se corre despues de cualquier cambio en el
   * organigrama (jefes, cargos, areas de la gente, usuarios) y queda auditado.
   */
  /**
   * Cambia el cargo de una persona. El cargo lleva al area: si el catalogo lo
   * ubica en un area, la persona pasa ahi y queda con el nombre del catalogo.
   * Queda auditado; los roles los recalcula quien llama (sincronizarRoles),
   * una vez al final si cambia a varios. Con la integracion prendida, un
   * cargo que vino del ERP no se cambia aca: se cambia alla (ADR-052). La
   * integracion lo aplica con `desdeErp`.
   */
  async asignarCargo(
    empresaId: number,
    actorId: number | null,
    empleadoId: number,
    cargo: string | null,
    opciones: { desdeErp?: boolean } = {},
  ) {
    const db = this.prisma.client;
    const emp = await db.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: { id: true, nombre: true, areaId: true, ficha: { select: { cargo: true } }, erpVinculo: true },
    });
    if (!emp) throw new NotFoundException('Empleado no encontrado');
    if (!opciones.desdeErp && emp.erpVinculo?.erpEmpleado && emp.erpVinculo.camposErp.includes('cargo') && (await erpActivo(this.prisma, empresaId))) {
      throw new BadRequestException(
        `El cargo de ${emp.nombre} viene del ERP (${emp.erpVinculo.erpEmpleado}): se cambia alla y llega solo a la app`,
      );
    }
    const def = cargo ? (await this.cargos(empresaId)).find((c) => c.nombre.toLowerCase() === cargo.toLowerCase()) : undefined;
    const nombreCargo = cargo ? (def?.nombre ?? cargo) : null;
    const nuevaArea = def?.areaId ?? emp.areaId;
    // El mismo cargo en la misma area no es un cambio: no se escribe ni se audita.
    if (nombreCargo === (emp.ficha?.cargo ?? null) && nuevaArea === emp.areaId) {
      const area = nuevaArea !== null ? await db.area.findUnique({ where: { id: nuevaArea }, select: { id: true, nombre: true } }) : null;
      return { ok: true, cargo: nombreCargo, area, areaCambio: false };
    }
    await db.$transaction([
      db.empleadoFicha.upsert({
        where: { empleadoId },
        create: { empleadoId, cargo: nombreCargo, actualizadoPorId: actorId },
        update: { cargo: nombreCargo, actualizadoPorId: actorId },
      }),
      ...(nuevaArea !== emp.areaId ? [db.empleado.update({ where: { id: empleadoId }, data: { areaId: nuevaArea } })] : []),
    ]);
    await db.auditoria.create({
      data: {
        empresaId,
        usuarioId: actorId,
        accion: 'empleado.cargo',
        entidad: 'empleado',
        entidadId: String(empleadoId),
        antes: { cargo: emp.ficha?.cargo ?? null, areaId: emp.areaId },
        despues: { cargo: nombreCargo, areaId: nuevaArea, ...(opciones.desdeErp ? { origen: 'erp', erpEmpleado: emp.erpVinculo?.erpEmpleado } : {}) },
      },
    });
    const area = nuevaArea !== null ? await db.area.findUnique({ where: { id: nuevaArea }, select: { id: true, nombre: true } }) : null;
    return { ok: true, cargo: nombreCargo, area, areaCambio: nuevaArea !== emp.areaId };
  }

  /** De estas fichas, las que tienen el cargo del ERP (con la integracion prendida): no se cambian a mano. */
  async conCargoDelErp(empresaId: number, empleadoIds: number[]): Promise<string[]> {
    if (!empleadoIds.length || !(await erpActivo(this.prisma, empresaId))) return [];
    const v = await this.prisma.client.erpVinculo.findMany({
      where: { empresaId, empleadoId: { in: empleadoIds }, erpEmpleado: { not: null }, camposErp: { has: 'cargo' } },
      select: { empleado: { select: { nombre: true } } },
    });
    return v.map((x) => x.empleado.nombre);
  }

  /**
   * Quien queda de baja no entra a la app: se cierra su cuenta y sus sesiones
   * (ADR-104). El ultimo administrador activo no se cierra. Devuelve el correo
   * de la cuenta cerrada; al reactivar a la persona, se abre a mano en Usuarios.
   */
  async cerrarCuentaDeBaja(empresaId: number, empleadoId: number, actorId: number | null, motivo = 'empleado dado de baja'): Promise<string | null> {
    const db = this.prisma.client;
    const cuenta = await db.usuario.findFirst({
      where: { empresaId, empleadoId, activo: true },
      select: { id: true, rol: true, email: true },
    });
    if (!cuenta) return null;
    if (cuenta.rol === 'admin' && (await db.usuario.count({ where: { empresaId, rol: 'admin', activo: true } })) <= 1) return null;
    await db.usuario.update({ where: { id: cuenta.id }, data: { activo: false } });
    await db.sesion.deleteMany({ where: { usuarioId: cuenta.id } });
    await db.auditoria.create({
      data: {
        empresaId,
        usuarioId: actorId,
        accion: 'usuario.editar',
        entidad: 'usuario',
        entidadId: String(cuenta.id),
        antes: { activo: true },
        despues: { activo: false, motivo },
      },
    });
    return cuenta.email;
  }

  async sincronizarRoles(
    empresaId: number,
    /** Quien hizo el cambio; null = la actualizacion automatica desde el ERP (ADR-048). */
    actorId: number | null,
  ): Promise<Array<{ usuarioId: number; nombre: string; de: string; a: string }>> {
    const supervisores = await this.supervisores(empresaId);
    const usuarios = await this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true, rol: { in: ['trabajador', 'jefe_area'] } },
      select: { id: true, rol: true, nombreCompleto: true, email: true },
    });
    const cambios: Array<{ usuarioId: number; nombre: string; de: string; a: string }> = [];
    for (const u of usuarios) {
      const debe = supervisores.has(u.id);
      const nuevo = debe ? ('jefe_area' as const) : ('trabajador' as const);
      if (nuevo === u.rol) continue;
      await this.prisma.client.usuario.update({ where: { id: u.id }, data: { rol: nuevo } });
      await this.prisma.client.auditoria.create({
        data: {
          empresaId,
          usuarioId: actorId,
          accion: 'usuario.rol',
          entidad: 'usuario',
          entidadId: String(u.id),
          antes: { rol: u.rol },
          despues: {
            rol: nuevo,
            motivo: debe ? 'tiene gente a cargo en el organigrama' : 'ya no tiene gente a cargo en el organigrama',
          },
        },
      });
      cambios.push({ usuarioId: u.id, nombre: u.nombreCompleto?.trim() || u.email, de: u.rol, a: nuevo });
    }
    return cambios;
  }

  /** Quien esta arriba de cada area: el jefe del area madre mas cercana que tenga uno. */
  async superioresPorArea(empresaId: number): Promise<Map<number, JefeEfectivo | null>> {
    const mapa = await this.mapa(empresaId);
    return new Map(
      [...mapa.values()].map((a) => [a.id, a.padreId !== null ? resolver(mapa, a.padreId) : null]),
    );
  }

  /** Areas sin ningun jefe en su cadena: sus permisos arrancan en RRHH. */
  async sinJefeEfectivo(empresaId: number): Promise<number[]> {
    const efectivos = await this.efectivosPorArea(empresaId);
    return [...efectivos.entries()].filter(([, e]) => e === null).map(([id]) => id);
  }

  /** Ids del area y de todas las que cuelgan de ella (para impedir ciclos). */
  async descendientes(empresaId: number, areaId: number): Promise<number[]> {
    const mapa = await this.mapa(empresaId);
    const salida: number[] = [];
    const pendientes = [areaId];
    while (pendientes.length > 0) {
      const id = pendientes.pop()!;
      if (salida.includes(id)) continue;
      salida.push(id);
      for (const a of mapa.values()) if (a.padreId === id) pendientes.push(a.id);
    }
    return salida;
  }

  // ---------- alcance por jerarquia (agenda, anuncios) ----------

  /** El area y todas las que estan por encima, hasta la raiz. */
  async ancestros(empresaId: number, areaId: number | null): Promise<number[]> {
    if (areaId === null) return [];
    const mapa = await this.mapa(empresaId);
    const salida: number[] = [];
    let actual = mapa.get(areaId);
    while (actual && !salida.includes(actual.id)) {
      salida.push(actual.id);
      actual = actual.padreId !== null ? mapa.get(actual.padreId) : undefined;
    }
    return salida;
  }

  /**
   * Todo lo que un jefe tiene a cargo: las areas que dirige y todas las que
   * cuelgan de ellas, tengan o no jefe propio. Es el alcance para tareas,
   * anuncios y agenda: el jefe de Comercial llega a Ventas, Tienda y
   * Marketing; el gerente, a toda la empresa.
   */
  async subarbolDeJefe(empresaId: number, usuarioId: number): Promise<number[]> {
    const mapa = await this.mapa(empresaId);
    const hijasDe = new Map<number, number[]>();
    for (const a of mapa.values()) {
      if (a.padreId === null) continue;
      hijasDe.set(a.padreId, [...(hijasDe.get(a.padreId) ?? []), a.id]);
    }
    const salida = new Set<number>();
    const pendientes = [...mapa.values()]
      .filter((a) => a.jefes.some((j) => j.id === usuarioId))
      .map((a) => a.id);
    while (pendientes.length > 0) {
      const id = pendientes.pop()!;
      if (salida.has(id)) continue;
      salida.add(id);
      pendientes.push(...(hijasDe.get(id) ?? []));
    }
    return [...salida];
  }

  /**
   * Lo que una persona "ve": su propia area y las de arriba (un anuncio para
   * Comercial le llega a la gente de Ventas), mas todo lo que dirige.
   */
  async alcanceDe(empresaId: number, usuarioId: number): Promise<number[]> {
    const yo = await this.prisma.client.usuario.findUnique({
      where: { id: usuarioId },
      select: { empleado: { select: { areaId: true } } },
    });
    const [arriba, abajo] = await Promise.all([
      this.ancestros(empresaId, yo?.empleado?.areaId ?? null),
      this.subarbolDeJefe(empresaId, usuarioId),
    ]);
    return [...new Set([...arriba, ...abajo])];
  }

  // ---------- catalogo de cargos ----------

  /**
   * El catalogo de cargos agrupado como el organigrama: cada cargo pertenece
   * a un area y uno de ellos es su jefatura (el "Jefe de ..."). Las entradas
   * viejas eran solo el nombre: se leen como cargo sin area.
   */
  async cargos(empresaId: number): Promise<CargoDef[]> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: 'cargos' } },
    });
    const lista = (fila?.valor as { lista?: unknown } | null)?.lista;
    if (!Array.isArray(lista)) return [];
    return lista.flatMap((x): CargoDef[] => {
      if (typeof x === 'string') {
        return x.trim()
          ? [{ nombre: x.trim(), areaId: null, jefatura: false, reportaA: null, nivel: null, relacion: 'jerarquica', suplentes: [], vistoBuenoDe: null, avisarA: [] }]
          : [];
      }
      if (x && typeof x === 'object' && typeof (x as { nombre?: unknown }).nombre === 'string') {
        const c = x as {
          nombre: string;
          areaId?: unknown;
          jefatura?: unknown;
          reportaA?: unknown;
          nivel?: unknown;
          relacion?: unknown;
          suplentes?: unknown;
          vistoBuenoDe?: unknown;
          avisarA?: unknown;
          ultimaPalabra?: unknown;
        };
        if (!c.nombre.trim()) return [];
        return [
          {
            nombre: c.nombre.trim(),
            areaId: typeof c.areaId === 'number' ? c.areaId : null,
            jefatura: c.jefatura === true,
            reportaA: typeof c.reportaA === 'string' && c.reportaA.trim() ? c.reportaA.trim() : null,
            // En el v12 el Gerente General se guardaba como "gobierno"; en el v13
            // es el nivel 1 (Gobierno quedo para accionistas y directorio).
            nivel: c.nivel === 'gobierno' && c.jefatura === true ? 'gerencia' : nivelOrganizacional(c.nivel),
            relacion: esRelacionCargo(c.relacion) ? c.relacion : 'jerarquica',
            suplentes: Array.isArray(c.suplentes)
              ? c.suplentes.filter((n): n is number => typeof n === 'number')
              : [],
            vistoBuenoDe: typeof c.vistoBuenoDe === 'string' && c.vistoBuenoDe.trim() ? c.vistoBuenoDe.trim() : null,
            avisarA: Array.isArray(c.avisarA) ? c.avisarA.filter((n): n is string => typeof n === 'string' && !!n.trim()) : [],
            ultimaPalabra: c.ultimaPalabra === true,
          },
        ];
      }
      return [];
    });
  }

  /** Solo los nombres, para la ficha, la plantilla de importacion y los reportes. */
  async nombresDeCargos(empresaId: number): Promise<string[]> {
    return (await this.cargos(empresaId)).map((c) => c.nombre);
  }

  /** El catalogo con el nombre del area de cada cargo, para las pantallas. */
  async cargosDetalle(empresaId: number) {
    const [lista, areas, usuarios, origen] = await Promise.all([
      this.cargos(empresaId),
      this.prisma.client.area.findMany({ where: { empresaId }, select: { id: true, nombre: true } }),
      this.prisma.client.usuario.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombreCompleto: true, email: true },
      }),
      this.origenCargos(empresaId),
    ]);
    const nombre = new Map(areas.map((a) => [a.id, a.nombre]));
    const usuario = new Map(usuarios.map((u) => [u.id, u.nombreCompleto?.trim() || u.email]));
    return lista.map((c) => ({
      ...c,
      areaNombre: c.areaId !== null ? (nombre.get(c.areaId) ?? null) : null,
      suplentesNombres: c.suplentes.map((id) => usuario.get(id) ?? `usuario ${id}`),
      deErp: origen.erp,
      vistoBuenoDelErp: origen.vistoBueno,
    }));
  }

  /**
   * De donde sale el catalogo: la app, o el organigrama del ERP (ADR-131, fase
   * 2). Con el ERP, el nombre, el area, el superior, el nivel, la relacion y la
   * jefatura se cambian alla; en la app quedan los suplentes, el visto bueno y
   * a quien se avisa.
   */
  async origenCargos(empresaId: number): Promise<{ erp: boolean; version: string | null; vistoBueno: boolean }> {
    const fila = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: 'cargos' } } });
    const o = (fila?.valor as { origen?: { erp?: unknown; version?: unknown; vistoBueno?: unknown } } | null)?.origen;
    // Con la casilla del canal apagada (2026-11-27) el ERP ya no lo actualiza: se vuelve a editar en la app.
    const erp = o?.erp === true && (await canalPersonasActivo(this.prisma, empresaId));
    return { erp, version: typeof o?.version === 'string' ? o.version : null, vistoBueno: erp && o?.vistoBueno === true };
  }

  /**
   * Copia el catalogo del organigrama del ERP (ADR-131, fase 2). Las areas que
   * la app no tiene se crean con el nombre del ERP. Devuelve que cambio, o null
   * si nada (no se escribe ni se audita).
   */
  async catalogoDesdeErp(
    empresaId: number,
    organigrama: CargoDelOrganigrama[],
    version: string,
    actorId: number | null,
    /** El ERP publica los vinculos de visto bueno: el visto bueno tambien viene de alla. */
    vistoBuenoDelErp = false,
  ): Promise<{ agregados: string[]; quitados: string[]; cambiados: string[] } | null> {
    // Un organigrama vacio es un error del ERP, no «no hay cargos»: no se borra nada.
    if (!organigrama.length) return null;
    const sinTildes = (x: string) => x.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const db = this.prisma.client;
    const areas = await db.area.findMany({ where: { empresaId }, select: { id: true, nombre: true } });
    const areaPorNombre = new Map(areas.map((a) => [sinTildes(a.nombre), a.id]));
    for (const nombre of new Set(organigrama.map((c) => c.area).filter((a): a is string => !!a))) {
      if (areaPorNombre.has(sinTildes(nombre))) continue;
      const nueva = await db.area.create({ data: { empresaId, nombre }, select: { id: true } });
      areaPorNombre.set(sinTildes(nombre), nueva.id);
      this.log.log(`Area nueva desde el organigrama del ERP: ${nombre}`);
    }
    const [actual, origen] = await Promise.all([this.cargos(empresaId), this.origenCargos(empresaId)]);
    const deLaApp = new Map(actual.map((c) => [sinTildes(c.nombre), c]));
    const nueva: CargoDef[] = organigrama.map((c) => {
      const previo = deLaApp.get(sinTildes(c.nombre));
      return {
        nombre: c.nombre,
        areaId: c.area ? (areaPorNombre.get(sinTildes(c.area)) ?? null) : null,
        jefatura: c.jefatura,
        reportaA: c.reportaA,
        nivel: nivelOrganizacional(c.nivel),
        relacion: c.relacion,
        suplentes: previo?.suplentes ?? [],
        vistoBuenoDe: vistoBuenoDelErp ? c.vistoBuenoDe : (previo?.vistoBuenoDe ?? null),
        avisarA: previo?.avisarA ?? [],
        ultimaPalabra: c.ultimaPalabra,
      };
    });
    const firma = (c: CargoDef) => JSON.stringify([c.areaId, c.jefatura, c.reportaA, c.nivel, c.relacion, c.vistoBuenoDe, !!c.ultimaPalabra]);
    const antes = new Map(actual.map((c) => [c.nombre, c]));
    const despues = new Map(nueva.map((c) => [c.nombre, c]));
    const agregados = nueva.filter((c) => !antes.has(c.nombre)).map((c) => c.nombre);
    const quitados = actual.filter((c) => !despues.has(c.nombre)).map((c) => c.nombre);
    const cambiados = nueva.filter((c) => antes.has(c.nombre) && firma(antes.get(c.nombre)!) !== firma(c)).map((c) => c.nombre);
    const mismoOrden = actual.map((c) => c.nombre).join('|') === nueva.map((c) => c.nombre).join('|');
    if (!agregados.length && !quitados.length && !cambiados.length && mismoOrden && origen.erp && origen.version === version && origen.vistoBueno === vistoBuenoDelErp) return null;
    await this.guardarCargos(empresaId, nueva, { desdeErp: { version, vistoBueno: vistoBuenoDelErp } });
    await db.auditoria.create({
      data: {
        empresaId,
        usuarioId: actorId,
        accion: 'cargos.desde_erp',
        entidad: 'ajuste',
        entidadId: 'cargos',
        despues: { version, agregados, quitados, cambiados },
      },
    });
    return { agregados, quitados, cambiados };
  }

  async guardarCargos(
    empresaId: number,
    lista: Array<
      | string
      | {
          nombre: string;
          areaId?: number | null;
          jefatura?: boolean;
          reportaA?: string | null;
          nivel?: string | null;
          relacion?: string | null;
          suplentes?: number[] | null;
          vistoBuenoDe?: string | null;
          avisarA?: string[] | null;
          ultimaPalabra?: boolean;
        }
    >,
    opciones: { desdeErp?: { version: string; vistoBueno: boolean } } = {},
  ): Promise<CargoDef[]> {
    const origen = opciones.desdeErp ? { erp: true, ...opciones.desdeErp } : await this.origenCargos(empresaId);
    if (!opciones.desdeErp && origen.erp) {
      // Con el catalogo del ERP, desde la app solo se cambia lo que es de la app:
      // suplentes, visto bueno y a quien se avisa. Lo demas queda como vino del ERP.
      const pedidos = new Map(
        lista.map((x) => (typeof x === 'string' ? { nombre: x } : x)).map((c) => [clave(c.nombre), c]),
      );
      lista = (await this.cargos(empresaId)).map((c) => {
        const p = pedidos.get(clave(c.nombre));
        return p && typeof p === 'object'
          ? {
              ...c,
              suplentes: p.suplentes ?? c.suplentes,
              vistoBuenoDe: !origen.vistoBueno && p.vistoBuenoDe !== undefined ? p.vistoBuenoDe : c.vistoBuenoDe,
              avisarA: p.avisarA ?? c.avisarA,
            }
          : c;
      });
    }
    const [filasAreas, filasUsuarios] = await Promise.all([
      this.prisma.client.area.findMany({ where: { empresaId }, select: { id: true } }),
      this.prisma.client.usuario.findMany({ where: { empresaId, activo: true }, select: { id: true } }),
    ]);
    const areas = new Set(filasAreas.map((a) => a.id));
    const usuariosActivos = new Set(filasUsuarios.map((u) => u.id));
    // Sin duplicados ni vacios, respetando el orden en que se cargaron.
    const vistos = new Set<string>();
    const limpia: CargoDef[] = [];
    for (const x of lista) {
      const c = typeof x === 'string' ? { nombre: x } : x;
      const nombre = c.nombre.trim();
      if (!nombre || vistos.has(nombre.toLowerCase())) continue;
      vistos.add(nombre.toLowerCase());
      // Un area que ya no existe deja el cargo sin area; no rompe el catalogo.
      const areaId = typeof c.areaId === 'number' && areas.has(c.areaId) ? c.areaId : null;
      limpia.push({
        nombre,
        areaId,
        jefatura: c.jefatura === true && areaId !== null,
        reportaA: typeof c.reportaA === 'string' && c.reportaA.trim() ? c.reportaA.trim() : null,
        nivel: nivelOrganizacional(c.nivel),
        relacion: esRelacionCargo(c.relacion) ? c.relacion : 'jerarquica',
        // Un suplente es un usuario activo de la empresa; los demas se descartan.
        suplentes: [...new Set((c.suplentes ?? []).filter((id) => usuariosActivos.has(id)))],
        vistoBuenoDe: typeof c.vistoBuenoDe === 'string' && c.vistoBuenoDe.trim() ? c.vistoBuenoDe.trim() : null,
        avisarA: (c.avisarA ?? []).map((n) => n.trim()).filter(Boolean),
        ultimaPalabra: c.ultimaPalabra === true,
      });
    }
    // "Reporta a" apunta a un cargo del catalogo (con su nombre canonico), nunca
    // a si mismo, y sin ciclos: si A → B → A, el ultimo eslabon se corta.
    const porClave = new Map(limpia.map((c) => [clave(c.nombre), c]));
    for (const c of limpia) {
      const padre = c.reportaA ? porClave.get(clave(c.reportaA)) : undefined;
      c.reportaA = padre && padre !== c ? padre.nombre : null;
      // El visto bueno lo da otro cargo del catalogo, nunca el mismo (ADR-097).
      const vb = c.vistoBuenoDe ? porClave.get(clave(c.vistoBuenoDe)) : undefined;
      c.vistoBuenoDe = vb && vb !== c ? vb.nombre : null;
      // A quien se avisa: otros cargos del catalogo, sin repetir (ADR-099).
      c.avisarA = [
        ...new Set(
          c.avisarA
            .map((n) => porClave.get(clave(n)))
            .filter((x): x is CargoDef => !!x && x !== c)
            .map((x) => x.nombre),
        ),
      ];
    }
    for (const c of limpia) {
      // Solo se corta el eslabon que vuelve a este cargo: A → B → A deja A → nada, B → A.
      const vistos = new Set<CargoDef>();
      let actual = c.reportaA ? porClave.get(clave(c.reportaA)) : undefined;
      while (actual && actual !== c && !vistos.has(actual)) {
        vistos.add(actual);
        actual = actual.reportaA ? porClave.get(clave(actual.reportaA)) : undefined;
      }
      if (actual === c) c.reportaA = null;
    }
    const valor = JSON.parse(JSON.stringify({ lista: limpia, ...(origen.erp ? { origen } : {}) }));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: 'cargos' } },
      create: { empresaId, clave: 'cargos', valor },
      update: { valor },
    });
    return limpia;
  }
}

/** Sube por la jerarquia hasta encontrar jefes; corta si hay un ciclo. */
function resolver(mapa: Map<number, AreaConJefes>, areaId: number): JefeEfectivo | null {
  const vistos = new Set<number>();
  let actual = mapa.get(areaId);
  let heredado = false;
  while (actual && !vistos.has(actual.id)) {
    vistos.add(actual.id);
    if (actual.jefes.length > 0) {
      return { areaId: actual.id, nombre: actual.nombre, jefes: actual.jefes, heredado };
    }
    actual = actual.padreId !== null ? mapa.get(actual.padreId) : undefined;
    heredado = true;
  }
  return null;
}
