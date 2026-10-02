import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  APORTES_ERP,
  AVISOS_FINIQUITO,
  finiquitoEstimado,
  horaParaErp,
  planillaDesdeErp,
  type FiniquitoEstimado,
} from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { VacacionesService } from '../vacaciones/vacaciones.service';
import { erpActivo } from '../integraciones/ajuste-erp';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';

/** Donde queda si cada persona ve el suyo (ADR-058). */
const CLAVE_AJUSTE = 'finiquito';

/** Aportes del trabajador por defecto (AFP y solidario), si el ERP no los tiene. */
const APORTES_TRABAJADOR = APORTES_ERP.filter((a) => a.de === 'trabajador').reduce((s, a) => s + a.porDefecto, 0);

export interface AjusteFiniquito {
  /** Cada persona ve el suyo en Mi perfil. Apagado hasta que contabilidad valide el calculo. */
  mostrarAPersona: boolean;
}

export type RespuestaFiniquito =
  | { visible: false; motivo: string }
  | (FiniquitoEstimado & {
      visible: true;
      /** De donde salio el sueldo: el ERP (al momento) o la ficha de la app. */
      origen: 'erp' | 'app';
      avisosTexto: string[];
      /** Lo que ya debe (adelantos sin descontar y prestamos): todavia no hay. */
      deuda: number;
      /** Lo que todavia puede pedir: el tope menos la deuda. */
      disponible: number;
    });

/**
 * Finiquito estimado (fase 7, ADR-058): lo que la empresa le tendria que pagar
 * a una persona si renuncia hoy, y el tope de lo que puede deber. Sale del
 * sueldo, asi que lo ven el admin (`sueldos.ver`) y, si se prende la opcion,
 * la persona el suyo. El sueldo se lee del ERP al momento y no se guarda.
 */
@Injectable()
export class FiniquitoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vacaciones: VacacionesService,
    private readonly erp: ErpnextCliente,
  ) {}

  async ajuste(empresaId: number): Promise<AjusteFiniquito> {
    const fila = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE } } });
    return { mostrarAPersona: (fila?.valor as Partial<AjusteFiniquito> | null)?.mostrarAPersona === true };
  }

  async guardarAjuste(u: UsuarioSesion, input: AjusteFiniquito): Promise<AjusteFiniquito> {
    if (!tiene(u, 'sueldos.ver')) throw new ForbiddenException('Solo el admin');
    const previo = await this.ajuste(u.empresaId);
    const valor = { mostrarAPersona: input.mostrarAPersona };
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE_AJUSTE } },
      create: { empresaId: u.empresaId, clave: CLAVE_AJUSTE, valor },
      update: { valor },
    });
    await this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion: 'finiquito.configurar', entidad: 'ajuste', entidadId: CLAVE_AJUSTE, antes: { ...previo }, despues: valor },
    });
    return valor;
  }

  /** El de quien mira (Mi perfil): solo si el admin lo prendio. */
  async mio(u: UsuarioSesion): Promise<RespuestaFiniquito> {
    if (!u.empleadoId) return { visible: false, motivo: 'Tu cuenta no esta vinculada a un empleado' };
    if (!tiene(u, 'sueldos.ver') && !(await this.ajuste(u.empresaId)).mostrarAPersona) {
      return { visible: false, motivo: 'Todavia no esta disponible' };
    }
    return this.calcular(u, u.empleadoId);
  }

  /** El de cualquiera: solo el admin. Queda en la auditoria. */
  async de(u: UsuarioSesion, empleadoId: number): Promise<RespuestaFiniquito> {
    if (u.empleadoId === empleadoId) return this.mio(u);
    if (!tiene(u, 'sueldos.ver')) throw new ForbiddenException('El finiquito lo ven la persona y el admin');
    const r = await this.calcular(u, empleadoId);
    await this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion: 'finiquito.ver', entidad: 'empleado', entidadId: String(empleadoId), despues: { origen: r.visible ? r.origen : null } },
    });
    return r;
  }

  private async calcular(u: UsuarioSesion, empleadoId: number): Promise<RespuestaFiniquito> {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: {
        id: true,
        empresa: { select: { timezone: true } },
        ficha: { select: { fechaIngreso: true, salarioBasico: true } },
        erpVinculo: { select: { erpEmpleado: true } },
      },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const hoy = horaParaErp(new Date(), e.empresa.timezone).slice(0, 10);

    // El sueldo: del ERP al momento si esta vinculado; si no, el de la ficha.
    let sueldo: number | null = null;
    let aportes = APORTES_TRABAJADOR;
    let origen: 'erp' | 'app' = 'app';
    if (e.erpVinculo?.erpEmpleado && (await erpActivo(this.prisma, u.empresaId))) {
      origen = 'erp';
      const fila = await this.erp.planillaDe(e.erpVinculo.erpEmpleado);
      if (fila) {
        const p = planillaDesdeErp(fila);
        sueldo = p.totalGanado || null;
        if (p.totalGanado > 0) aportes = Math.round((p.descuentosTrabajador / p.totalGanado) * 10000) / 100;
      }
    } else if (e.ficha?.salarioBasico) {
      sueldo = Number(e.ficha.salarioBasico);
    }

    const fechaIngreso = e.ficha?.fechaIngreso ? e.ficha.fechaIngreso.toISOString().slice(0, 10) : null;
    const resumen = (await this.vacaciones.resumenes(u.empresaId, [empleadoId])).get(empleadoId);
    const f = finiquitoEstimado({
      fechaIngreso,
      hoy,
      sueldo,
      aportesTrabajador: aportes,
      vacacionesPendientes: resumen?.saldo ?? 0,
      vacacionesProporcional: resumen?.proporcionalEnCurso ?? 0,
    });
    if (!f) return { visible: false, motivo: 'La ficha no tiene fecha de ingreso' };
    const deuda = 0;
    return {
      ...f,
      visible: true,
      origen,
      avisosTexto: f.avisos.map((a) => AVISOS_FINIQUITO[a]),
      deuda,
      disponible: Math.max(0, Math.round((f.tope - deuda) * 100) / 100),
    };
  }
}
