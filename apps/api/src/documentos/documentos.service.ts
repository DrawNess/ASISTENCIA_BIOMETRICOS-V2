import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import type { CategoriaDocumento, Prisma, RolUsuario } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { documentosDesdeErp, exigirDocumentosEnLaApp, leerCopiaAjustes } from '../integraciones/ajustes-copia';

export interface DocumentoInput {
  titulo: string;
  descripcion?: string | null;
  categoria: CategoriaDocumento;
  /** Archivo nuevo (al crear es obligatorio; al editar, opcional). */
  archivo?: { nombre: string; mime: string; base64: string } | null;
  paraRoles?: RolUsuario[];
  paraCargos?: string[];
  paraAreas?: number[];
  orden?: number;
  archivado?: boolean;
}

const MAX_BYTES = 10 * 1024 * 1024;
const MIMES = new Set(['application/pdf']);

const SIN_DATOS = {
  id: true,
  titulo: true,
  descripcion: true,
  categoria: true,
  nombreArchivo: true,
  mime: true,
  tamano: true,
  paraRoles: true,
  paraCargos: true,
  paraAreas: true,
  paraUnidades: true,
  orden: true,
  archivado: true,
  erpId: true,
  codigo: true,
  version: true,
  emitido: true,
  creado: true,
  actualizado: true,
  creadoPor: { select: { id: true, nombreCompleto: true, email: true } },
} satisfies Prisma.DocumentoSelect;

/**
 * Biblioteca de la empresa (ADR-030): manuales, politicas y formularios en
 * PDF con audiencia por rol, cargo o area. Se ven y descargan desde el
 * Inicio ("Recursos de interes"); los administra quien tiene el permiso.
 *
 * Con los ajustes en el ERP (ADR-117) la biblioteca es la que publica el ERP:
 * se ven sus documentos (los copia ErpDocumentosService) y aca no se sube ni
 * se edita nada. Los que se habian subido en la app quedan guardados, sin mostrarse.
 */
@Injectable()
export class DocumentosService {
  constructor(private readonly prisma: PrismaService) {}

  /** De donde sale la biblioteca: `erpId` no nulo (los del ERP) o nulo (los subidos en la app). */
  private async origen(empresaId: number): Promise<{ delErp: boolean; where: Prisma.DocumentoWhereInput }> {
    const delErp = await documentosDesdeErp(this.prisma, empresaId);
    return { delErp, where: delErp ? { erpId: { not: null } } : { erpId: null } };
  }

  /** Para la pantalla de Configuracion: si la biblioteca se administra aca o en el ERP. */
  async origenVista(empresaId: number) {
    const { delErp } = await this.origen(empresaId);
    if (!delErp) return { delErp: false as const };
    const estado = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: 'integracion.erpnext.ajustes.estado' } } });
    const docs = (estado?.valor as { documentos?: { pendientes?: string[] } } | undefined)?.documentos;
    return { delErp: true as const, pendientes: docs?.pendientes ?? [] };
  }

  /** Los documentos que me tocan: sin archivar y cuya audiencia me incluye. */
  async mios(u: UsuarioSesion) {
    const { where } = await this.origen(u.empresaId);
    const [docs, yo] = await Promise.all([
      this.prisma.client.documento.findMany({
        where: { empresaId: u.empresaId, archivado: false, ...where },
        select: SIN_DATOS,
        orderBy: [{ orden: 'asc' }, { titulo: 'asc' }],
      }),
      this.perfilDe(u),
    ]);
    return docs.filter((d) => this.meToca(d, u, yo));
  }

  /** Todo, para administrar (incluye archivados). */
  async todos(u: UsuarioSesion) {
    const { where } = await this.origen(u.empresaId);
    return this.prisma.client.documento.findMany({
      where: { empresaId: u.empresaId, ...where },
      select: SIN_DATOS,
      orderBy: [{ archivado: 'asc' }, { orden: 'asc' }, { titulo: 'asc' }],
    });
  }

  /** El PDF, si me toca (o si administro). */
  async archivo(u: UsuarioSesion, id: number) {
    const { where } = await this.origen(u.empresaId);
    const doc = await this.prisma.client.documento.findFirst({
      where: { id, empresaId: u.empresaId, ...where },
      select: { ...SIN_DATOS, datos: true },
    });
    if (!doc) throw new NotFoundException('Documento no encontrado');
    if (!tiene(u, 'documentos.gestionar')) {
      if (doc.archivado || !this.meToca(doc, u, await this.perfilDe(u))) {
        throw new ForbiddenException('Este documento no es para ti');
      }
    }
    return doc;
  }

  async crear(u: UsuarioSesion, input: DocumentoInput) {
    await exigirDocumentosEnLaApp(this.prisma, u.empresaId);
    if (!input.archivo) throw new BadRequestException('Falta el archivo PDF');
    const archivo = decodificar(input.archivo);
    const doc = await this.prisma.client.documento.create({
      data: {
        empresaId: u.empresaId,
        titulo: input.titulo,
        descripcion: input.descripcion ?? null,
        categoria: input.categoria,
        nombreArchivo: archivo.nombre,
        mime: archivo.mime,
        tamano: archivo.datos.length,
        datos: archivo.datos,
        paraRoles: input.paraRoles ?? [],
        paraCargos: (input.paraCargos ?? []).map((c) => c.trim()).filter(Boolean),
        paraAreas: input.paraAreas ?? [],
        orden: input.orden ?? 0,
        creadoPorId: u.id,
      },
      select: SIN_DATOS,
    });
    await this.auditar(u, 'documento.crear', doc.id, null, resumen(doc));
    return doc;
  }

  async editar(u: UsuarioSesion, id: number, input: Partial<DocumentoInput>) {
    await exigirDocumentosEnLaApp(this.prisma, u.empresaId);
    const previo = await this.prisma.client.documento.findFirst({
      // Los copiados del ERP no se editan aca aunque la casilla se apague: se cambian en el ERP.
      where: { id, empresaId: u.empresaId, erpId: null },
      select: SIN_DATOS,
    });
    if (!previo) throw new NotFoundException('Documento no encontrado');
    const data: Prisma.DocumentoUpdateInput = {};
    if (input.titulo !== undefined) data.titulo = input.titulo;
    if (input.descripcion !== undefined) data.descripcion = input.descripcion;
    if (input.categoria !== undefined) data.categoria = input.categoria;
    if (input.paraRoles !== undefined) data.paraRoles = input.paraRoles;
    if (input.paraCargos !== undefined) data.paraCargos = input.paraCargos.map((c) => c.trim()).filter(Boolean);
    if (input.paraAreas !== undefined) data.paraAreas = input.paraAreas;
    if (input.orden !== undefined) data.orden = input.orden;
    if (input.archivado !== undefined) data.archivado = input.archivado;
    if (input.archivo) {
      const archivo = decodificar(input.archivo);
      data.nombreArchivo = archivo.nombre;
      data.mime = archivo.mime;
      data.tamano = archivo.datos.length;
      data.datos = archivo.datos;
    }
    const doc = await this.prisma.client.documento.update({ where: { id }, data, select: SIN_DATOS });
    await this.auditar(u, input.archivado === true ? 'documento.archivar' : 'documento.editar', id, resumen(previo), resumen(doc));
    return doc;
  }

  // ---------- helpers ----------

  /** Rol, cargo, area y unidad de quien mira, para cruzar con la audiencia. */
  private async perfilDe(u: UsuarioSesion): Promise<{ cargo: string | null; areaId: number | null; unidad: string | null }> {
    if (!u.empleadoId) return { cargo: null, areaId: null, unidad: null };
    const [e, vinculo, copia] = await Promise.all([
      this.prisma.client.empleado.findUnique({
        where: { id: u.empleadoId },
        select: { areaId: true, ficha: { select: { cargo: true } } },
      }),
      this.prisma.client.erpVinculo.findUnique({ where: { empleadoId: u.empleadoId }, select: { erpEmpleado: true } }),
      leerCopiaAjustes(this.prisma, u.empresaId),
    ]);
    // La unidad (almacen del ERP) solo la conoce la copia de los ajustes del ERP.
    const unidad = vinculo?.erpEmpleado ? (copia?.ajustes.personas.find((p) => p.empleado === vinculo.erpEmpleado)?.unidad ?? null) : null;
    return { cargo: e?.ficha?.cargo?.trim() || null, areaId: e?.areaId ?? null, unidad };
  }

  private meToca(
    d: { paraRoles: RolUsuario[]; paraCargos: string[]; paraAreas: number[]; paraUnidades: string[] },
    u: UsuarioSesion,
    yo: { cargo: string | null; areaId: number | null; unidad: string | null },
  ): boolean {
    if (d.paraRoles.length > 0 && !d.paraRoles.includes(u.rol as RolUsuario)) return false;
    if (d.paraCargos.length > 0 && !(yo.cargo && d.paraCargos.some((c) => c.toLowerCase() === yo.cargo!.toLowerCase()))) return false;
    if (d.paraAreas.length > 0 && !(yo.areaId !== null && d.paraAreas.includes(yo.areaId))) return false;
    if (d.paraUnidades.length > 0 && !(yo.unidad !== null && d.paraUnidades.includes(yo.unidad))) return false;
    return true;
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'documento',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}

function decodificar(a: { nombre: string; mime: string; base64: string }): { nombre: string; mime: string; datos: Buffer } {
  if (!MIMES.has(a.mime)) throw new BadRequestException('Solo se aceptan archivos PDF');
  const datos = Buffer.from(a.base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
  if (datos.length === 0) throw new BadRequestException('El archivo esta vacio');
  if (datos.length > MAX_BYTES) throw new BadRequestException('El PDF no puede pasar de 10 MB');
  if (datos.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('El archivo no es un PDF valido');
  const nombre = a.nombre.replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'documento.pdf';
  return { nombre: nombre.toLowerCase().endsWith('.pdf') ? nombre : `${nombre}.pdf`, mime: 'application/pdf', datos };
}

function resumen(d: { titulo: string; categoria: string; nombreArchivo: string; tamano: number; paraRoles: unknown; paraCargos: unknown; paraAreas: unknown; archivado: boolean }) {
  return { titulo: d.titulo, categoria: d.categoria, archivo: d.nombreArchivo, tamano: d.tamano, paraRoles: d.paraRoles, paraCargos: d.paraCargos, paraAreas: d.paraAreas, archivado: d.archivado };
}
