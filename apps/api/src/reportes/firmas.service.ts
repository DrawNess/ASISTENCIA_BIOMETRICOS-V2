import { Injectable } from '@nestjs/common';
import { tiene, type UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';

/** Una hoja para firmar: quien la imprime y a quienes hace firmar (ADR-133). */
export interface HojaFirma {
  /** 'suc-3', 'jefe-27' o 'sin-jefe': lo que viaja en el enlace de impresion. */
  clave: string;
  tipo: 'sucursal' | 'jefe' | 'sin_jefe';
  titulo: string;
  /** Quien la imprime y firma como responsable; null = RR.HH. */
  responsable: { usuarioId: number; nombre: string } | null;
  /** Como firma el responsable al pie de la hoja. */
  firmaComo: string;
  empleadoIds: number[];
}

interface PersonaHoja {
  id: number;
  sucursalId: number | null;
}

/**
 * Reparte a cada persona activa en una sola hoja (ADR-133), para que nadie firme dos veces:
 * - si su sucursal tiene responsable, en la hoja de la sucursal (Yhessir, Cochabamba);
 * - si no (LPZ), en la de su jefe directo del organigrama: el primero que le aprueba los permisos;
 * - sin jefe directo, en la hoja de RR.HH.
 */
export function repartirHojas(
  personas: PersonaHoja[],
  sucursales: Array<{ id: number; nombre: string; responsable: { usuarioId: number; nombre: string } | null }>,
  jefeDirecto: (empleadoId: number) => { usuarioId: number; nombre: string } | null,
): HojaFirma[] {
  const hojas = new Map<string, HojaFirma>();
  const sumar = (clave: string, nueva: () => Omit<HojaFirma, 'empleadoIds'>, empleadoId: number) => {
    const h = hojas.get(clave) ?? { ...nueva(), empleadoIds: [] };
    h.empleadoIds.push(empleadoId);
    hojas.set(clave, h);
  };
  const conResponsable = new Map(sucursales.filter((s) => s.responsable).map((s) => [s.id, s]));
  for (const p of personas) {
    const suc = p.sucursalId !== null ? conResponsable.get(p.sucursalId) : undefined;
    if (suc) {
      sumar(`suc-${suc.id}`, () => ({ clave: `suc-${suc.id}`, tipo: 'sucursal', titulo: `Sucursal ${nombreBonito(suc.nombre)}`, responsable: suc.responsable, firmaComo: 'Responsable de la sucursal' }), p.id);
      continue;
    }
    const jefe = jefeDirecto(p.id);
    if (jefe) {
      sumar(`jefe-${jefe.usuarioId}`, () => ({ clave: `jefe-${jefe.usuarioId}`, tipo: 'jefe', titulo: `Equipo de ${jefe.nombre}`, responsable: jefe, firmaComo: 'Jefe directo' }), p.id);
      continue;
    }
    sumar('sin-jefe', () => ({ clave: 'sin-jefe', tipo: 'sin_jefe', titulo: 'Sin jefe directo', responsable: null, firmaComo: 'Jefe directo' }), p.id);
  }
  const orden = { sucursal: 0, jefe: 1, sin_jefe: 2 } as const;
  return [...hojas.values()].sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.titulo.localeCompare(b.titulo, 'es'));
}

/** 'SANTA-CRUZ' → 'Santa Cruz'; 'SATELITE-El_ALTO' → 'Satelite El Alto'. Las palabras ya escritas bien quedan igual. */
export function nombreBonito(n: string): string {
  return n
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((p) => (p.length > 1 && p === p.toUpperCase() ? p[0] + p.slice(1).toLowerCase() : p))
    .join(' ');
}

@Injectable()
export class FirmasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
  ) {}

  /** Todas las hojas de la empresa, cada persona activa en una sola. */
  async hojas(empresaId: number): Promise<HojaFirma[]> {
    const [personas, sucursales, jefes, usuarios] = await Promise.all([
      this.prisma.client.empleado.findMany({ where: { empresaId, activo: true }, select: { id: true, sucursalId: true } }),
      this.prisma.client.sucursal.findMany({
        where: { empresaId },
        select: { id: true, nombre: true, firmaUsuario: { select: { id: true, activo: true, nombreCompleto: true, email: true, empleado: { select: { nombre: true } } } } },
      }),
      this.areas.jefesDirectosPorEmpleado(empresaId),
      this.prisma.client.usuario.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombreCompleto: true, email: true, empleado: { select: { nombre: true } } },
      }),
    ]);
    const nombreDe = (u: { nombreCompleto: string | null; email: string; empleado: { nombre: string } | null }) =>
      u.empleado?.nombre ?? u.nombreCompleto?.trim() ?? u.email;
    const porId = new Map(usuarios.map((u) => [u.id, nombreDe(u)]));
    return repartirHojas(
      personas,
      sucursales.map((s) => ({
        id: s.id,
        nombre: s.nombre,
        responsable: s.firmaUsuario?.activo ? { usuarioId: s.firmaUsuario.id, nombre: nombreDe(s.firmaUsuario) } : null,
      })),
      (empleadoId) => {
        const id = jefes.get(empleadoId)?.find((x) => porId.has(x));
        return id !== undefined ? { usuarioId: id, nombre: porId.get(id)! } : null;
      },
    );
  }

  /** Nombre y cargo de las personas de las hojas, para la lista de cada una. */
  async personas(empresaId: number, ids: number[]): Promise<Array<{ empleadoId: number; nombre: string; cargo: string | null }>> {
    const filas = await this.prisma.client.empleado.findMany({
      where: { empresaId, id: { in: ids } },
      select: { id: true, nombre: true, ficha: { select: { cargo: true } } },
    });
    return filas.map((e) => ({ empleadoId: e.id, nombre: e.nombre, cargo: e.ficha?.cargo?.trim() || null }));
  }

  /** Las hojas que imprime quien pregunta: las suyas; RR.HH. (reportes.ver), todas. */
  async deUsuario(u: UsuarioSesion): Promise<HojaFirma[]> {
    const todas = await this.hojas(u.empresaId);
    return tiene(u, 'reportes.ver') ? todas : todas.filter((h) => h.responsable?.usuarioId === u.id);
  }
}
