import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';
import { erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente } from './erpnext.cliente';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpMarcasService } from './erp-marcas.service';
import { ErpPermisosService } from './erp-permisos.service';
import { ErpVacacionesService } from './erp-vacaciones.service';

export const PARTES_REALINEAR = ['saldos', 'licencias', 'dias', 'marcas'] as const;
export type ParteRealinear = (typeof PARTES_REALINEAR)[number];

/**
 * Realinear lo guardado con el ERP (ADR-121).
 *
 * De cada cosa que manda, la app guarda el NOMBRE del documento del ERP. Si el
 * ERP se restaura o se reemplaza por una copia de otro, esos nombres pasan a ser
 * de otras personas (en desarrollo, el 2026-11-16, la app cambio los dias de
 * vacacion de otra persona). Realinear es volver a emparejar por lo que no
 * cambia entre copias:
 *   - saldo de vacaciones: persona + "Vacación";
 *   - licencia: persona + fechas;
 *   - dia: persona + fecha;
 *   - marca: persona + hora.
 * Manda la app: lo que el ERP tiene distinto se corrige despues con los
 * trabajadores de siempre, y lo que el ERP tiene y la app no, no se toca.
 *
 * Sin `aplicar` solo lee los dos lados y devuelve la lista de lo que cambiaria:
 * se mira antes de escribir.
 */
@Injectable()
export class ErpRealinearService {
  private readonly log = new Logger('ERPNext');

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly marcas: ErpMarcasService,
    private readonly asistencia: ErpAsistenciaService,
    private readonly permisos: ErpPermisosService,
    private readonly vacaciones: ErpVacacionesService,
  ) {}

  /**
   * `partes`: que se aplica. La lista en seco siempre mira los cuatro.
   * `reemplazarDias`: los dias que estan en los dos lados con distinto contenido se
   * reescriben con lo de la app; si no, quedan como los tiene el ERP.
   */
  async realinear(u: UsuarioSesion, aplicar: boolean, partes: readonly ParteRealinear[] = PARTES_REALINEAR, reemplazarDias = false) {
    if (!erpConfigurado()) throw new ServiceUnavailableException('El ERP no está configurado en el servidor');
    const a = await leerAjusteErp(this.prisma, u.empresaId);
    const compania = a.compania || config.erp.compania;
    if (!compania) throw new BadRequestException('Falta elegir la compañía del ERP');
    const usuarioErp = await this.erp.usuarioConectado();

    const va = (p: ParteRealinear) => aplicar && partes.includes(p);
    const saldos = await this.vacaciones.realinear(u.empresaId, compania, va('saldos'));
    const licencias = await this.permisos.realinear(u.empresaId, va('licencias'));
    const dias = await this.asistencia.realinear(u.empresaId, compania, va('dias'), reemplazarDias);
    const marcas = await this.marcas.realinear(u.empresaId, va('marcas'));

    const resumen = {
      saldos: { emparejadas: saldos.emparejadas, ...saldos.plan },
      licencias: { emparejadas: licencias.emparejadas, ...licencias.plan },
      dias: {
        emparejadas: dias.emparejadas,
        porMandar: dias.plan.porMandar,
        porCambiar: dias.plan.porCambiar,
        porAnular: dias.plan.porAnular,
      },
      marcas: { yaEstanEnElErp: marcas.yaEstanEnElErp, porMandar: marcas.porMandar },
    };
    if (aplicar) {
      await this.prisma.client.auditoria.create({
        data: {
          empresaId: u.empresaId,
          usuarioId: u.id,
          accion: 'integracion.realinear',
          entidad: 'ajuste',
          entidadId: 'integracion.erpnext',
          despues: JSON.parse(JSON.stringify({ compania, usuarioErp, partes, reemplazarDias, ...resumen })),
        },
      });
      this.log.log(`Realineado con el ERP: ${JSON.stringify(resumen)}`);
    }
    return {
      cuando: new Date(),
      aplicado: aplicar ? partes : [],
      compania,
      usuarioErp,
      prendido: { integracion: a.activa, marcas: a.marcas, dias: a.asistencia, licencias: a.permisos, saldos: a.vacaciones },
      saldos,
      licencias,
      dias,
      marcas,
    };
  }
}
