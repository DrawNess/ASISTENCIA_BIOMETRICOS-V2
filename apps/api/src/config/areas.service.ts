import { Injectable } from '@nestjs/common';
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
}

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
        return x.trim() ? [{ nombre: x.trim(), areaId: null, jefatura: false }] : [];
      }
      if (x && typeof x === 'object' && typeof (x as { nombre?: unknown }).nombre === 'string') {
        const c = x as { nombre: string; areaId?: unknown; jefatura?: unknown };
        if (!c.nombre.trim()) return [];
        return [
          {
            nombre: c.nombre.trim(),
            areaId: typeof c.areaId === 'number' ? c.areaId : null,
            jefatura: c.jefatura === true,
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
    lista: Array<string | { nombre: string; areaId?: number | null; jefatura?: boolean }>,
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
      limpia.push({ nombre, areaId, jefatura: c.jefatura === true && areaId !== null });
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
