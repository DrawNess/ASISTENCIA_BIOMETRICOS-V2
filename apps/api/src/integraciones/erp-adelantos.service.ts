import { Injectable, Logger } from '@nestjs/common';
import { cuadra, estadoDeCuenta, horaParaErp, instanteDesdeErp, mesTexto, planDeCuotas, type EstadoAdelanto, type TipoMovimiento } from '@asistencia/domain';
import type { ErpEnvio, Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';
import { erpActivo, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp, sinMetodo, type EstadoAdelantoErp } from './erpnext.cliente';
import { AvisosPlataService, bs } from './avisos-plata.service';

/** Lo que la app lee de un Employee Advance. */
interface AdelantoErp {
  name: string;
  docstatus: number;
  status: string | null;
  paid_amount: number | null;
  return_amount: number | null;
  claimed_amount: number | null;
  /** Cuando cambio por ultima vez (hora del ERP, sin zona). */
  modified?: string | null;
  /** Lo que dijo contabilidad en el ERP (ADR-068); no esta en un ERP sin la pantalla de anticipos. */
  custom_gx_finance_status?: string | null;
  custom_gx_finance_note?: string | null;
  /** La fecha real del pago, cuando lo paga contabilidad desde su pantalla. */
  custom_gx_paid_on?: string | null;
}

/** Los campos de contabilidad (ADR-068): un ERP sin la pantalla de anticipos no los tiene. */
const CAMPOS_CONTABILIDAD = ['custom_gx_finance_status', 'custom_gx_finance_note', 'custom_gx_paid_on'];

/**
 * Lo que se le avisa a la persona y a RRHH cuando el ERP lo observa o lo rechaza antes de pagarlo (ADR-068).
 * Lo aprobado por RR.HH. va directo a Tesoreria (ADR-101): que el ERP lo de por aceptado no se avisa.
 */
const AVISO_CONTABILIDAD: Record<string, 'persona' | 'ambos'> = { Observado: 'ambos', Rechazado: 'ambos' };

/** Lo que se mira para saber si ya se pago o se desconto. */
const SIGUE_EN_CURSO: EstadoAdelanto[] = ['aprobado', 'pagado'];

/** La marca que la app deja en el motivo del Employee Advance: dice de que solicitud es. */
const marcaDe = (adelantoId: number) => `[Asistencia, adelanto ${adelantoId}]`;

/** Los movimientos de plata que se avisan (ADR-068): lo que paga, devuelve o descuenta. */
const SE_AVISA: TipoMovimiento[] = ['pago', 'devolucion', 'cuota_descontada'];

/**
 * Adelantos de sueldo en el ERP (fase 7b, ADR-059). Un adelanto aprobado va
 * por la cola (`erp_envio`, tipo 'adelanto') y se crea confirmado como
 * Employee Advance, marcado "descontar del sueldo", y Tesoreria lo paga desde
 * el ERP sin pasar por contabilidad (ADR-068, ADR-101). Despues la app solo lee su estado: pagado, descontado o
 * anulado. La cuenta contable es la que contabilidad pone en la compania.
 */
@Injectable()
export class ErpAdelantosService {
  private readonly log = new Logger('ERPNext');

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly avisos: AvisosPlataService,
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
    const marca = marcaDe(a.id);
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
      const quien = a.resueltoPor?.nombreCompleto || a.resueltoPor?.email || 'RR.HH.';
      const [y, m, d] = aprobado.split('-');
      nombre = await this.erp.crear('Employee Advance', {
        employee: f.erpEmpleado,
        company: compania,
        posting_date: aprobado,
        currency: comp?.default_currency || 'BOB',
        advance_amount: Number(a.monto),
        purpose: `${queEs(Number(a.monto), a.cuotas)} Motivo: ${a.motivo}. Aprobado por ${quien} el ${d}/${m}/${y} en la app de asistencia. ${marca}`,
        repay_unclaimed_amount_from_salary: 1,
        // Para que el ERP elija la cuenta del tipo y contabilidad vea el plan (ADR-068).
        // Un ERP sin esos campos los ignora.
        custom_gx_kind: a.cuotas > 1 ? 'Préstamo' : 'Adelanto',
        custom_gx_installments: a.cuotas,
        custom_gx_installment: a.cuotas > 1 ? planDeCuotas(Number(a.monto), a.cuotas).cuota : Number(a.monto),
        custom_gx_request: String(a.id),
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
   * la empresa) y lo deja en la app: pagado, descontado o anulado. De paso
   * anota en el estado de cuenta lo que vea de nuevo (ADR-064) y avisa cada
   * pago, devolucion y cuota descontada, y si algo no cuadra (ADR-068). Antes
   * de creerle al ERP, cada documento tiene que ser el que la app mando. Si el
   * ERP no responde, queda lo ultimo que se supo.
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
    const zona = (await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } }))?.timezone ?? 'America/La_Paz';
    const ahora = new Date();
    const propios = await this.documentosPropios(empresaId, filas);
    if (!propios) return;
    const seguras = filas.filter((f) => propios.has(f.id));
    if (!seguras.length) return;
    // Con el estado del ERP (contrato E2, ADR-068) no se deduce nada: se lee. Sin el, se deduce como antes.
    const leido = await this.leerEstado(seguras, zona, ahora);
    if (leido === false) return;
    const lecturas = leido ?? (await this.deducir(empresaId, seguras, zona, ahora));
    if (!lecturas) return;
    const paraLaCuenta: Array<{ f: (typeof filas)[number]; v: DatosCuenta }> = [];
    for (const f of seguras) {
      const l = lecturas.get(f.id);
      // Si alla ya no esta, no se toca: lo avisa la revision de documentos.
      if (!l) continue;
      const cambioContabilidad = l.contabilidad !== f.erpContabilidad || l.nota !== f.erpContabilidadNota;
      const proxima =
        l.proxima === undefined
          ? {}
          : { proximaCuotaMes: l.proxima?.mes ?? null, proximaCuotaMonto: l.proxima ? l.proxima.monto : null };
      const cambioProxima =
        l.proxima !== undefined &&
        (proxima.proximaCuotaMes !== f.proximaCuotaMes || (proxima.proximaCuotaMonto ?? null) !== (f.proximaCuotaMonto === null ? null : Number(f.proximaCuotaMonto)));
      if (l.estado !== f.estado || l.devuelto !== Number(f.devuelto) || l.erpEstado !== f.erpEstado || !f.erpRevisado || cambioContabilidad || cambioProxima) {
        await this.prisma.client.adelanto.update({
          where: { id: f.id },
          data: {
            estado: l.estado,
            devuelto: l.devuelto,
            erpEstado: l.erpEstado,
            erpRevisado: ahora,
            erpContabilidad: l.contabilidad,
            erpContabilidadNota: l.nota,
            // Lo vuelve a observar: la respuesta anterior ya no es la que vale (queda en la auditoria y en el ERP).
            ...(l.contabilidad === 'Observado' && f.erpContabilidad !== 'Observado' ? { rrhhRespuesta: null, rrhhRespuestaEn: null, rrhhRespuestaPorId: null } : {}),
            ...(l.pagadoEn && !f.pagadoEn ? { pagadoEn: l.pagadoEn } : {}),
            ...(l.estado === 'descontado' && !f.descontadoEn ? { descontadoEn: ahora } : {}),
            ...proxima,
          },
        });
      }
      if (l.contabilidad && l.contabilidad !== f.erpContabilidad && AVISO_CONTABILIDAD[l.contabilidad])
        await this.avisarContabilidad(f, l.contabilidad, l.nota);
      if (l.cuenta) paraLaCuenta.push({ f, v: l.cuenta });
    }
    await this.anotarCuenta(empresaId, paraLaCuenta);
  }

  /**
   * Que cada documento del ERP sea el que la app mando (ADR-068): de la misma
   * persona y con la marca de la misma solicitud en el motivo. Un ERP que se
   * restauro de una copia vuelve a numerar los anticipos, y un documento ajeno
   * con el mismo nombre no puede mover la plata de nadie. Lo que no coincide, o
   * ya no esta, no se toca y se avisa a RRHH y a los admin.
   * Devuelve los adelantos que si son suyos; null si el ERP no responde.
   */
  private async documentosPropios(empresaId: number, filas: FilaAdelanto[]): Promise<Set<number> | null> {
    let docs: Array<{ name: string; employee: string | null; purpose: string | null }>;
    try {
      docs = await this.erp.lista('Employee Advance', ['name', 'employee', 'purpose'], [['name', 'in', filas.map((f) => f.erpAdelanto!)]]);
    } catch (e) {
      this.log.warn(`No se pudo revisar los anticipos en el ERP: ${(e as Error).message}`);
      return null;
    }
    const porNombre = new Map(docs.map((d) => [d.name, d]));
    // La persona del ERP a la que se mando cada uno (la cola la guarda); si no, la de su ficha.
    const [envios, vinculos] = await Promise.all([
      this.prisma.client.erpEnvio.findMany({ where: { empresaId, clave: { in: filas.map((f) => `adelanto:${f.id}`) } }, select: { clave: true, erpEmpleado: true } }),
      this.prisma.client.erpVinculo.findMany({ where: { empleadoId: { in: [...new Set(filas.map((f) => f.empleadoId))] } }, select: { empleadoId: true, erpEmpleado: true } }),
    ]);
    const enviadoA = new Map(envios.map((e) => [e.clave, e.erpEmpleado]));
    const vinculo = new Map(vinculos.map((v) => [v.empleadoId, v.erpEmpleado]));
    const propios = new Set<number>();
    for (const f of filas) {
      const d = porNombre.get(f.erpAdelanto!);
      const persona = enviadoA.get(`adelanto:${f.id}`) || vinculo.get(f.empleadoId) || null;
      const motivo: MotivoAjeno | null = !d
        ? 'no_esta'
        : persona && d.employee !== persona
          ? 'otra_persona'
          : !(d.purpose ?? '').includes(marcaDe(f.id))
            ? 'otra_solicitud'
            : null;
      if (!motivo) {
        propios.add(f.id);
        continue;
      }
      this.log.warn(`Adelanto ${f.id}: ${f.erpAdelanto} en el ERP ${motivo === 'no_esta' ? 'ya no esta' : `es de ${motivo === 'otra_persona' ? 'otra persona' : 'otra solicitud'}`}; no se toca`);
      await this.avisarAjeno(empresaId, f, motivo);
    }
    return propios;
  }

  /** Una vez por adelanto, documento y motivo: a RRHH y a los admin. */
  private async avisarAjeno(empresaId: number, f: FilaAdelanto, motivo: MotivoAjeno): Promise<void> {
    const e = await this.prisma.client.empleado.findUnique({ where: { id: f.empleadoId }, select: { nombre: true } });
    const payload = { adelantoId: f.id, documento: f.erpAdelanto, motivo, de: e?.nombre ?? null, monto: bs(Number(f.monto)), prestamo: f.cuotas > 1 };
    await this.avisos.avisar(
      empresaId,
      await this.avisos.rrhhYAdmins(empresaId),
      'adelanto_erp_distinto',
      payload,
      (p) => p['adelantoId'] === f.id && p['documento'] === f.erpAdelanto && p['motivo'] === motivo,
    );
  }

  /**
   * Como lo cuenta el ERP (contrato E2, ADR-068): lo pagado y su fecha, cada
   * devolucion en caja y cada cuota descontada en una boleta, y el saldo. Da lo
   * mismo antes y despues de que el asiento de la planilla cite el anticipo.
   * null si ese ERP no tiene el metodo (se deduce como antes); false si el
   * ERP fallo (no se toca nada: deducir podria contar dos veces).
   */
  private async leerEstado(filas: FilaAdelanto[], zona: string, ahora: Date): Promise<Map<number, Lectura> | null | false> {
    if (Date.now() < this.sinEstadoHasta) return null;
    let estados: Record<string, EstadoAdelantoErp>;
    try {
      estados = await this.erp.estadoAdelantos(filas.map((f) => f.erpAdelanto!));
    } catch (e) {
      if (sinMetodo(e)) {
        // Se vuelve a preguntar en una hora: el ERP puede actualizarse sin reiniciar la app.
        this.sinEstadoHasta = Date.now() + 3_600_000;
        this.log.log('El ERP no tiene el estado de los anticipos (E2): se deduce de las boletas');
        return null;
      }
      this.log.warn(`No se pudo leer el estado de los anticipos: ${(e as Error).message}`);
      return false;
    }
    const dia = (fecha: string) => instanteDesdeErp(`${fecha} 12:00:00`, zona);
    const lecturas = new Map<number, Lectura>();
    for (const f of filas) {
      const d = estados[f.erpAdelanto!];
      // Si alla ya no esta, no se lee nada: no se da por anulado lo que pudo pagarse.
      if (!d) continue;
      const pagado = d.docstatus !== 2 && d.paid > 0.005;
      const estado: EstadoAdelanto = d.docstatus === 2 ? 'anulado' : pagado ? (d.balance <= 0.005 ? 'descontado' : 'pagado') : 'aprobado';
      const pagadoEn = f.pagadoEn ?? (pagado ? (d.paid_on ? dia(d.paid_on) : ahora) : null);
      const ultima = d.returns.at(-1);
      const pd = d.payment_detail;
      // La proxima cuota la dice el ERP (ADR-101); un ERP sin "plan.next" no la cambia.
      const sigue = d.plan && 'next' in d.plan ? (d.plan.next ? { mes: d.plan.next.month, monto: redondear(d.plan.next.amount) } : null) : undefined;
      lecturas.set(f.id, {
        estado,
        devuelto: pagado ? redondear(d.paid - d.balance) : Number(f.devuelto),
        erpEstado: d.status || null,
        pagadoEn,
        contabilidad: d.finance || null,
        nota: d.note || null,
        proxima: sigue,
        cuenta:
          pagadoEn && pagado
            ? {
                pagado: d.paid,
                pagadoEn,
                pago: {
                  documento: pd?.document || d.payment || null,
                  comprobante: pd?.voucher || null,
                  // El nombre corto ("BANCO FIE") si el ERP lo da; si no, la cuenta entera.
                  desde: pd?.paid_from_label || pd?.paid_from || null,
                  referencia: pd?.reference_no || null,
                },
                comprobanteDevolucion: ultima?.voucher || null,
                cuotas: d.payroll.map((c) => ({
                  adicional: c.additional_salary,
                  monto: c.amount,
                  mes: c.month,
                  boleta: c.slip,
                  fecha: c.date,
                  conNomina: c.posted,
                  asiento: c.voucher || null,
                })),
                enCaja: d.returned,
                cuandoErp: ultima ? dia(ultima.date) : ahora,
              }
            : null,
      });
    }
    return lecturas;
  }

  /** Hasta cuando no se pregunta el estado al ERP (no lo tiene). */
  private sinEstadoHasta = 0;

  /**
   * Sin el estado del ERP (antes de ADR-068): se deduce de lo que el ERP dice
   * del adelanto y de las cuotas mandadas que ya estan en boletas confirmadas.
   * null si el ERP no responde.
   */
  private async deducir(empresaId: number, filas: FilaAdelanto[], zona: string, ahora: Date): Promise<Map<number, Lectura> | null> {
    let delErp: AdelantoErp[];
    try {
      delErp = await this.leer(filas.map((f) => f.erpAdelanto!));
    } catch (e) {
      this.log.warn(`No se pudo leer el estado de los adelantos: ${(e as Error).message}`);
      return null;
    }
    const porNombre = new Map(delErp.map((d) => [d.name, d]));
    const enBoleta = await this.cuotasEnBoletas(empresaId, filas.map((f) => f.id));
    if (enBoleta === null) return null;
    const lecturas = new Map<number, Lectura>();
    for (const f of filas) {
      const d = porNombre.get(f.erpAdelanto!);
      // Si alla ya no esta, no se lee nada: no se da por anulado lo que pudo pagarse.
      if (!d) continue;
      const cuotas = enBoleta.get(f.id) ?? [];
      let estado: EstadoAdelanto = d.docstatus === 2 ? 'anulado' : estadoDesdeErp(d, Number(f.monto));
      // Lo devuelto: lo de caja (lo que el ERP cuenta, menos las boletas con Entrada de
      // Nomina, que el ERP ya cuenta) mas todo lo descontado en boletas confirmadas.
      // La planilla del mes confirma sin Entrada de Nomina, y el ERP sigue en "Pagado" (ADR-061).
      const deErp = Number(d.return_amount ?? 0) + Number(d.claimed_amount ?? 0);
      const conNomina = cuotas.filter((c) => c.conNomina).reduce((s, c) => s + c.monto, 0);
      const enCaja = Math.max(0, redondear(deErp - conNomina));
      const deBoleta = redondear(cuotas.reduce((s, c) => s + c.monto, 0));
      const devuelto = redondear(enCaja + deBoleta);
      if (estado === 'pagado' && devuelto >= Number(f.monto) - 0.005) estado = 'descontado';
      const cuandoErp = d.modified ? instanteDesdeErp(d.modified, zona) : ahora;
      // La fecha real del pago si la pantalla de contabilidad la dejo; si no, cuando cambio el adelanto.
      const fechaPago = d.custom_gx_paid_on ? instanteDesdeErp(`${d.custom_gx_paid_on} 12:00:00`, zona) : cuandoErp;
      const pagadoEn = f.pagadoEn ?? (estado === 'pagado' || estado === 'descontado' ? fechaPago : null);
      lecturas.set(f.id, {
        estado,
        devuelto,
        erpEstado: d.status || null,
        pagadoEn,
        contabilidad: d.custom_gx_finance_status || null,
        nota: d.custom_gx_finance_note || null,
        cuenta: pagadoEn ? { pagado: Number(d.paid_amount ?? f.monto), pagadoEn, pago: SIN_PAGO, comprobanteDevolucion: null, cuotas, enCaja, cuandoErp } : null,
      });
    }
    return lecturas;
  }

  /** Los adelantos del ERP, con lo de contabilidad si ese ERP ya lo tiene (ADR-068). */
  private async leer(nombres: string[]): Promise<AdelantoErp[]> {
    const base = ['name', 'docstatus', 'status', 'paid_amount', 'return_amount', 'claimed_amount', 'modified'];
    const filtro: Array<[string, string, unknown]> = [['name', 'in', nombres]];
    if (this.conContabilidad !== false) {
      try {
        const filas = await this.erp.lista<AdelantoErp>('Employee Advance', [...base, ...CAMPOS_CONTABILIDAD], filtro);
        this.conContabilidad = true;
        return filas;
      } catch (e) {
        // Un ERP sin la pantalla de contabilidad no conoce esos campos: se lee lo de siempre.
        if (!(e instanceof ErrorDelErp) || !/custom_gx_|field|column|campo/i.test(e.message)) throw e;
        this.conContabilidad = false;
        this.log.log('El ERP no tiene la aceptación de contabilidad de los anticipos: se lee solo el pago');
      }
    }
    return this.erp.lista<AdelantoErp>('Employee Advance', base, filtro);
  }

  /** Si el ERP tiene los campos de contabilidad; null mientras no se sepa. */
  private conContabilidad: boolean | null = null;

  /**
   * El asiento del pago y de cada cuota llega del ERP despues de anotados
   * (ADR-101): lo ya anotado se completa con el comprobante, sin tocar montos
   * ni fechas. Solo escribe lo que cambio.
   */
  private async completarAsientos(movimientos: Prisma.AdelantoMovimientoCreateManyInput[]): Promise<void> {
    const conAsiento = movimientos.filter((m) => m.tipo === 'pago' || m.tipo === 'cuota_descontada');
    if (!conAsiento.length) return;
    const anotados = await this.prisma.client.adelantoMovimiento.findMany({
      where: { adelantoId: { in: [...new Set(conAsiento.map((m) => m.adelantoId))] }, tipo: { in: ['pago', 'cuota_descontada'] } },
      select: { id: true, adelantoId: true, clave: true, documento: true, comprobante: true, desde: true, referencia: true, detalle: true },
    });
    const porClave = new Map(anotados.map((a) => [`${a.adelantoId}|${a.clave}`, a]));
    for (const m of conAsiento) {
      const a = porClave.get(`${m.adelantoId}|${m.clave}`);
      if (!a) continue;
      const nuevo = { documento: m.documento ?? null, comprobante: m.comprobante ?? null, desde: m.desde ?? null, referencia: m.referencia ?? null, detalle: m.detalle ?? null };
      // Lo que ya tenia su asiento no lo pierde si el ERP deja de darlo.
      if (!nuevo.comprobante && a.comprobante) continue;
      if (Object.entries(nuevo).every(([k, v]) => a[k as keyof typeof nuevo] === v)) continue;
      await this.prisma.client.adelantoMovimiento.update({ where: { id: a.id }, data: nuevo });
    }
  }

  /**
   * Avisa en la campana lo que decidio el ERP antes de pagar (ADR-068): a la
   * persona, y si lo observo o lo rechazo, tambien a quien lo aprobo en RRHH.
   */
  private async avisarContabilidad(
    f: { id: number; empresaId: number; empleadoId: number; solicitadoPorId: number; resueltoPorId: number | null },
    contabilidad: string,
    nota: string | null,
  ): Promise<void> {
    const persona = await this.prisma.client.usuario.findFirst({ where: { empleadoId: f.empleadoId, activo: true }, select: { id: true } });
    const ids = new Set<number>();
    if (persona) ids.add(persona.id);
    else ids.add(f.solicitadoPorId);
    if (AVISO_CONTABILIDAD[contabilidad] === 'ambos' && f.resueltoPorId) ids.add(f.resueltoPorId);
    await this.prisma.client.notificacionOutbox.createMany({
      data: [...ids].map((usuarioId) => ({
        empresaId: f.empresaId,
        canal: 'inapp' as const,
        usuarioId,
        destinatario: String(usuarioId),
        plantilla: 'adelanto_contabilidad',
        payload: { adelantoId: f.id, estado: contabilidad, nota },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  /**
   * Lo que el estado de cuenta todavia no tiene (ADR-064): el pago, cada cuota
   * mandada, cada cuota descontada en una boleta confirmada y lo devuelto en
   * caja. La clave hace que volver a mirar no anote dos veces. Lo nuevo se
   * avisa, y despues se mira que cada cuenta cuadre (ADR-068).
   */
  private async anotarCuenta(
    empresaId: number,
    lista: Array<{ f: { id: number; erpAdelanto: string | null }; v: DatosCuenta }>,
  ): Promise<void> {
    if (!lista.length) return;
    const ids = lista.map((x) => x.f.id);
    const [mandadas, devueltos] = await Promise.all([
      this.prisma.client.descuentoMes.findMany({
        where: { empresaId, concepto: 'adelanto', adelantoId: { in: ids }, erpDocumento: { not: null }, estado: { in: ['enviado', 'fuera'] } },
        select: { adelantoId: true, mes: true, enviado: true, erpDocumento: true, enviadoEn: true },
      }),
      this.prisma.client.adelantoMovimiento.groupBy({ by: ['adelantoId'], where: { adelantoId: { in: ids }, tipo: 'devolucion' }, _sum: { monto: true } }),
    ]);
    const yaDevuelto = new Map(devueltos.map((x) => [x.adelantoId, Number(x._sum.monto ?? 0)]));
    const movimientos: Prisma.AdelantoMovimientoCreateManyInput[] = [];
    for (const { f, v } of lista) {
      const nuevaCaja = redondear(v.enCaja - (yaDevuelto.get(f.id) ?? 0));
      movimientos.push(
        { empresaId, adelantoId: f.id, tipo: 'pago', clave: 'pago', fecha: v.pagadoEn, monto: v.pagado, ...movimientoDePago(f.erpAdelanto, v.pago) },
        ...mandadas
          .filter((m) => m.adelantoId === f.id)
          .map((m) => ({
            empresaId,
            adelantoId: f.id,
            tipo: 'cuota_mandada',
            clave: `mandada:${m.erpDocumento}`,
            fecha: m.enviadoEn ?? new Date(),
            monto: Number(m.enviado ?? 0),
            mes: m.mes,
            documento: m.erpDocumento,
            detalle: `Mandada a la planilla de ${mesTexto(m.mes)}`,
          })),
        ...v.cuotas.map((c) => ({
          empresaId,
          adelantoId: f.id,
          tipo: 'cuota_descontada',
          clave: `boleta:${c.adicional}`,
          fecha: new Date(`${c.fecha}T12:00:00Z`),
          monto: c.monto,
          mes: c.mes,
          documento: c.boleta,
          comprobante: c.asiento ?? null,
          detalle: `Descontada en la boleta de ${mesTexto(c.mes)}`,
        })),
        ...(nuevaCaja > 0.005
          ? [
              {
                empresaId,
                adelantoId: f.id,
                tipo: 'devolucion',
                clave: `devolucion:${v.enCaja.toFixed(2)}`,
                fecha: v.cuandoErp,
                monto: nuevaCaja,
                documento: f.erpAdelanto,
                comprobante: v.comprobanteDevolucion,
                detalle: 'Devuelto en caja o banco (ERP)',
              },
            ]
          : []),
      );
    }
    await this.completarAsientos(movimientos);
    // Solo vuelve lo que se anoto ahora: dos lecturas a la vez no avisan dos veces.
    const nuevos = await this.prisma.client.adelantoMovimiento.createManyAndReturn({
      data: movimientos,
      skipDuplicates: true,
      select: { adelantoId: true, tipo: true, monto: true, mes: true, documento: true, comprobante: true, desde: true, referencia: true },
    });
    const cuentas = await this.revisarCuentas(empresaId, ids);
    await this.avisarMovimientos(
      empresaId,
      nuevos.filter((m) => SE_AVISA.includes(m.tipo as TipoMovimiento)),
      cuentas,
    );
  }

  /**
   * El estado de cuenta de cada adelanto contra lo que dice el adelanto (lo
   * que el ERP pago menos lo devuelto). Si no cuadra al centavo, avisa a RRHH
   * y a los admin una vez por diferencia. Devuelve cada cuenta, para los avisos.
   */
  private async revisarCuentas(empresaId: number, ids: number[]): Promise<Map<number, CuentaRevisada>> {
    const cuentas = new Map<number, CuentaRevisada>();
    for (const { a, cuenta, cuadra, esperado } of await this.cuentasDe(ids)) {
      cuentas.set(a.id, { empleadoId: a.empleadoId, nombre: a.empleado.nombre, prestamo: a.cuotas > 1, debe: cuenta.debe });
      if (cuadra) continue;
      this.log.warn(`Adelanto ${a.id}: el estado de cuenta no cuadra (debe ${cuenta.debe}, el ERP dice ${esperado})`);
      const payload = {
        adelantoId: a.id,
        de: a.empleado.nombre,
        prestamo: a.cuotas > 1,
        debe: bs(cuenta.debe),
        esperado: bs(esperado),
        monto: bs(Number(a.monto)),
        pagado: bs(cuenta.pagado),
      };
      await this.avisos.avisar(
        empresaId,
        await this.avisos.rrhhYAdmins(empresaId),
        'adelanto_no_cuadra',
        payload,
        (p) => p['adelantoId'] === a.id && p['debe'] === payload.debe && p['esperado'] === payload.esperado && p['pagado'] === payload.pagado,
      );
    }
    return cuentas;
  }

  /**
   * De estos adelantos, los del ERP cuyo estado de cuenta no cuadra con lo que
   * dice el adelanto (ADR-068): no se descuentan hasta revisarlos.
   */
  async sinCuadrar(ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    return new Set((await this.cuentasDe(ids)).filter((x) => x.a.erpAdelanto && !x.cuadra).map((x) => x.a.id));
  }

  /** El estado de cuenta de cada adelanto y si cuadra con lo que dice el adelanto (lo pagado menos lo devuelto). */
  private async cuentasDe(ids: number[]) {
    const [adelantos, movimientos] = await Promise.all([
      this.prisma.client.adelanto.findMany({
        where: { id: { in: ids } },
        select: { id: true, empleadoId: true, monto: true, devuelto: true, estado: true, cuotas: true, erpAdelanto: true, empleado: { select: { nombre: true } } },
      }),
      this.prisma.client.adelantoMovimiento.findMany({ where: { adelantoId: { in: ids } } }),
    ]);
    return adelantos.map((a) => {
      const cuenta = estadoDeCuenta(
        movimientos
          .filter((m) => m.adelantoId === a.id)
          .map((m) => ({ tipo: m.tipo as TipoMovimiento, fecha: m.fecha.toISOString(), monto: Number(m.monto), mes: m.mes })),
      );
      const pagado = a.estado === 'pagado' || a.estado === 'descontado';
      return {
        a,
        cuenta,
        cuadra: cuadra(cuenta, { monto: Number(a.monto), devuelto: Number(a.devuelto), pagado }),
        esperado: pagado ? redondear(Number(a.monto) - Number(a.devuelto)) : 0,
      };
    });
  }

  /**
   * Cada pago, devolucion y cuota descontada nueva (ADR-068): a la persona,
   * con lo que le queda por devolver, y a RRHH. Las cuotas de un mismo mes van
   * a RRHH en un solo aviso.
   */
  private async avisarMovimientos(
    empresaId: number,
    nuevos: Array<{
      adelantoId: number;
      tipo: string;
      monto: Prisma.Decimal;
      mes: string | null;
      documento: string | null;
      comprobante: string | null;
      desde: string | null;
      referencia: string | null;
    }>,
    cuentas: Map<number, CuentaRevisada>,
  ): Promise<void> {
    if (!nuevos.length) return;
    const rrhh = await this.avisos.conPermiso(empresaId, 'descuentos.gestionar');
    const cuotasDelMes = new Map<string, Array<{ nombre: string; monto: number }>>();
    for (const m of nuevos) {
      const c = cuentas.get(m.adelantoId);
      if (!c) continue;
      const monto = Number(m.monto);
      // El pago dice de donde salio y con que Nº (ADR-101), para que la persona lo reconozca.
      const base = {
        adelantoId: m.adelantoId,
        tipo: m.tipo,
        monto: bs(monto),
        prestamo: c.prestamo,
        documento: m.comprobante ?? m.documento,
        ...(m.tipo === 'pago' ? { desde: m.desde, referencia: m.referencia } : {}),
      };
      const persona = await this.avisos.dePersona(c.empleadoId);
      if (persona) {
        await this.avisos.avisar(empresaId, [persona], 'adelanto_movimiento', {
          ...base,
          ...(m.mes ? { mes: m.mes, mesTexto: mesTexto(m.mes) } : {}),
          debe: bs(Math.max(0, c.debe)),
          saldado: c.debe <= 0.005,
        });
      }
      if (m.tipo === 'cuota_descontada' && m.mes) {
        const lista = cuotasDelMes.get(m.mes) ?? [];
        lista.push({ nombre: c.nombre, monto });
        cuotasDelMes.set(m.mes, lista);
      } else {
        await this.avisos.avisar(empresaId, rrhh.filter((id) => id !== persona), 'adelanto_movimiento_rrhh', { ...base, de: c.nombre });
      }
    }
    for (const [mes, cuotas] of cuotasDelMes) {
      await this.avisos.avisar(empresaId, rrhh, 'adelanto_movimiento_rrhh', {
        tipo: 'cuotas',
        mes,
        mesTexto: mesTexto(mes),
        cantidad: cuotas.length,
        total: bs(redondear(cuotas.reduce((s, x) => s + x.monto, 0))),
        nombres: cuotas.slice(0, 3).map((x) => x.nombre),
      });
    }
  }

  /** Anota un movimiento que vio la app (lo marco RRHH sin ERP, o se mando una cuota). Si ya estaba, no lo repite. */
  async anotar(empresaId: number, adelantoId: number, m: Omit<Prisma.AdelantoMovimientoCreateManyInput, 'empresaId' | 'adelantoId'>): Promise<void> {
    await this.prisma.client.adelantoMovimiento.createMany({ data: [{ empresaId, adelantoId, ...m }], skipDuplicates: true });
  }

  /** Por adelanto, las cuotas que la app mando y ya estan en una boleta confirmada; null si el ERP no responde. */
  private async cuotasEnBoletas(empresaId: number, adelantoIds: number[]): Promise<Map<number, CuotaEnBoleta[]> | null> {
    const mandados = await this.prisma.client.descuentoMes.findMany({
      where: { empresaId, concepto: 'adelanto', estado: 'enviado', adelantoId: { in: adelantoIds }, erpDocumento: { not: null } },
      select: { adelantoId: true, erpDocumento: true, enviado: true, mes: true },
    });
    const porAdelanto = new Map<number, CuotaEnBoleta[]>();
    if (!mandados.length) return porAdelanto;
    let enBoleta: Map<string, { boleta: string; fecha: string; conNomina: boolean }>;
    try {
      enBoleta = await this.erp.adicionalesEnBoleta(mandados.map((m) => m.erpDocumento!));
    } catch (e) {
      // Sin saber que se desconto, no se toca nada (mejor que dar por pagado de menos).
      this.log.warn(`No se pudo ver si los adelantos ya estan en una boleta: ${(e as Error).message}`);
      return null;
    }
    for (const m of mandados) {
      const b = enBoleta.get(m.erpDocumento!);
      if (!b) continue;
      const lista = porAdelanto.get(m.adelantoId!) ?? [];
      lista.push({ adicional: m.erpDocumento!, monto: Number(m.enviado ?? 0), mes: m.mes, ...b });
      porAdelanto.set(m.adelantoId!, lista);
    }
    return porAdelanto;
  }
}

/** Un adelanto en curso, como esta en la app. */
type FilaAdelanto = Prisma.AdelantoGetPayload<Record<string, never>>;

/** Por que un documento del ERP no es el que la app mando. */
type MotivoAjeno = 'no_esta' | 'otra_persona' | 'otra_solicitud';

/** Lo que los avisos necesitan de cada cuenta revisada. */
interface CuentaRevisada {
  empleadoId: number;
  nombre: string;
  prestamo: boolean;
  /** Lo que debe segun el estado de cuenta. */
  debe: number;
}

/** Como quedo un adelanto despues de mirar el ERP. */
interface Lectura {
  estado: EstadoAdelanto;
  devuelto: number;
  erpEstado: string | null;
  pagadoEn: Date | null;
  contabilidad: string | null;
  nota: string | null;
  /** La proxima cuota segun el ERP (ADR-101): null sin saldo; undefined si ese ERP no la da. */
  proxima?: { mes: string; monto: number } | null;
  cuenta: DatosCuenta | null;
}

/** Lo que el estado de cuenta necesita saber de un adelanto, al leerlo del ERP. */
interface DatosCuenta {
  pagado: number;
  pagadoEn: Date;
  /** El pago de Tesoreria y su asiento (ADR-101). */
  pago: PagoErp;
  /** El comprobante (CE o CI) de la ultima devolucion en caja o banco. */
  comprobanteDevolucion: string | null;
  cuotas: CuotaEnBoleta[];
  enCaja: number;
  cuandoErp: Date;
}

/** Una cuota que ya entro en una boleta confirmada. */
interface CuotaEnBoleta {
  adicional: string;
  monto: number;
  mes: string;
  boleta: string;
  fecha: string;
  conNomina: boolean;
  /** El asiento de la planilla que la cobro (el CT); null si el ERP no lo da. */
  asiento?: string | null;
}

/**
 * El pago de Tesoreria como lo da el ERP (ADR-101): el documento de pago, su
 * comprobante (el asiento), la caja o el banco de donde salio y el numero de
 * la transferencia. Un ERP que no lo da deja todo en null.
 */
interface PagoErp {
  documento: string | null;
  comprobante: string | null;
  desde: string | null;
  referencia: string | null;
}

const SIN_PAGO: PagoErp = { documento: null, comprobante: null, desde: null, referencia: null };

/** El pago en el estado de cuenta: el documento de pago, su asiento y de donde salio. */
function movimientoDePago(
  adelanto: string | null,
  p: PagoErp,
): { documento: string | null; comprobante: string | null; desde: string | null; referencia: string | null; detalle: string } {
  const desde = p.desde ? ` desde ${p.desde}` : '';
  const referencia = p.referencia ? `, Nº ${p.referencia}` : '';
  return {
    documento: p.documento ?? adelanto,
    comprobante: p.comprobante,
    desde: p.desde,
    referencia: p.referencia,
    detalle: `Pagado por Tesorería${desde}${referencia}`,
  };
}

const redondear = (n: number) => Math.round(n * 100) / 100;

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
