import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { DocumentoErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ErpnextCliente } from './erpnext.cliente';

/** El mismo tope de la biblioteca de la app. */
export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024;

export interface ResultadoDocumentos {
  publicados: number;
  archivados: number;
  /** Lo que no se pudo dejar al dia, con el motivo: se reintenta en la consulta siguiente. */
  pendientes: string[];
}

const llave = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const iguales = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * La biblioteca de documentos que se publica desde el ERP (ADR-117). La lista
 * viene en los ajustes; aca se deja la tabla `documento` igual a esa lista:
 * se baja el PDF de los nuevos y de los que cambiaron (por su sha256), se
 * actualizan los datos y se archivan los que ya no vienen. La app sigue
 * sirviendo ella los archivos a la web y al celular, aunque el ERP no responda.
 * Los documentos subidos en la app no se tocan.
 */
@Injectable()
export class ErpDocumentosService {
  private readonly log = new Logger('ERPNext');

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
  ) {}

  async sincronizar(empresaId: number, docs: DocumentoErp[]): Promise<ResultadoDocumentos> {
    const db = this.prisma.client;
    const [areas, actuales] = await Promise.all([
      db.area.findMany({ where: { empresaId }, select: { id: true, nombre: true } }),
      db.documento.findMany({
        where: { empresaId, erpId: { not: null } },
        select: { id: true, erpId: true, erpSha256: true, titulo: true, descripcion: true, categoria: true, codigo: true, version: true, emitido: true, orden: true, archivado: true, paraRoles: true, paraCargos: true, paraAreas: true, paraUnidades: true, nombreArchivo: true },
      }),
    ]);
    const areaId = new Map(areas.map((a) => [llave(a.nombre), a.id]));
    const porErpId = new Map(actuales.map((d) => [d.erpId!, d]));
    const r: ResultadoDocumentos = { publicados: 0, archivados: 0, pendientes: [] };

    for (const d of docs) {
      const previo = porErpId.get(d.id);
      const nombre = d.codigo ? `${d.codigo} ${d.titulo}` : d.titulo;
      // Un area que la app no conoce no abre el documento a todos: queda sin nadie por area (id -1) y se avisa.
      const paraAreas = d.audiencia.areas.map((a) => areaId.get(llave(a)) ?? -1).sort((a, b) => a - b);
      if (paraAreas.includes(-1)) r.pendientes.push(`${nombre}: el área «${d.audiencia.areas.find((a) => !areaId.has(llave(a)))}» no existe en la app`);
      const datos = {
        titulo: d.titulo,
        descripcion: d.descripcion,
        categoria: d.categoria,
        codigo: d.codigo,
        version: d.version,
        emitido: d.emitido ? new Date(`${d.emitido}T00:00:00Z`) : null,
        orden: d.orden,
        archivado: d.archivado,
        paraRoles: [...d.audiencia.roles].sort(),
        paraCargos: [...d.audiencia.cargos].sort(),
        paraAreas,
        paraUnidades: [...d.audiencia.unidades].sort(),
      };

      let archivo: { nombreArchivo: string; mime: string; tamano: number; datos: Buffer; erpSha256: string } | null = null;
      if (!d.archivado && d.archivo && previo?.erpSha256 !== d.archivo.sha256) {
        try {
          archivo = await this.bajar(d);
        } catch (e) {
          r.pendientes.push(`${nombre}: ${(e as Error).message}`);
          // Sin archivo no se puede publicar uno nuevo; uno que ya estaba sigue con su archivo anterior.
          if (!previo) continue;
        }
      }

      if (!previo) {
        // Uno que llega ya archivado (se publico y se retiro antes de que la app lo copiara) no tiene archivo: no se crea.
        if (!archivo) {
          if (d.archivado) r.archivados++;
          continue;
        }
        await db.documento.create({ data: { empresaId, erpId: d.id, ...datos, ...archivo } });
      } else {
        const cambio =
          archivo !== null ||
          previo.titulo !== datos.titulo ||
          previo.descripcion !== datos.descripcion ||
          previo.categoria !== datos.categoria ||
          previo.codigo !== datos.codigo ||
          previo.version !== datos.version ||
          (previo.emitido?.toISOString().slice(0, 10) ?? null) !== d.emitido ||
          previo.orden !== datos.orden ||
          previo.archivado !== datos.archivado ||
          !iguales(previo.paraRoles, datos.paraRoles) ||
          !iguales(previo.paraCargos, datos.paraCargos) ||
          !iguales(previo.paraAreas, datos.paraAreas) ||
          !iguales(previo.paraUnidades, datos.paraUnidades);
        if (cambio) await db.documento.update({ where: { id: previo.id }, data: { ...datos, ...(archivo ?? {}) } });
      }
      if (d.archivado) r.archivados++;
      else r.publicados++;
    }

    // Lo que el ERP ya no manda deja de mostrarse, pero no se borra.
    const vienen = new Set(docs.map((d) => d.id));
    const sobran = actuales.filter((a) => !vienen.has(a.erpId!) && !a.archivado).map((a) => a.id);
    if (sobran.length) await db.documento.updateMany({ where: { id: { in: sobran } }, data: { archivado: true } });
    r.archivados += actuales.filter((a) => !vienen.has(a.erpId!)).length;
    if (r.pendientes.length) this.log.warn(`Documentos del ERP sin poner al dia: ${r.pendientes.join(' · ')}`);
    return r;
  }

  private async bajar(d: DocumentoErp): Promise<{ nombreArchivo: string; mime: string; tamano: number; datos: Buffer; erpSha256: string }> {
    const a = d.archivo!;
    if (a.tamano > MAX_BYTES_DOCUMENTO) throw new Error('pasa de 10 MB');
    const datos = await this.erp.archivoDocumento(d.id, MAX_BYTES_DOCUMENTO);
    if (datos.length === 0) throw new Error('el ERP mandó el archivo vacío');
    if (datos.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('el archivo no es un PDF');
    if (createHash('sha256').update(datos).digest('hex') !== a.sha256) throw new Error('el archivo no coincide con el que anunció el ERP');
    const limpio = a.nombre.replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'documento.pdf';
    return { nombreArchivo: limpio.toLowerCase().endsWith('.pdf') ? limpio : `${limpio}.pdf`, mime: 'application/pdf', tamano: datos.length, datos, erpSha256: a.sha256 };
  }
}
