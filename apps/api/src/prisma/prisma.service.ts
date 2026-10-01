import { BadRequestException, Injectable, OnModuleDestroy } from '@nestjs/common';
import { getPrisma, PrismaClient } from '@asistencia/db';

/** Ids que llegan en el cuerpo de un pedido y apuntan a otra tabla. */
export interface RefsDeEmpresa {
  areaId?: number | null;
  sucursalId?: number | null;
  dispositivoId?: number | null;
  horarioSemanalId?: number | null;
  patronId?: number | null;
  empleadoId?: number | null;
}

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient = getPrisma();

  onModuleDestroy(): Promise<void> {
    return this.client.$disconnect();
  }

  /**
   * Varias empresas comparten la base: un id que llega en el cuerpo (un area,
   * una sucursal, un equipo...) tiene que ser de la empresa de quien pide. Si
   * no, se rechaza como si no existiera.
   */
  async exigirDeLaEmpresa(empresaId: number, refs: RefsDeEmpresa): Promise<void> {
    const db = this.client;
    const donde = (id: number) => ({ where: { id, empresaId }, select: { id: true } });
    const pruebas: Array<[string, number | null | undefined, (id: number) => Promise<unknown>]> = [
      ['El area', refs.areaId, (id) => db.area.findFirst(donde(id))],
      ['La sucursal', refs.sucursalId, (id) => db.sucursal.findFirst(donde(id))],
      ['El equipo', refs.dispositivoId, (id) => db.dispositivo.findFirst(donde(id))],
      ['El horario', refs.horarioSemanalId, (id) => db.horarioSemanal.findFirst(donde(id))],
      ['El patron', refs.patronId, (id) => db.patronRotativo.findFirst(donde(id))],
      ['El empleado', refs.empleadoId, (id) => db.empleado.findFirst(donde(id))],
    ];
    for (const [que, id, buscar] of pruebas) {
      if (id === null || id === undefined) continue;
      if (!(await buscar(id))) throw new BadRequestException(`${que} no existe`);
    }
  }
}
