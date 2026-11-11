import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { hojaPermiso } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosService } from '../permisos/permisos.service';
import { AdelantosService } from '../adelantos/adelantos.service';
import { TIPOS_QUE_DESCUENTAN, VacacionesService } from '../vacaciones/vacaciones.service';
import { pdfCartaAdelanto, pdfHojaPermiso } from './pdf';

/** Lo que se descarga: la hoja o la carta en PDF, o la firmada que se subio (foto o PDF). */
export type Documento = 'hoja_permiso' | 'hoja_firmada' | 'carta_adelanto' | 'carta_firmada';
export const DOCUMENTOS: readonly Documento[] = ['hoja_permiso', 'hoja_firmada', 'carta_adelanto', 'carta_firmada'];

export interface Archivo {
  bytes: Buffer;
  mime: string;
  nombre: string;
}

/** Cuanto vale un enlace de descarga. */
const VIGENCIA_MS = 5 * 60_000;
/** Cuantos enlaces vivos a la vez (las hojas firmadas pesan hasta 5 MB): el mas viejo se va. */
const MAX_ENLACES = 40;

const EXTENSION: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * Los documentos de las solicitudes para descargar (ADR-109). La app no
 * puede abrir en el navegador lo que pide la sesion, porque el navegador no
 * la tiene: pide un enlace con la suya (aqui se revisa que pueda verlo y se
 * arma el archivo) y el navegador lo baja sin sesion durante 5 minutos.
 *
 * Los enlaces viven en memoria: la API corre en un solo proceso (pm2 fork en
 * produccion, un contenedor en dev). Si se reinicia, el enlace deja de servir
 * y basta con volver a tocar "Descargar".
 */
@Injectable()
export class HojasService {
  private readonly enlaces = new Map<string, Archivo & { vence: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
    private readonly adelantos: AdelantosService,
    private readonly vacaciones: VacacionesService,
  ) {}

  async archivo(u: UsuarioSesion, documento: Documento, id: number): Promise<Archivo> {
    const folio = String(id).padStart(6, '0');
    switch (documento) {
      case 'hoja_permiso':
        return { bytes: await this.pdfDePermiso(u, id), mime: 'application/pdf', nombre: `solicitud-permiso-${folio}.pdf` };
      case 'hoja_firmada': {
        const h = await this.permisos.hojaFirmada(u, id);
        return { bytes: Buffer.from(h.datos), mime: h.mime, nombre: `hoja-firmada-${folio}.${EXTENSION[h.mime] ?? 'pdf'}` };
      }
      case 'carta_adelanto': {
        const a = await this.adelantos.detalle(u, id);
        if (!a.paraLaCarta) throw new NotFoundException('La carta la descargan quien lo pidió y RR.HH.');
        const bytes = await pdfCartaAdelanto({ nombre: a.empleado.nombre, monto: a.monto, cuotas: a.cuotas, carta: a.paraLaCarta });
        return { bytes, mime: 'application/pdf', nombre: `carta-${a.cuotas > 1 ? 'prestamo' : 'anticipo'}-${folio}.pdf` };
      }
      case 'carta_firmada': {
        const c = await this.adelantos.carta(u, id);
        return { bytes: Buffer.from(c.datos), mime: c.mime, nombre: `carta-firmada-${folio}.${EXTENSION[c.mime] ?? 'pdf'}` };
      }
    }
  }

  /** La hoja RR.HH.-F-01: lo que ve quien puede ver el permiso, con el saldo como lo pone la web. */
  private async pdfDePermiso(u: UsuarioSesion, id: number): Promise<Buffer> {
    const p = await this.permisos.detalle(u, id);
    const empresa = await this.prisma.client.empresa.findUnique({ where: { id: u.empresaId }, select: { timezone: true } });
    const zona = empresa?.timezone ?? 'America/La_Paz';
    return pdfHojaPermiso(hojaPermiso(p, { zona, ahora: new Date(), saldo: await this.saldoEnLaHoja(u, p) }));
  }

  /**
   * El saldo en la hoja. Pendiente: el antes y el despues de la previa.
   * Registrada: el saldo al imprimir y lo que desconto. Sin datos para quien
   * la descarga: una raya.
   */
  private async saldoEnLaHoja(
    u: UsuarioSesion,
    p: { id: number; tipo: string; estado: string; fechaDesde: Date; fechaHasta: Date; medioDia: boolean; empleado: { id: number } },
  ): Promise<string> {
    if (!(TIPOS_QUE_DESCUENTAN as readonly string[]).includes(p.tipo)) return 'No descuenta vacaciones';
    if (p.estado === 'rechazado' || p.estado === 'cancelado') return 'No descontó';
    const v = await this.vacaciones
      .previa(u, {
        tipo: p.tipo as 'vacacion',
        desde: p.fechaDesde.toISOString().slice(0, 10),
        hasta: p.fechaHasta.toISOString().slice(0, 10),
        medioDia: p.medioDia,
        empleadoId: p.empleado.id,
        excluirId: p.id,
      })
      .catch(() => null);
    if (!v?.aplica || v.saldoActual === undefined) return '—';
    const dias = (n: number) => n.toLocaleString('es-BO', { maximumFractionDigits: 2 });
    if ((p.estado === 'solicitado' || p.estado === 'aprobado_jefe') && v.saldoDespues !== undefined) {
      return `Anterior: ${dias(v.saldoActual)} · Posterior: ${dias(v.saldoDespues)} días`;
    }
    const desconto = p.medioDia && v.diasHabiles <= 1 ? 0.5 : v.diasHabiles;
    return `Al imprimir: ${dias(v.saldoActual)} días (descontó ${dias(desconto)})`;
  }

  /** Un enlace de descarga de 5 minutos para el navegador, despues de revisar que lo pueda ver. */
  async enlace(u: UsuarioSesion, documento: Documento, id: number) {
    const archivo = await this.archivo(u, documento, id);
    const ahora = Date.now();
    for (const [t, e] of this.enlaces) if (e.vence <= ahora) this.enlaces.delete(t);
    while (this.enlaces.size >= MAX_ENLACES) this.enlaces.delete(this.enlaces.keys().next().value!);
    const token = randomBytes(24).toString('base64url');
    this.enlaces.set(token, { ...archivo, vence: ahora + VIGENCIA_MS });
    return { ruta: `/hojas/descarga/${token}`, nombre: archivo.nombre, vence: new Date(ahora + VIGENCIA_MS).toISOString() };
  }

  /** Lo que baja un enlace; null si no existe o ya vencio. */
  porEnlace(token: string): Archivo | null {
    const e = this.enlaces.get(token);
    if (!e) return null;
    if (e.vence <= Date.now()) {
      this.enlaces.delete(token);
      return null;
    }
    return e;
  }
}
