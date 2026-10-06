import { Injectable, Logger } from '@nestjs/common';
import { horaParaErp, planDeCuotas, type EstadoAdelanto } from '@asistencia/domain';
import type { ErpEnvio } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';
import { erpActivo, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp } from './erpnext.cliente';

/** Lo que la app lee de un Employee Advance. */
interface AdelantoErp {
  name: string;
  docstatus: number;
  status: string | null;
  paid_amount: number | null;
  return_amount: number | null;
  claimed_amount: number | null;
}

/** Lo que se mira para saber si ya se pago o se desconto. */
const SIGUE_EN_CURSO: EstadoAdelanto[] = ['aprobado', 'pagado'];

/**
 * Adelantos de sueldo en el ERP (fase 7b, ADR-059). Un adelanto aprobado va
 * por la cola (`erp_envio`, tipo 'adelanto') y se crea confirmado como
 * Employee Advance, marcado "descontar del sueldo", para que Finanzas lo pague
 * desde el ERP. Despues la app solo lee su estado: pagado, descontado o
 * anulado. La cuenta contable es la que contabilidad pone en la compania.
 */
@Injectable()
export class ErpAdelantosService {
  private readonly log = new Logger('ERPNext');

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
  ) {}

  /** Anota un adelanto aprobado para mandarlo al ERP. Devuelve si se anoto. */
  async encolar(empresaId: number, adelantoId: number): Promise<boolean> {
    if (!(await erpActivo(this.prisma, empresaId)) || !(await leerAjusteErp(this.prisma, empresaId)).adelantos) return false;
    const a = await this.prisma.client.adelanto.findUnique({ where: { id: adelantoId }, select: { empleadoId: true } });
    if (!a) return false;
    const v = await this.prisma.client.erpVinculo.findUnique({ where: { empleadoId: a.empleadoId } });
    if (!v?.erpEmpleado || v.empresaId !== empresaId) return false;
    const clave = `adelanto:${adelantoId}`;
    await this.prisma.client.erpEnvio.upsert({
      where: { empresaId_clave: { empresaId, clave } },
      create: { empresaId, tipo: 'adelanto', clave, erpEmpleado: v.erpEmpleado, empleadoId: a.empleadoId, datos: { adelantoId } },
      update: {},
    });
    return true;
  }

  /** Lo manda la cola: crea y confirma el Employee Advance. Devuelve su nombre. */
  async mandar(f: ErpEnvio): Promise<string> {
    const { adelantoId } = f.datos as { adelantoId: number };
    const a = await this.prisma.client.adelanto.findUnique({
      where: { id: adelantoId },
      include: {
        resueltoPor: { select: { nombreCompleto: true, email: true } },
        empresa: { select: { timezone: true } },
      },
    });
    if (!a || a.empresaId !== f.empresaId) throw new ErrorDelErp('El adelanto ya no existe en la app', null, true);
    if (a.erpAdelanto) return a.erpAdelanto;
    if (a.estado !== 'aprobado') throw new ErrorDelErp(`El adelanto esta ${a.estado}: no va al ERP`, null, true);

    // La marca deja encontrarlo si el ERP lo creo pero la respuesta no llego.
    const marca = `[Asistencia, adelanto ${a.id}]`;
    const ya = await this.erp.lista<{ name: string }>(
      'Employee Advance',
      ['name'],
      [
        ['employee', '=', f.erpEmpleado],
        ['purpose', 'like', `%${marca}%`],
        ['docstatus', '<', 2],
      ],
      1,
    );
    let nombre = ya[0]?.name ?? null;
    if (!nombre) {
      const compania = (await leerAjusteErp(this.prisma, f.empresaId)).compania || config.erp.compania;
      if (!compania) throw new ErrorDelErp('Falta elegir la compania del ERP', null, true);
      const comp = await this.erp.documento<{ default_currency: string | null }>('Company', compania);
      const aprobado = horaParaErp(a.resueltoEn ?? new Date(), a.empresa.timezone).slice(0, 10);
      const quien = a.resueltoPor?.nombreCompleto || a.resueltoPor?.email || 'RRHH';
      const [y, m, d] = aprobado.split('-');
      nombre = await this.erp.crear('Employee Advance', {
        employee: f.erpEmpleado,
        company: compania,
        posting_date: aprobado,
        currency: comp?.default_currency || 'BOB',
        advance_amount: Number(a.monto),
        purpose: `${queEs(Number(a.monto), a.cuotas)} Motivo: ${a.motivo}. Aprobado por ${quien} el ${d}/${m}/${y} en la app de asistencia. ${marca}`,
        repay_unclaimed_amount_from_salary: 1,
        docstatus: 1,
      });
    }
    await this.prisma.client.adelanto.update({
      where: { id: a.id },
      data: { erpAdelanto: nombre, erpEstado: 'Unpaid', erpRevisado: new Date() },
    });
    this.log.log(`Adelanto ${a.id} creado en el ERP como ${nombre}`);
    return nombre;
  }

  /**
   * Lee del ERP como estan los adelantos en curso (de una persona, o de toda
   * la empresa) y lo deja en la app: pagado, descontado o anulado. Si el ERP
   * no responde, queda lo ultimo que se supo.
   */
  async refrescar(empresaId: number, empleadoIds?: number[]): Promise<void> {
    if (!(await erpActivo(this.prisma, empresaId))) return;
    const filas = await this.prisma.client.adelanto.findMany({
      where: {
        empresaId,
        estado: { in: SIGUE_EN_CURSO },
        erpAdelanto: { not: null },
        ...(empleadoIds ? { empleadoId: { in: empleadoIds } } : {}),
      },
    });
    if (!filas.length) return;
    let delErp: AdelantoErp[];
    try {
      delErp = await this.erp.lista<AdelantoErp>(
        'Employee Advance',
        ['name', 'docstatus', 'status', 'paid_amount', 'return_amount', 'claimed_amount'],
        [['name', 'in', filas.map((f) => f.erpAdelanto!)]],
      );
    } catch (e) {
      this.log.warn(`No se pudo leer el estado de los adelantos: ${(e as Error).message}`);
      return;
    }
    const porNombre = new Map(delErp.map((d) => [d.name, d]));
    const enBoleta = await this.descontadoEnBoletas(empresaId, filas.map((f) => f.id));
    const ahora = new Date();
    for (const f of filas) {
      const d = porNombre.get(f.erpAdelanto!);
      // Si alla ya no esta (lo borraron), se trata como anulado.
      let estado: EstadoAdelanto = !d || d.docstatus === 2 ? 'anulado' : estadoDesdeErp(d, Number(f.monto));
      let devuelto = d ? Number(d.return_amount ?? 0) + Number(d.claimed_amount ?? 0) : Number(f.devuelto);
      // La planilla del mes confirma boletas sin Entrada de Nomina, y entonces el
      // ERP sigue diciendo "Pagado": lo que ya entro en una boleta confirmada
      // tambien cuenta como descontado (ADR-061).
      const deBoleta = enBoleta.get(f.id) ?? 0;
      if (estado === 'pagado' && deBoleta > devuelto) {
        devuelto = deBoleta;
        if (devuelto >= Number(f.monto) - 0.005) estado = 'descontado';
      }
      if (estado === f.estado && devuelto === Number(f.devuelto) && (d?.status ?? null) === f.erpEstado) continue;
      await this.prisma.client.adelanto.update({
        where: { id: f.id },
        data: {
          estado,
          devuelto,
          erpEstado: d?.status ?? 'Borrado',
          erpRevisado: ahora,
          ...(estado === 'pagado' && !f.pagadoEn ? { pagadoEn: ahora } : {}),
          ...(estado === 'descontado' && !f.descontadoEn ? { descontadoEn: ahora, pagadoEn: f.pagadoEn ?? ahora } : {}),
        },
      });
    }
  }

  /** Por adelanto, cuanto ya se desconto en boletas confirmadas (los Salarios Adicionales que mando la app). */
  private async descontadoEnBoletas(empresaId: number, adelantoIds: number[]): Promise<Map<number, number>> {
    const mandados = await this.prisma.client.descuentoMes.findMany({
      where: { empresaId, concepto: 'adelanto', estado: 'enviado', adelantoId: { in: adelantoIds }, erpDocumento: { not: null } },
      select: { adelantoId: true, erpDocumento: true, enviado: true },
    });
    const total = new Map<number, number>();
    if (!mandados.length) return total;
    let enBoleta: Map<string, string>;
    try {
      enBoleta = await this.erp.adicionalesEnBoleta(mandados.map((m) => m.erpDocumento!));
    } catch (e) {
      this.log.warn(`No se pudo ver si los adelantos ya estan en una boleta: ${(e as Error).message}`);
      return total;
    }
    for (const m of mandados) {
      if (enBoleta.has(m.erpDocumento!)) total.set(m.adelantoId!, (total.get(m.adelantoId!) ?? 0) + Number(m.enviado ?? 0));
    }
    return total;
  }
}

/** Adelanto, o prestamo con su plan de cuotas (ADR-062). */
function queEs(monto: number, cuotas: number): string {
  if (cuotas <= 1) return 'Adelanto de sueldo.';
  const { cuota, ultima } = planDeCuotas(monto, cuotas);
  const bs = (n: number) => `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Préstamo en ${cuotas} cuotas mensuales de ${bs(cuota)}${ultima !== cuota ? ` (la última de ${bs(ultima)})` : ''}, que se descuentan en la planilla.`;
}

/** Pagado si el ERP ya registro el pago; descontado si ya se devolvio todo. */
function estadoDesdeErp(d: AdelantoErp, monto: number): EstadoAdelanto {
  const pagado = Number(d.paid_amount ?? 0);
  const devuelto = Number(d.return_amount ?? 0) + Number(d.claimed_amount ?? 0);
  if (pagado > 0 && devuelto >= pagado - 0.005 && devuelto >= monto - 0.005) return 'descontado';
  if (pagado > 0) return 'pagado';
  return 'aprobado';
}
