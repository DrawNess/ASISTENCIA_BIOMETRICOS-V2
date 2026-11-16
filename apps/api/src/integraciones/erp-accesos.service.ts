import { BadGatewayException, ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@asistencia/db';
import { permisosEfectivos, type Rol, type UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { ErpnextCliente } from './erpnext.cliente';
import { CLAVE_COPIA_AJUSTES, leerCopiaAjustes } from './ajustes-copia';

const CLAVE = 'marcas.fuera';

/**
 * «Marcar fuera de la oficina» por persona, cuando los permisos los define el
 * ERP (ADR-119). Se puede cambiar en los dos lados y tiene que quedar igual en
 * ambos: para eso hay un solo dueño. Mientras rige el ERP, la app no guarda
 * nada propio: se lo pide al ERP y anota en su copia lo que el ERP respondio.
 * Si el ERP no responde, no cambia nada y se le dice a quien lo toco.
 * Cuando rigen los permisos de la app, es el cambio de siempre (ADR-066).
 */
@Injectable()
export class ErpAccesosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly acceso: PermisosAccesoService,
  ) {}

  async fijarFuera(actor: UsuarioSesion, x: { id: number; empresaId: number; rol: Rol; canEditMarks: boolean }, valor: boolean): Promise<void> {
    if (!(await this.acceso.rigeElErp(x.empresaId))) return this.acceso.fijarDeUsuario(x, CLAVE, valor);
    const cuenta = await this.prisma.client.usuario.findUnique({
      where: { id: x.id },
      select: { erpEmpleado: true, empleado: { select: { erpVinculo: { select: { erpEmpleado: true } } } } },
    });
    const codigo = cuenta?.empleado?.erpVinculo?.erpEmpleado ?? cuenta?.erpEmpleado ?? null;
    if (!codigo) {
      throw new ConflictException(
        'Los permisos se definen en el ERP y esta persona no está vinculada a un empleado del ERP: vincúlala en Configuración → Integraciones y vuelve a intentar',
      );
    }
    // Si lo pedido es lo que ya le da su rol, no hace falta excepcion: se le pide al ERP que la borre (null),
    // asi un cambio posterior del rol le llega. El rol de cada cuenta solo lo conoce la app.
    const vigentes = await this.acceso.ajustes(x.empresaId);
    const porSuRol = permisosEfectivos(x, { roles: vigentes.roles, usuarios: {} }).includes(CLAVE);
    const pedido = valor === porSuRol ? null : valor;
    try {
      await this.erp.fijarPermisoApp(codigo, CLAVE, pedido, actor.nombreCompleto?.trim() || actor.email);
    } catch (e) {
      throw new BadGatewayException(`No se pudo guardar en el ERP: ${(e as Error).message}. No cambió nada; vuelve a intentar en un momento.`);
    }
    await this.anotarEnLaCopia(x.empresaId, codigo, pedido);
    this.acceso.invalidar(x.empresaId);
  }

  /**
   * Deja en la copia de ajustes lo que el ERP acaba de guardar, para que rija ya
   * y no recien en la proxima consulta (cada 5 minutos). La version de la copia
   * no se toca: esa consulta trae la version nueva del ERP y la pisa con lo mismo.
   */
  private async anotarEnLaCopia(empresaId: number, codigo: string, pedido: boolean | null): Promise<void> {
    const copia = await leerCopiaAjustes(this.prisma, empresaId);
    const permisos = copia?.ajustes.permisosApp;
    if (!copia || !permisos) return;
    const suyas = { ...(permisos.personas[codigo] ?? {}) };
    if (pedido === null) delete suyas[CLAVE];
    else suyas[CLAVE] = pedido;
    const personas = { ...permisos.personas };
    if (Object.keys(suyas).length > 0) personas[codigo] = suyas;
    else delete personas[codigo];
    const valor = { ...copia, ajustes: { ...copia.ajustes, permisosApp: { ...permisos, personas } } } as unknown as Prisma.InputJsonObject;
    await this.prisma.client.ajuste.update({ where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_AJUSTES } }, data: { valor } });
  }
}
