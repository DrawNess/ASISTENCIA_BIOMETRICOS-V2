import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { CATEGORIAS_LEGAJO, estadoVencimiento, horaParaErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';

const MAX_BYTES = 10 * 1024 * 1024;
const MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

export interface DocumentoInput {
  categoria: string;
  titulo: string;
  nota?: string | null;
  fecha?: string | null;
  vence?: string | null;
  archivo: { nombre: string; mime: string; base64: string };
}

export interface CambioDocumento {
  categoria?: string;
  titulo?: string;
  nota?: string | null;
  fecha?: string | null;
  vence?: string | null;
  archivado?: boolean;
}

/**
 * Legajo digital (ADR-054): los documentos de cada persona. RRHH los sube,
 * los ordena y los archiva (no se borran); quien ve el kardex y la propia
 * persona los ven. Todo queda en auditoria.
 */
@Injectable()
export class LegajoService {
  constructor(private readonly prisma: PrismaService) {}

  private puedeVer(u: UsuarioSesion, empleadoId: number): boolean {
    return tiene(u, 'fichas.gestionar') || tiene(u, 'kardex.ver') || u.empleadoId === empleadoId;
  }

  private exigirGestor(u: UsuarioSesion): void {
    if (!tiene(u, 'fichas.gestionar')) throw new ForbiddenException('Solo RRHH sube y ordena el legajo');
  }

  private async empleado(u: UsuarioSesion, empleadoId: number) {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true, empresa: { select: { timezone: true } } },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    return e;
  }

  /** Los documentos de la persona, los vigentes primero; con archivados si se piden. */
  async listar(u: UsuarioSesion, empleadoId: number, conArchivados = false) {
    if (!this.puedeVer(u, empleadoId)) throw new ForbiddenException('No podes ver este legajo');
    const e = await this.empleado(u, empleadoId);
    const hoy = horaParaErp(new Date(), e.empresa.timezone).slice(0, 10);
    const docs = await this.prisma.client.documentoEmpleado.findMany({
      where: { empleadoId, empresaId: u.empresaId, ...(conArchivados ? {} : { archivado: false }) },
      select: {
        id: true,
        categoria: true,
        titulo: true,
        nota: true,
        mime: true,
        nombreArchivo: true,
        tamano: true,
        fecha: true,
        vence: true,
        archivado: true,
        creado: true,
        subidoPorId: true,
      },
      orderBy: [{ archivado: 'asc' }, { creado: 'desc' }],
    });
    const nombres = new Map(
      (
        await this.prisma.client.usuario.findMany({
          where: { id: { in: [...new Set(docs.map((d) => d.subidoPorId).filter((x): x is number => x !== null))] } },
          select: { id: true, nombreCompleto: true, email: true },
        })
      ).map((x) => [x.id, x.nombreCompleto || x.email]),
    );
    return {
      puedeEditar: tiene(u, 'fichas.gestionar'),
      categorias: CATEGORIAS_LEGAJO,
      documentos: docs.map((d) => {
        const vence = d.vence ? d.vence.toISOString().slice(0, 10) : null;
        return {
          ...d,
          fecha: d.fecha ? d.fecha.toISOString().slice(0, 10) : null,
          vence,
          estadoVence: estadoVencimiento(vence, hoy),
          subidoPor: d.subidoPorId ? (nombres.get(d.subidoPorId) ?? null) : null,
        };
      }),
    };
  }

  async subir(u: UsuarioSesion, empleadoId: number, input: DocumentoInput) {
    this.exigirGestor(u);
    await this.empleado(u, empleadoId);
    this.validarCategoria(input.categoria);
    const mime = input.archivo.mime;
    if (!MIMES.has(mime)) throw new BadRequestException('El documento tiene que ser PDF, JPG, PNG o WebP');
    const datos = Buffer.from(input.archivo.base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    if (!datos.length) throw new BadRequestException('El archivo esta vacio');
    if (datos.length > MAX_BYTES) throw new BadRequestException('El documento no puede pasar de 10 MB');
    if (mime === 'application/pdf' && datos.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new BadRequestException('El archivo no es un PDF valido');
    }
    const doc = await this.prisma.client.documentoEmpleado.create({
      data: {
        empresaId: u.empresaId,
        empleadoId,
        categoria: input.categoria,
        titulo: input.titulo.trim(),
        nota: input.nota?.trim() || null,
        mime,
        nombreArchivo: input.archivo.nombre.slice(0, 200),
        tamano: datos.length,
        datos,
        fecha: fechaODefecto(input.fecha),
        vence: fechaODefecto(input.vence),
        subidoPorId: u.id,
      },
      select: { id: true },
    });
    await this.auditar(u, 'legajo.subir', doc.id, null, {
      empleadoId,
      categoria: input.categoria,
      titulo: input.titulo,
      archivo: input.archivo.nombre,
      bytes: datos.length,
      vence: input.vence ?? null,
    });
    return { id: doc.id };
  }

  async editar(u: UsuarioSesion, empleadoId: number, id: number, cambio: CambioDocumento) {
    this.exigirGestor(u);
    if (cambio.categoria !== undefined) this.validarCategoria(cambio.categoria);
    const previo = await this.prisma.client.documentoEmpleado.findFirst({
      where: { id, empleadoId, empresaId: u.empresaId },
      select: { categoria: true, titulo: true, nota: true, fecha: true, vence: true, archivado: true },
    });
    if (!previo) throw new NotFoundException('Documento no encontrado');
    await this.prisma.client.documentoEmpleado.update({
      where: { id },
      data: {
        ...(cambio.categoria !== undefined ? { categoria: cambio.categoria } : {}),
        ...(cambio.titulo !== undefined ? { titulo: cambio.titulo.trim() } : {}),
        ...(cambio.nota !== undefined ? { nota: cambio.nota?.trim() || null } : {}),
        ...(cambio.fecha !== undefined ? { fecha: fechaODefecto(cambio.fecha) } : {}),
        ...(cambio.vence !== undefined ? { vence: fechaODefecto(cambio.vence) } : {}),
        ...(cambio.archivado !== undefined ? { archivado: cambio.archivado } : {}),
      },
    });
    await this.auditar(u, cambio.archivado === true ? 'legajo.archivar' : 'legajo.editar', id, previo, { empleadoId, ...cambio });
    return { ok: true };
  }

  async archivo(u: UsuarioSesion, empleadoId: number, id: number) {
    if (!this.puedeVer(u, empleadoId)) throw new ForbiddenException('No podes ver este legajo');
    const doc = await this.prisma.client.documentoEmpleado.findFirst({
      where: { id, empleadoId, empresaId: u.empresaId },
      select: { mime: true, nombreArchivo: true, tamano: true, datos: true },
    });
    if (!doc) throw new NotFoundException('Documento no encontrado');
    return doc;
  }

  private validarCategoria(c: string): void {
    if (!CATEGORIAS_LEGAJO.some((x) => x.clave === c)) throw new BadRequestException('Categoria desconocida');
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'documento_empleado',
        entidadId: String(id),
        antes: antes === null ? undefined : JSON.parse(JSON.stringify(antes)),
        despues: JSON.parse(JSON.stringify(despues)),
      },
    });
  }
}

function fechaODefecto(v: string | null | undefined): Date | null {
  return v ? new Date(`${v}T00:00:00Z`) : null;
}
