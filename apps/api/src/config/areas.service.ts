import { Injectable } from '@nestjs/common';
import {
  esNivelOrganizacional,
  esRelacionCargo,
  type NivelOrganizacional,
  type RelacionCargo,
} from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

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
}

export interface PersonaCadena {
  nombre: string;
  usuarioId: number | null;
  empleadoId: number | null;
  cargo: string | null;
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

interface EmpleadoCadena {
  id: number;
  nombre: string;
  areaId: number | null;
  cargo: string | null;
  usuarioId: number | null;
}

interface CtxCadena {
  porClave: Map<string, CargoDef>;
  mapa: Map<number, AreaConJefes>;
  empleados: EmpleadoCadena[];
  porArea: Map<number, EmpleadoCadena[]>;
  porUsuario: Map<number, EmpleadoCadena>;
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
    const [catalogo, mapa, filas] = await Promise.all([
      this.cargos(empresaId),
      this.mapa(empresaId),
      this.prisma.client.empleado.findMany({
        where: { empresaId, activo: true },
        select: {
          id: true,
          nombre: true,
          areaId: true,
          ficha: { select: { cargo: true } },
          usuario: { select: { id: true } },
        },
      }),
    ]);
    const empleados: EmpleadoCadena[] = filas.map((e) => ({
      id: e.id,
      nombre: e.nombre,
      areaId: e.areaId,
      cargo: e.ficha?.cargo?.trim() || null,
      usuarioId: e.usuario?.id ?? null,
    }));
    const porArea = new Map<number, EmpleadoCadena[]>();
    for (const e of empleados) {
      if (e.areaId === null) continue;
      porArea.set(e.areaId, [...(porArea.get(e.areaId) ?? []), e]);
    }
    return {
      porClave: new Map(catalogo.map((c) => [clave(c.nombre), c])),
      mapa,
      empleados,
      porArea,
      porUsuario: new Map(empleados.filter((e) => e.usuarioId !== null).map((e) => [e.usuarioId!, e])),
    };
  }

  /**
   * Los escalones que hay arriba de una persona, en orden: quien ocupa cada
   * cargo de arriba en su misma area (si uno esta vacante, el siguiente),
   * despues el jefe nombrado del area y, subiendo, el de cada area madre.
   * Staff y asesoria externa no mandan. Cada escalon dice por donde llega.
   */
  private escalonesDe(ctx: CtxCadena, e: EmpleadoCadena): Escalon[] {
    const salida: Escalon[] = [];
    const persona = (x: EmpleadoCadena): PersonaCadena => ({
      nombre: x.nombre,
      usuarioId: x.usuarioId,
      empleadoId: x.id,
      cargo: x.cargo,
    });
    const jefeComoPersona = (j: JefeInfo): PersonaCadena => {
      const x = ctx.porUsuario.get(j.id);
      return {
        nombre: j.nombreCompleto?.trim() || j.email,
        usuarioId: j.id,
        empleadoId: x?.id ?? null,
        cargo: x?.cargo ?? null,
      };
    };
    // 1) La cadena de cargos. El cargo de arriba puede ser de otra area (el Jefe
    //    Comercial reporta al Gerente General): se busca a quien lo ocupa en
    //    toda la empresa, prefiriendo a los de la misma area si hay varios.
    let c = e.cargo ? ctx.porClave.get(clave(e.cargo)) : undefined;
    const vistos = new Set<string>();
    while (c && c.reportaA && !vistos.has(clave(c.nombre))) {
      vistos.add(clave(c.nombre));
      const padre = ctx.porClave.get(clave(c.reportaA));
      if (!padre) break;
      if (padre.relacion === 'jerarquica') {
        const todos = ctx.empleados.filter((x) => x.id !== e.id && clave(x.cargo ?? '') === clave(padre.nombre));
        const mismos = todos.filter((x) => x.areaId === e.areaId);
        const titulares = mismos.length > 0 ? mismos : todos;
        if (titulares.length > 0) {
          salida.push({ personas: titulares.map(persona), via: { tipo: 'cargo', nombre: padre.nombre }, areaId: titulares[0]!.areaId });
        }
      }
      c = padre;
    }
    // 2) El jefe nombrado del area (respaldo); 3) el de cada area de arriba.
    if (e.areaId === null) return salida;
    const area = ctx.mapa.get(e.areaId);
    if (!area) return salida;
    const propios = area.jefes.filter((j) => j.id !== e.usuarioId);
    if (propios.length > 0) {
      salida.push({ personas: propios.map(jefeComoPersona), via: { tipo: 'area', nombre: area.nombre }, areaId: area.id });
    }
    const vistosA = new Set<number>([area.id]);
    let actual = area.padreId !== null ? ctx.mapa.get(area.padreId) : undefined;
    while (actual && !vistosA.has(actual.id)) {
      vistosA.add(actual.id);
      const js = actual.jefes.filter((j) => j.id !== e.usuarioId);
      if (js.length > 0) {
        salida.push({ personas: js.map(jefeComoPersona), via: { tipo: 'superior', nombre: actual.nombre }, areaId: actual.id });
      }
      actual = actual.padreId !== null ? ctx.mapa.get(actual.padreId) : undefined;
    }
    return salida;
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
        this.escalonesDe(ctx, e)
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
      for (const id of this.aprobadorEn(this.escalonesDe(ctx, e), e.usuarioId)?.usuarioIds ?? []) salida.add(id);
    }
    for (const a of ctx.mapa.values()) for (const j of a.jefes) salida.add(j.id);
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
   * tienen en algun escalon de su cadena (directos e indirectos), mas la
   * gente de las areas que dirige como jefe nombrado (respaldo). Es el
   * alcance de tareas, agenda y anuncios (ADR-024).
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
      if (this.escalonesDe(ctx, e).some((esc) => esc.personas.some((p) => p.usuarioId === usuarioId))) sumar(e);
    }
    for (const areaId of await this.subarbolDeJefe(empresaId, usuarioId)) {
      areaIds.add(areaId);
      for (const e of ctx.porArea.get(areaId) ?? []) if (e.usuarioId !== usuarioId) sumar(e);
    }
    return { empleadoIds: [...empleadoIds], usuarioIds: [...usuarioIds], areaIds: [...areaIds] };
  }

  /** Texto corto para pantallas: "Maria Perez" + "Encargado de Almacen" / "Jefe de Comercial". */
  describirSuperior(s: SuperiorInmediato | null): { nombres: string; via: string } | null {
    if (!s) return null;
    return { nombres: s.personas.map((p) => p.nombre).join(', '), via: etiquetaVia(s.via) };
  }

  describirAprobador(a: Aprobador | null): { nombres: string; via: string } | null {
    if (!a) return null;
    return { nombres: a.personas.map((p) => p.nombre).join(', '), via: a.etiqueta };
  }

  /**
   * El rol acompana al organigrama (ADR-024): quien tiene gente a cargo (aprueba
   * la etapa 1 de alguien o dirige un area) es Jefe de area; quien no, Trabajador.
   * RRHH y admin no cambian. Se corre despues de cualquier cambio en el
   * organigrama (jefes, cargos, areas de la gente, usuarios) y queda auditado.
   */
  async sincronizarRoles(
    empresaId: number,
    actorId: number,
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
          ? [{ nombre: x.trim(), areaId: null, jefatura: false, reportaA: null, nivel: null, relacion: 'jerarquica' }]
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
        };
        if (!c.nombre.trim()) return [];
        return [
          {
            nombre: c.nombre.trim(),
            areaId: typeof c.areaId === 'number' ? c.areaId : null,
            jefatura: c.jefatura === true,
            reportaA: typeof c.reportaA === 'string' && c.reportaA.trim() ? c.reportaA.trim() : null,
            nivel: esNivelOrganizacional(c.nivel) ? c.nivel : null,
            relacion: esRelacionCargo(c.relacion) ? c.relacion : 'jerarquica',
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
    const [lista, areas] = await Promise.all([
      this.cargos(empresaId),
      this.prisma.client.area.findMany({ where: { empresaId }, select: { id: true, nombre: true } }),
    ]);
    const nombre = new Map(areas.map((a) => [a.id, a.nombre]));
    return lista.map((c) => ({
      ...c,
      areaNombre: c.areaId !== null ? (nombre.get(c.areaId) ?? null) : null,
    }));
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
        }
    >,
  ): Promise<CargoDef[]> {
    const areas = new Set(
      (await this.prisma.client.area.findMany({ where: { empresaId }, select: { id: true } })).map(
        (a) => a.id,
      ),
    );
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
        nivel: esNivelOrganizacional(c.nivel) ? c.nivel : null,
        relacion: esRelacionCargo(c.relacion) ? c.relacion : 'jerarquica',
      });
    }
    // "Reporta a" apunta a un cargo del catalogo (con su nombre canonico), nunca
    // a si mismo, y sin ciclos: si A → B → A, el ultimo eslabon se corta.
    const porClave = new Map(limpia.map((c) => [clave(c.nombre), c]));
    for (const c of limpia) {
      const padre = c.reportaA ? porClave.get(clave(c.reportaA)) : undefined;
      c.reportaA = padre && padre !== c ? padre.nombre : null;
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
    const valor = JSON.parse(JSON.stringify({ lista: limpia }));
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
