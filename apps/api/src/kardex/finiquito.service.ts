import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  APORTES_ERP,
  AVISOS_FINIQUITO,
  REGLAS_ADELANTO,
  deudaAdelantos,
  finiquitoEstimado,
  horaParaErp,
  planillaDesdeErp,
  sueldoBase,
  type FiniquitoEstimado,
} from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { VacacionesService } from '../vacaciones/vacaciones.service';
import { erpActivo } from '../integraciones/ajuste-erp';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';
import { ErpAdelantosService } from '../integraciones/erp-adelantos.service';

/** Aportes del trabajador por defecto (AFP y solidario), si el ERP no los tiene. */
const APORTES_TRABAJADOR = APORTES_ERP.filter((a) => a.de === 'trabajador').reduce((s, a) => s + a.porDefecto, 0);

export type RespuestaFiniquito =
  | { visible: false; motivo: string }
  | (FiniquitoEstimado & {
      visible: true;
      /** De donde salio el sueldo: el ERP (al momento) o la ficha de la app. */
      origen: 'erp' | 'app';
      /** El promedio de las 3 ultimas boletas del ERP, o el sueldo actual. */
      base: 'boletas' | 'actual';
      avisosTexto: string[];
      /** Lo que ya debe: adelantos aprobados o pagados, sin descontar (ADR-059). */
      deuda: number;
      /** Lo que todavia puede pedir: el tope menos la deuda. */
      disponible: number;
    });

/**
 * Finiquito estimado (fase 7, ADR-058): lo que la empresa le tendria que pagar
 * a una persona si renuncia hoy, y el tope de lo que puede deber. Sale del
 * sueldo, asi que lo ve solo el admin (`sueldos.ver`), tambien el suyo
 * (ADR-082). El sueldo se lee del ERP al momento y no se guarda.
 */
@Injectable()
export class FiniquitoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vacaciones: VacacionesService,
    private readonly erp: ErpnextCliente,
    private readonly adelantosErp: ErpAdelantosService,
  ) {}



  /** El de quien mira (Mi perfil): solo el admin (ADR-082). */
  async mio(u: UsuarioSesion): Promise<RespuestaFiniquito> {
    if (!tiene(u, 'sueldos.ver')) throw new ForbiddenException('El finiquito lo ve el admin');
    if (!u.empleadoId) return { visible: false, motivo: 'Tu cuenta no esta vinculada a un empleado' };
    return this.calcular(u.empresaId, u.empleadoId);
  }

  /**
   * Para los adelantos (ADR-059): el finiquito y el tope de cualquiera, sin
   * revisar permisos ni dejar auditoria. Quien llama decide que se muestra.
   */
  estimado(empresaId: number, empleadoId: number): Promise<RespuestaFiniquito> {
    return this.calcular(empresaId, empleadoId);
  }

  /** El de cualquiera: solo el admin. Queda en la auditoria. */
  async de(u: UsuarioSesion, empleadoId: number): Promise<RespuestaFiniquito> {
    if (u.empleadoId === empleadoId) return this.mio(u);
    if (!tiene(u, 'sueldos.ver')) throw new ForbiddenException('El finiquito lo ven la persona y el admin');
    const r = await this.calcular(u.empresaId, empleadoId);
    await this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion: 'finiquito.ver', entidad: 'empleado', entidadId: String(empleadoId), despues: { origen: r.visible ? r.origen : null } },
    });
    return r;
  }

  private async calcular(empresaId: number, empleadoId: number): Promise<RespuestaFiniquito> {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: {
        id: true,
        empresa: { select: { timezone: true } },
        ficha: { select: { fechaIngreso: true, salarioBasico: true } },
        erpVinculo: { select: { erpEmpleado: true } },
      },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const hoy = horaParaErp(new Date(), e.empresa.timezone).slice(0, 10);

    // El sueldo: del ERP al momento si esta vinculado (el promedio de las 3
    // ultimas boletas, o el actual mientras no haya 3); si no, el de la ficha.
    let sueldo: number | null = null;
    let base: 'boletas' | 'actual' = 'actual';
    let aportes = APORTES_TRABAJADOR;
    let origen: 'erp' | 'app' = 'app';
    const conErp = !!e.erpVinculo?.erpEmpleado && (await erpActivo(this.prisma, empresaId));
    if (conErp) {
      origen = 'erp';
      const erpEmpleado = e.erpVinculo!.erpEmpleado!;
      const [fila, boletas] = await Promise.all([
        this.erp.planillaDe(erpEmpleado),
        // Sin permiso para las boletas o sin planilla, queda el sueldo actual.
        this.erp.boletasDe(erpEmpleado, REGLAS_ADELANTO.boletasPromedio).catch(() => [] as number[]),
      ]);
      const p = fila ? planillaDesdeErp(fila) : null;
      if (p && p.totalGanado > 0) aportes = Math.round((p.descuentosTrabajador / p.totalGanado) * 10000) / 100;
      ({ sueldo, base } = sueldoBase(boletas, p?.totalGanado || null));
      await this.adelantosErp.refrescar(empresaId, [empleadoId]);
    } else if (e.ficha?.salarioBasico) {
      sueldo = Number(e.ficha.salarioBasico);
    }

    const fechaIngreso = e.ficha?.fechaIngreso ? e.ficha.fechaIngreso.toISOString().slice(0, 10) : null;
    const resumen = (await this.vacaciones.resumenes(empresaId, [empleadoId])).get(empleadoId);
    const f = finiquitoEstimado({
      fechaIngreso,
      hoy,
      sueldo,
      baseSueldo: base,
      aportesTrabajador: aportes,
      vacacionesPendientes: resumen?.saldo ?? 0,
      vacacionesProporcional: resumen?.proporcionalEnCurso ?? 0,
    });
    if (!f) return { visible: false, motivo: 'La ficha no tiene fecha de ingreso' };
    const { debe: deuda } = deudaAdelantos(
      (
        await this.prisma.client.adelanto.findMany({
          where: { empresaId, empleadoId, estado: { in: ['aprobado', 'pagado'] } },
          select: { estado: true, monto: true, devuelto: true },
        })
      ).map((a) => ({ estado: a.estado, monto: Number(a.monto), devuelto: Number(a.devuelto) })),
    );
    return {
      ...f,
      visible: true,
      origen,
      base,
      avisosTexto: f.avisos.map((a) => AVISOS_FINIQUITO[a]),
      deuda,
      disponible: Math.max(0, Math.round((f.tope - deuda) * 100) / 100),
    };
  }
}
