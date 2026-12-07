import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  ESTADOS_ADELANTO,
  ciudadDeSucursal,
  cuotasDeLaCarta,
  estadoAdelantoTexto,
  MOTIVOS_SIN_ADELANTO,
  REGLAS_ADELANTO,
  REGLAS_FINIQUITO,
  cuadra,
  dentroDelLimite,
  estadoDeCuenta,
  type TipoMovimiento,
  deudaAdelantos,
  limiteAdelanto,
  montoEnLetras,
  motivoPedidoFinanzas,
  planDeCuotas,
  type Elegibilidad,
  type EstadoAdelanto,
  type LimiteAdelanto,
} from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { FiniquitoService } from '../kardex/finiquito.service';
import { ErpAdelantosService } from '../integraciones/erp-adelantos.service';
import { ErpColaService } from '../integraciones/erp-cola.service';
import { ErpnextCliente, ErrorDelErp, sinMetodo } from '../integraciones/erpnext.cliente';
import { erpActivo } from '../integraciones/ajuste-erp';
import { FICHA_FOTO, fotoDeEmpleado } from '../fichas/foto-perfil';
import { ReglasFinanzasService } from './reglas-finanzas.service';

/** El tope de hoy con lo que hace falta para las reglas de RR.HH. (ADR-074). */
interface ContextoLimite {
  limite: LimiteAdelanto;
  /** El tope del prestamo con `topeIndemnizacion` (2026-12-07): el menor entre 3 sueldos y la indemnizacion. */
  limitePrestamo: LimiteAdelanto;
  /** La ultima sancion escrita que publica el ERP, o null. */
  sancion: string | null;
  hoy: string;
  fechaIngreso: string | null;
  sueldo: number | null;
}

const INCLUIR = {
  empleado: { select: { id: true, nombre: true, area: { select: { nombre: true } }, sucursal: { select: { codigo: true } }, ...FICHA_FOTO } },
  resueltoPor: { select: { nombreCompleto: true, email: true } },
  rrhhRespuestaPor: { select: { nombreCompleto: true, email: true } },
  // La carta firmada (ADR-102), sin los bytes
  carta: { select: { subido: true, nombreArchivo: true, mime: true, tamano: true, subidoPor: { select: { nombreCompleto: true, email: true } } } },
} satisfies Prisma.AdelantoInclude;

/** La carta firmada (ADR-102): una foto o un PDF, como la hoja de los permisos. */
const MIMES_CARTA = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_CARTA_BYTES = 5 * 1024 * 1024;

/** El cargo del ERP a quien va la carta (ADR-102): si nadie o varios lo tienen, va al cargo sin nombre. */
const CARGO_DESTINATARIO = 'Jefe de RRHH';
const CARGO_DESTINATARIO_TEXTO = 'Jefe de Recursos Humanos';

/** La razon social, como en el recibo y las hojas. */
const RAZON_SOCIAL = 'GEMMATEX TEXBOL S.R.L.';

type Fila = Prisma.AdelantoGetPayload<{ include: typeof INCLUIR }>;

/** Lo que se muestra del tope: a la persona y al admin con numeros; a RRHH, solo si entra. */
export interface LimiteDto {
  puede: boolean;
  motivo: string | null;
  desde: string | null;
  disponible: number;
  debe: number;
  enTramite: number;
}

const bs = (n: number) => `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Adelantos de sueldo (fase 7b, ADR-059). La persona lo pide hasta el tope
 * (el menor entre 3 sueldos y su finiquito estimado, menos lo que debe y lo
 * que ya pidio) y desde los 90 dias de trabajo. Lo ven RRHH y el admin, y lo
 * aprueba RRHH. Aprobado, va al ERP y Tesoreria lo paga directo (ADR-068, ADR-101); sin ERP, RRHH
 * marca a mano cuando se pago y cuando se desconto.
 */
@Injectable()
export class AdelantosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
    private readonly finiquito: FiniquitoService,
    private readonly adelantosErp: ErpAdelantosService,
    private readonly cola: ErpColaService,
    private readonly erp: ErpnextCliente,
    private readonly reglas: ReglasFinanzasService,
  ) {}

  // ---------- la persona ----------

  async mio(u: UsuarioSesion) {
    const puedePedir = tiene(u, 'adelantos.pedir') || tiene(u, 'prestamos.pedir');
    const soloPrestamos = !tiene(u, 'adelantos.pedir');
    if (!u.empleadoId) return { puedePedir: false, cuotasMaximas: 1, soloPrestamos, limite: null, elegibilidad: null, adelantos: [], sinEmpleado: true };
    let limite: LimiteDto | null = null;
    let elegibilidad: Elegibilidad | null = null;
    if (puedePedir) {
      const ctx = await this.contextoLimite(u.empresaId, u.empleadoId);
      limite = this.limiteDto(ctx.limite);
      elegibilidad = await this.elegibilidadDe(u.empresaId, u.empleadoId, ctx);
    }
    // Hasta cuantas cuotas: 1 si solo pide adelantos (ADR-062); si las reglas de RR.HH. mandan, las suyas (ADR-074).
    const cuotasMaximas = !tiene(u, 'prestamos.pedir') ? 1 : (elegibilidad?.conReglas ? elegibilidad.prestamo.cuotasMaximas : REGLAS_ADELANTO.cuotasMaximas);
    const filas = await this.prisma.client.adelanto.findMany({
      where: { empresaId: u.empresaId, empleadoId: u.empleadoId },
      include: INCLUIR,
      orderBy: { id: 'desc' },
      take: 50,
    });
    return { puedePedir, cuotasMaximas, soloPrestamos, limite, elegibilidad, adelantos: await this.dtos(u.empresaId, filas), sinEmpleado: false };
  }

  /** Que puede pedir hoy la persona conectada (brief 7.8, ADR-074). */
  async elegibilidad(u: UsuarioSesion): Promise<Elegibilidad | null> {
    if (!u.empleadoId) return null;
    const ctx = await this.contextoLimite(u.empresaId, u.empleadoId);
    return this.elegibilidadDe(u.empresaId, u.empleadoId, ctx);
  }

  async pedir(u: UsuarioSesion, input: { monto: number; motivo: string; cuotas?: number }) {
    const cuotas = input.cuotas ?? 1;
    if (cuotas > 1 && !tiene(u, 'prestamos.pedir')) throw new ForbiddenException('Todavía no tienes habilitado pedir préstamos en cuotas');
    if (cuotas === 1 && !tiene(u, 'adelantos.pedir')) throw new ForbiddenException('Todavía no tienes habilitado pedir adelantos');
    const empleadoId = u.empleadoId;
    if (!empleadoId) throw new BadRequestException('Tu cuenta no está vinculada a un empleado');
    const monto = Math.round(input.monto * 100) / 100;
    const ctx = await this.contextoLimite(u.empresaId, empleadoId);
    const base = ctx.limite;
    // Las reglas de RR.HH. (ADR-074) se revisan de nuevo al recibir el pedido; apagadas, las de siempre.
    const el = await this.elegibilidadDe(u.empresaId, empleadoId, ctx);
    if (el.conReglas) {
      const porQueNo = motivoPedidoFinanzas(el, monto, cuotas);
      if (porQueNo) throw new BadRequestException(porQueNo);
    } else if (cuotas > REGLAS_ADELANTO.cuotasMaximas) {
      throw new BadRequestException(`Hasta ${REGLAS_ADELANTO.cuotasMaximas} cuotas`);
    }
    // Con `topeIndemnizacion`, el prestamo se mide contra la indemnizacion (2026-12-07).
    const baseDelPedido = cuotas > 1 && el.conReglas && el.prestamo.topeIndemnizacion ? ctx.limitePrestamo : base;
    const nuevo = await this.prisma.client.$transaction(async (tx) => {
      // Dos pedidos a la vez no pueden pasar el tope entre los dos.
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(59, ${empleadoId}::int)`;
      const l = await this.recalcular(tx, u.empresaId, empleadoId, baseDelPedido);
      if (!l.puede) throw new BadRequestException(this.textoMotivo(l));
      if (!dentroDelLimite(monto, l)) throw new BadRequestException(`Puedes pedir hasta ${bs(l.disponible)}`);
      return tx.adelanto.create({
        data: { empresaId: u.empresaId, empleadoId, monto, cuotas, motivo: input.motivo.trim(), solicitadoPorId: u.id },
        include: INCLUIR,
      });
    });
    await this.auditar(u, nuevo.id, 'adelanto.pedir', { empleadoId, monto, cuotas });
    await this.avisarAprobadores(u.empresaId, nuevo.id, nuevo.empleado.nombre);
    return (await this.dtos(u.empresaId, [nuevo]))[0]!;
  }

  async cancelar(u: UsuarioSesion, id: number) {
    const a = await this.obtener(u.empresaId, id);
    if (a.empleadoId !== u.empleadoId) throw new ForbiddenException('Solo quien lo pidió puede cancelarlo');
    if (a.estado !== 'solicitado') throw new BadRequestException('Solo se cancela un pedido que todavía no se aprobó');
    const r = await this.prisma.client.adelanto.update({ where: { id }, data: { estado: 'cancelado' }, include: INCLUIR });
    await this.auditar(u, id, 'adelanto.cancelar');
    return (await this.dtos(u.empresaId, [r]))[0]!;
  }

  /**
   * El detalle de un anticipo o prestamo (ADR-063), para su pagina en
   * Solicitudes: lo ve quien lo pidio, y RRHH y el admin. Trae lo que se
   * desconto en cada planilla y, para quien lo resuelve, si entra en el tope.
   */
  async detalle(u: UsuarioSesion, id: number) {
    const gestor = tiene(u, 'adelantos.ver') || tiene(u, 'adelantos.aprobar');
    const a = await this.prisma.client.adelanto.findFirst({ where: { id, empresaId: u.empresaId }, include: INCLUIR });
    // Uno ajeno no existe para quien no lo puede ver: no se dice si existe.
    if (!a || (a.empleadoId !== u.empleadoId && !gestor)) throw new NotFoundException('Solicitud no encontrada');
    if (a.erpAdelanto) {
      await this.adelantosErp.refrescar(u.empresaId, [a.empleadoId]);
    }
    const fila = (await this.prisma.client.adelanto.findFirst({ where: { id }, include: INCLUIR }))!;
    const dto = (await this.dtos(u.empresaId, [fila]))[0]!;
    const descuentos = await this.prisma.client.descuentoMes.findMany({
      where: { empresaId: u.empresaId, concepto: 'adelanto', adelantoId: id, estado: { in: ['enviado', 'error'] } },
      select: { mes: true, enviado: true, erpDocumento: true, estado: true },
      orderBy: { mes: 'asc' },
    });
    const propio = fila.empleadoId === u.empleadoId;
    const aprueba = tiene(u, 'adelantos.aprobar');
    let limite: { entra: boolean; motivo: string | null; tope?: number; disponible?: number } | null = null;
    let debe: number | null = null;
    if (gestor) {
      const todas = await this.prisma.client.adelanto.findMany({
        where: { empresaId: u.empresaId, empleadoId: fila.empleadoId, estado: { in: ['aprobado', 'pagado'] } },
        select: { estado: true, monto: true, devuelto: true },
      });
      debe = deudaAdelantos(todas.map(paraDeuda)).debe;
      if (fila.estado === 'solicitado') {
        const l = await this.limite(u.empresaId, fila.empleadoId, fila.cuotas).catch(() => sinLimite());
        const entra = entraSinEste(l, Number(fila.monto));
        limite = {
          entra,
          motivo: entra ? null : this.textoMotivoRrhh(l),
          ...(tiene(u, 'sueldos.ver') ? { tope: l.tope, disponible: l.disponible } : {}),
        };
      }
    }
    const envio = await this.prisma.client.erpEnvio.findUnique({ where: { empresaId_clave: { empresaId: u.empresaId, clave: `adelanto:${id}` } } });
    const manual = !fila.erpAdelanto && (!envio || envio.estado === 'error');
    // El estado de cuenta (ADR-064): lo que paso con la plata, y si cuadra con el adelanto.
    const movimientos = await this.prisma.client.adelantoMovimiento.findMany({ where: { adelantoId: id }, orderBy: [{ fecha: 'asc' }, { id: 'asc' }] });
    const cuenta = estadoDeCuenta(
      movimientos.map((m) => ({
        tipo: m.tipo as TipoMovimiento,
        fecha: m.fecha.toISOString(),
        monto: Number(m.monto),
        mes: m.mes,
        documento: m.documento,
        comprobante: m.comprobante,
        desde: m.desde,
        referencia: m.referencia,
        detalle: m.detalle,
      })),
    );
    const pagado = ['pagado', 'descontado'].includes(fila.estado);
    // El pago de Tesoreria con su asiento y la proxima cuota (ADR-101): lo que muestran el detalle de la web y la app.
    const filaPago = movimientos.find((m) => m.tipo === 'pago');
    // Para el recibo que firma al recibir la plata (ADR-068): el carnet vive en el ERP y va en blanco.
    const datos = await this.prisma.client.empleado.findUnique({
      where: { id: fila.empleadoId },
      select: { pin: true, sucursal: { select: { nombre: true, codigo: true } }, ficha: { select: { cargo: true } } },
    });
    // Lo aprobado por RR.HH. va directo a Tesoreria (ADR-101): se puede pagar desde que esta en el ERP,
    // salvo que Tesoreria lo tenga observado.
    const aceptado = fila.estado === 'aprobado' && ((!!fila.erpAdelanto && fila.erpContabilidad !== 'Observado') || manual);
    // La carta para firmar (ADR-102): la descargan quien lo pidio y RR.HH.
    const paraLaCarta = propio || gestor ? await this.paraLaCarta(u.empresaId, fila) : null;
    return {
      ...dto,
      solicitadoPor: null,
      paraLaCarta,
      debe,
      limite,
      recibo: datos
        ? { pin: datos.pin, sucursal: datos.sucursal.nombre || datos.sucursal.codigo, cargo: datos.ficha?.cargo ?? null, montoLetras: montoEnLetras(Number(fila.monto)) }
        : null,
      cuenta: { ...cuenta, cuadra: cuadra(cuenta, { monto: Number(fila.monto), devuelto: Number(fila.devuelto), pagado }) },
      pago: filaPago
        ? {
            fecha: filaPago.fecha.toISOString(),
            monto: Number(filaPago.monto),
            documento: filaPago.documento,
            comprobante: filaPago.comprobante,
            desde: filaPago.desde,
            referencia: filaPago.referencia,
          }
        : null,
      proximaCuota: fila.proximaCuotaMes && cuenta.debe > 0.005 ? { mes: fila.proximaCuotaMes, monto: Number(fila.proximaCuotaMonto ?? 0) } : null,
      descuentos: descuentos.map((d) => ({ mes: d.mes, monto: Number(d.enviado ?? 0), documento: d.erpDocumento, estado: d.estado })),
      puede: {
        aprobar: aprueba && fila.estado === 'solicitado' && !propio,
        rechazar: aprueba && fila.estado === 'solicitado' && !propio,
        cancelar: propio && fila.estado === 'solicitado',
        // La carta se sube (o se cambia) mientras no se resuelve: quien lo pidio, o RR.HH. con la de papel (ADR-102)
        subirCarta: fila.estado === 'solicitado' && (propio || aprueba),
        marcarPagado: aprueba && manual && fila.estado === 'aprobado',
        marcarDescontado: aprueba && manual && (fila.estado === 'aprobado' || fila.estado === 'pagado'),
        // Lo que Tesoreria observo lo responde RRHH, y no el suyo (ADR-068, ADR-101)
        responder: aprueba && !propio && fila.estado === 'aprobado' && fila.erpContabilidad === 'Observado',
        // El recibo se imprime cuando ya se puede pagar, y despues como copia
        recibo: (propio || gestor) && (aceptado || pagado),
      },
    };
  }

  // ---------- RRHH y el admin ----------

  /**
   * Las solicitudes de todos. RRHH ve si cada pedido entra en el tope, sin el
   * tope ni el sueldo; el admin (`sueldos.ver`) ve tambien los numeros.
   */
  async listar(u: UsuarioSesion, filtro: { estado?: EstadoAdelanto }) {
    if (!tiene(u, 'adelantos.ver') && !tiene(u, 'adelantos.aprobar')) throw new ForbiddenException('Los adelantos los ven RR.HH. y el admin');
    await this.adelantosErp.refrescar(u.empresaId);
    const filas = await this.prisma.client.adelanto.findMany({
      where: { empresaId: u.empresaId, ...(filtro.estado ? { estado: filtro.estado } : {}) },
      include: INCLUIR,
      orderBy: { id: 'desc' },
      take: 300,
    });
    const dtos = await this.dtos(u.empresaId, filas);
    const conNumeros = tiene(u, 'sueldos.ver');

    // Lo que debe cada persona, de lo que hay en la app.
    const ids = [...new Set(filas.map((f) => f.empleadoId))];
    const todas = await this.prisma.client.adelanto.findMany({
      where: { empresaId: u.empresaId, empleadoId: { in: ids }, estado: { in: ['aprobado', 'pagado'] } },
      select: { empleadoId: true, estado: true, monto: true, devuelto: true },
    });
    const debePor = new Map<number, number>();
    for (const id of ids) {
      debePor.set(id, deudaAdelantos(todas.filter((t) => t.empleadoId === id).map(paraDeuda)).debe);
    }

    // Si entra en el tope: solo para los pedidos que esperan, uno por persona y tipo (el prestamo puede tener el suyo).
    const limites = new Map<string, LimiteAdelanto>();
    const claveLimite = (f: { empleadoId: number; cuotas: number }) => `${f.empleadoId}:${f.cuotas > 1 ? 'p' : 'a'}`;
    for (const f of filas.filter((x) => x.estado === 'solicitado')) {
      if (!limites.has(claveLimite(f))) limites.set(claveLimite(f), await this.limite(u.empresaId, f.empleadoId, f.cuotas).catch(() => sinLimite()));
    }
    return dtos.map((d, i) => {
      const f = filas[i]!;
      const l = limites.get(claveLimite(f));
      const entra = f.estado === 'solicitado' && l ? entraSinEste(l, d.monto) : null;
      return {
        ...d,
        debe: debePor.get(f.empleadoId) ?? 0,
        limite: entra === null ? null : entra ? 'dentro' : 'pasa',
        motivoLimite: entra === false && l ? this.textoMotivoRrhh(l) : null,
        ...(conNumeros && l ? { tope: l.tope, disponible: l.disponible } : {}),
      };
    });
  }

  async aprobar(u: UsuarioSesion, id: number) {
    this.exigirAprobar(u);
    const a = await this.obtener(u.empresaId, id);
    if (a.estado !== 'solicitado') throw new BadRequestException(`El adelanto ya está ${ESTADOS_ADELANTO[a.estado].toLowerCase()}`);
    if (a.empleadoId === u.empleadoId) throw new ForbiddenException('No puedes aprobar tu propio adelanto');
    // Sin la carta firmada no se aprueba (ADR-102): la autorizacion del descuento queda por escrito.
    const carta = await this.prisma.client.adelantoCarta.findUnique({ where: { adelantoId: id }, select: { adelantoId: true } });
    if (!carta) throw new BadRequestException('Falta la carta firmada: que la suba quien lo pidió, o súbela tú si te la dio en papel');
    const base = await this.limite(u.empresaId, a.empleadoId, a.cuotas);
    const r = await this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(59, ${a.empleadoId}::int)`;
      const actual = await tx.adelanto.findUnique({ where: { id } });
      if (actual?.estado !== 'solicitado') throw new BadRequestException('El adelanto ya se resolvió');
      const l = await this.recalcular(tx, u.empresaId, a.empleadoId, base, id);
      if (!dentroDelLimite(Number(a.monto), l)) {
        throw new BadRequestException(`Pasa el límite de lo que puede deber: no se puede aprobar. ${this.textoMotivoRrhh(l)}`);
      }
      return tx.adelanto.update({
        where: { id },
        data: { estado: 'aprobado', resueltoPorId: u.id, resueltoEn: new Date() },
        include: INCLUIR,
      });
    });
    await this.auditar(u, id, 'adelanto.aprobar', { empleadoId: a.empleadoId, monto: Number(a.monto) });
    await this.avisarSolicitante(a.solicitadoPorId, u.empresaId, id, 'adelanto_aprobado');
    if (await this.adelantosErp.encolar(u.empresaId, id)) void this.cola.tick();
    return (await this.dtos(u.empresaId, [r]))[0]!;
  }

  /**
   * La carta firmada (ADR-102): quien pidio el anticipo la descarga, la firma
   * y la sube en PDF o foto; RR.HH. tambien, si se la dio en papel. Hasta que
   * se resuelve se puede cambiar. A RR.HH. le llega "ya lo puedes aprobar".
   */
  async enviarCarta(u: UsuarioSesion, id: number, archivo: { mime: string; base64: string; nombre?: string }) {
    const a = await this.obtener(u.empresaId, id);
    const propio = a.empleadoId === u.empleadoId;
    if (!propio && !tiene(u, 'adelantos.aprobar')) throw new ForbiddenException('La carta la sube quien pidió el anticipo, o RR.HH.');
    if (a.estado !== 'solicitado') throw new BadRequestException('Ya está resuelto: la carta quedó archivada');
    if (!MIMES_CARTA.has(archivo.mime)) throw new BadRequestException('La carta tiene que ser un PDF o una foto (JPG, PNG o WebP)');
    const datos = Buffer.from(archivo.base64, 'base64');
    if (datos.length === 0 || datos.length > MAX_CARTA_BYTES) throw new BadRequestException('La carta puede pesar hasta 5 MB');
    const extension = archivo.mime === 'application/pdf' ? 'pdf' : archivo.mime.split('/')[1]!.replace('jpeg', 'jpg');
    const base = (archivo.nombre?.trim() ?? '').replace(/\.[^./\\]*$/, '').slice(0, 100) || `carta-${a.cuotas > 1 ? 'prestamo' : 'anticipo'}-${String(id).padStart(6, '0')}`;
    const nombreArchivo = `${base}.${extension}`;
    const reemplaza = !!(await this.prisma.client.adelantoCarta.findUnique({ where: { adelantoId: id }, select: { adelantoId: true } }));
    await this.prisma.client.$transaction(
      async (tx) => {
        // Sigue sin resolver en la misma transaccion: si RR.HH. lo resuelve en ese momento, no se pisa la carta archivada.
        const sigue = await tx.adelanto.updateMany({ where: { id, estado: 'solicitado' }, data: { estado: 'solicitado' } });
        if (sigue.count === 0) throw new BadRequestException('Este pedido ya fue resuelto');
        await tx.adelantoCarta.upsert({
          where: { adelantoId: id },
          create: { adelantoId: id, mime: archivo.mime, nombreArchivo, tamano: datos.length, datos, subidoPorId: u.id },
          update: { mime: archivo.mime, nombreArchivo, tamano: datos.length, datos, subidoPorId: u.id, subido: new Date() },
        });
      },
      // Hasta 5 MB con el servidor cargado tarda: sin esto Prisma corta a los 5 s.
      { maxWait: 10_000, timeout: 30_000 },
    );
    await this.auditar(u, id, 'adelanto.carta', { mime: archivo.mime, tamano: datos.length, reemplaza });
    if (propio) {
      const e = await this.prisma.client.empleado.findUnique({ where: { id: a.empleadoId }, select: { nombre: true } });
      await this.avisarAprobadores(u.empresaId, id, e?.nombre ?? 'Alguien', 'adelanto_carta');
    }
    const r = await this.prisma.client.adelanto.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    return (await this.dtos(u.empresaId, [r]))[0]!;
  }

  /** Los bytes de la carta firmada: para quien lo pidio y para quien ve los anticipos. */
  async carta(u: UsuarioSesion, id: number) {
    const a = await this.obtener(u.empresaId, id);
    if (a.empleadoId !== u.empleadoId && !tiene(u, 'adelantos.ver') && !tiene(u, 'adelantos.aprobar')) throw new NotFoundException('Solicitud no encontrada');
    const carta = await this.prisma.client.adelantoCarta.findUnique({ where: { adelantoId: id } });
    if (!carta) throw new NotFoundException('Todavía no se subió la carta firmada');
    return carta;
  }

  /**
   * Lo que la carta necesita (ADR-102): la ciudad y la fecha del pedido, a
   * quien va (el prestamo, a la empresa; el anticipo, a quien tiene en el ERP
   * el cargo de Jefe de RRHH, y si nadie o varios, al cargo sin nombre), el
   * nombre y el carnet de quien la firma (del ERP; si no lo tiene, la linea en
   * blanco), el monto y las cuotas con su mes.
   */
  private async paraLaCarta(empresaId: number, fila: Fila) {
    const empresa = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    const zona = empresa?.timezone ?? 'America/La_Paz';
    const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(fila.creado);
    const sucursal = await this.prisma.client.empleado.findUnique({
      where: { id: fila.empleadoId },
      select: { sucursal: { select: { codigo: true, nombre: true } }, erpVinculo: { select: { erpEmpleado: true } } },
    });
    // null: va a la empresa ("Señores: GEMMATEX TEXBOL S.R.L."), como pidio el usuario para el prestamo.
    let destinatario: { nombre: string | null; cargo: string } | null = fila.cuotas > 1 ? null : { nombre: null, cargo: CARGO_DESTINATARIO_TEXTO };
    let avisoDestinatario: string | null = null;
    let ci: string | null = null;
    if (await erpActivo(this.prisma, empresaId)) {
      if (destinatario) {
        try {
          const jefes = await this.erp.empleadosConCargo(CARGO_DESTINATARIO);
          if (jefes.length === 1) {
            // La cuenta de RR.HH. unida a esa persona del ERP da el nombre con tildes; si no, el del ERP.
            const cuenta = await this.prisma.client.usuario.findFirst({
              where: { empresaId, activo: true, OR: [{ erpEmpleado: jefes[0]!.name }, { empleado: { erpVinculo: { erpEmpleado: jefes[0]!.name } } }] },
              select: { nombreCompleto: true },
            });
            destinatario = { nombre: nombrePropio(cuenta?.nombreCompleto || jefes[0]!.employee_name), cargo: CARGO_DESTINATARIO_TEXTO };
          } else {
            avisoDestinatario =
              jefes.length === 0
                ? `En el ERP nadie activo tiene el cargo «${CARGO_DESTINATARIO}»: la carta va al cargo, sin nombre.`
                : `En el ERP ${jefes.length} personas activas tienen el cargo «${CARGO_DESTINATARIO}»: la carta va al cargo, sin nombre.`;
          }
        } catch {
          avisoDestinatario = 'No se pudo leer del ERP quién es el Jefe de RRHH: la carta va al cargo, sin nombre.';
        }
      }
      const erpEmpleado = sucursal?.erpVinculo?.erpEmpleado;
      if (erpEmpleado) ci = await this.erp.carnet(erpEmpleado).catch(() => null);
    }
    return {
      ciudad: ciudadDeSucursal(sucursal?.sucursal.codigo ?? '', sucursal?.sucursal.nombre),
      fecha,
      empresa: RAZON_SOCIAL,
      destinatario,
      avisoDestinatario,
      ci,
      montoLetras: montoEnLetras(Number(fila.monto)),
      // El anticipo se descuenta del mes del pedido; el prestamo, una cuota por mes desde ahi.
      cuotas: cuotasDeLaCarta(Number(fila.monto), fila.cuotas, fecha.slice(0, 7)),
    };
  }

  async rechazar(u: UsuarioSesion, id: number, motivo: string) {
    this.exigirAprobar(u);
    const a = await this.obtener(u.empresaId, id);
    if (a.estado !== 'solicitado') throw new BadRequestException(`El adelanto ya está ${ESTADOS_ADELANTO[a.estado].toLowerCase()}`);
    const r = await this.prisma.client.adelanto.update({
      where: { id },
      data: { estado: 'rechazado', rechazoMotivo: motivo.trim(), resueltoPorId: u.id, resueltoEn: new Date() },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'adelanto.rechazar', { motivo });
    await this.avisarSolicitante(a.solicitadoPorId, u.empresaId, id, 'adelanto_rechazado');
    return (await this.dtos(u.empresaId, [r]))[0]!;
  }

  /**
   * RRHH responde lo que Tesoreria observo en el ERP (ADR-068, ADR-101): la
   * respuesta va al ERP y el anticipo vuelve a "Espera a Tesoreria". Si
   * Tesoreria ya decidio, o ya se respondio otra cosa, el ERP lo rechaza.
   */
  async responder(u: UsuarioSesion, id: number, respuesta: string) {
    this.exigirAprobar(u);
    const a = await this.obtener(u.empresaId, id);
    if (a.empleadoId === u.empleadoId) throw new ForbiddenException('No respondes por tu propio anticipo: lo responde otra persona de RR.HH.');
    if (!a.erpAdelanto) throw new BadRequestException('Este anticipo no está en el ERP');
    // Lo ultimo que dijo el ERP, antes de responder
    await this.adelantosErp.refrescar(u.empresaId, [a.empleadoId]);
    const actual = await this.obtener(u.empresaId, id);
    if (actual.estado !== 'aprobado' || actual.erpContabilidad !== 'Observado') throw new BadRequestException('Tesorería ya no lo tiene observado');
    const texto = respuesta.trim();
    let queda: string | null;
    try {
      queda = await this.erp.responderObservacion(actual.erpAdelanto!, id, texto, u.nombreCompleto || u.email);
    } catch (e) {
      if (sinMetodo(e)) throw new BadRequestException('El ERP todavía no recibe respuestas desde la app: habla con Tesorería para que lo pague o lo rechace');
      if (e instanceof ErrorDelErp && e.permanente) throw new BadRequestException(e.message);
      throw e;
    }
    const r = await this.prisma.client.adelanto.update({
      where: { id },
      // Lo que dice el ERP que queda: "Aprobado" desde ADR-101 (otra vez en Tesoreria); "Por aprobar" un ERP de antes.
      data: { erpContabilidad: queda ?? 'Por aprobar', rrhhRespuesta: texto, rrhhRespuestaEn: new Date(), rrhhRespuestaPorId: u.id },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'adelanto.responder', { observacion: actual.erpContabilidadNota, respuesta: texto });
    return (await this.dtos(u.empresaId, [r]))[0]!;
  }

  /**
   * Sin ERP, RRHH marca a mano que se pago y que se desconto. Lo que se mando
   * al ERP no se marca aca: lo dice el ERP.
   */
  async marcar(u: UsuarioSesion, id: number, estado: 'pagado' | 'descontado') {
    this.exigirAprobar(u);
    const a = await this.obtener(u.empresaId, id);
    const envio = await this.prisma.client.erpEnvio.findUnique({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: `adelanto:${id}` } },
    });
    if (a.erpAdelanto || (envio && envio.estado !== 'error')) {
      throw new BadRequestException('Este adelanto está en el ERP: el pago y el descuento se registran allá');
    }
    const ahora = new Date();
    let data: Prisma.AdelantoUpdateInput;
    if (estado === 'pagado' && a.estado === 'aprobado') data = { estado, pagadoEn: ahora };
    else if (estado === 'descontado' && (a.estado === 'pagado' || a.estado === 'aprobado')) {
      data = { estado, devuelto: a.monto, descontadoEn: ahora, pagadoEn: a.pagadoEn ?? ahora };
    } else throw new BadRequestException(`No se puede pasar de "${ESTADOS_ADELANTO[a.estado]}" a "${ESTADOS_ADELANTO[estado]}"`);
    const r = await this.prisma.client.adelanto.update({ where: { id }, data, include: INCLUIR });
    // El estado de cuenta, tambien sin ERP (ADR-064): lo que RRHH marco, con su nombre.
    const quien = u.nombreCompleto || u.email;
    await this.adelantosErp.anotar(u.empresaId, id, {
      tipo: 'pago',
      clave: 'pago',
      fecha: a.pagadoEn ?? ahora,
      monto: a.monto,
      detalle: `Marcado pagado por ${quien} (sin ERP)`,
    });
    if (estado === 'descontado') {
      await this.adelantosErp.anotar(u.empresaId, id, {
        tipo: 'cuota_descontada',
        clave: 'manual',
        fecha: ahora,
        monto: Number(a.monto) - Number(a.devuelto),
        detalle: `Marcado descontado por ${quien} (sin ERP)`,
      });
    }
    await this.auditar(u, id, `adelanto.marcar_${estado}`);
    return (await this.dtos(u.empresaId, [r]))[0]!;
  }

  // ---------- el tope ----------

  /**
   * El tope de una persona hoy, con el finiquito y lo que debe (leido del ERP si esta conectado).
   * Un prestamo (mas de una cuota) con `topeIndemnizacion` vigente se mide contra la indemnizacion (2026-12-07).
   */
  private async limite(empresaId: number, empleadoId: number, cuotas = 1): Promise<LimiteAdelanto> {
    const ctx = await this.contextoLimite(empresaId, empleadoId);
    if (cuotas <= 1) return ctx.limite;
    const reglas = await this.reglas.obtener(empresaId);
    return reglas.activas && reglas.prestamo.topeIndemnizacion ? ctx.limitePrestamo : ctx.limite;
  }

  /** El tope y, para las reglas de RR.HH., la fecha de hoy, el ingreso y el sueldo. */
  private async contextoLimite(empresaId: number, empleadoId: number): Promise<ContextoLimite> {
    const [f, delErp] = await Promise.all([this.finiquito.estimado(empresaId, empleadoId), this.reglas.prestamoDelErp(empresaId, empleadoId)]);
    const pedidos = await this.prisma.client.adelanto.findMany({
      where: { empresaId, empleadoId, estado: 'solicitado' },
      select: { estado: true, monto: true, devuelto: true },
    });
    const { enTramite } = deudaAdelantos(pedidos.map(paraDeuda));
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' });
    if (!f.visible) {
      const sinTope = limiteAdelanto({ fechaIngreso: null, hoy: '', sueldo: 0, tope: 0, debe: 0, enTramite });
      return { limite: sinTope, limitePrestamo: sinTope, sancion: delErp.sancion, hoy, fechaIngreso: null, sueldo: null };
    }
    // La indemnizacion del ERP, si la publica; si no, la de la app (primera linea del finiquito).
    const topeIndemnizacion =
      delErp.indemnizacionBs !== null ? Math.round(Math.min(REGLAS_FINIQUITO.topeSueldos * f.sueldo, delErp.indemnizacionBs) * 100) / 100 : f.topeIndemnizacion;
    return {
      limite: limiteAdelanto({ fechaIngreso: f.fechaIngreso, hoy: f.fecha, sueldo: f.sueldo, tope: f.tope, debe: f.deuda, enTramite }),
      limitePrestamo: limiteAdelanto({ fechaIngreso: f.fechaIngreso, hoy: f.fecha, sueldo: f.sueldo, tope: topeIndemnizacion, debe: f.deuda, enTramite }),
      sancion: delErp.sancion,
      hoy: f.fecha || hoy,
      fechaIngreso: f.fechaIngreso,
      sueldo: f.sueldo,
    };
  }

  private elegibilidadDe(empresaId: number, empleadoId: number, ctx: ContextoLimite): Promise<Elegibilidad> {
    return this.reglas.elegibilidad(empresaId, empleadoId, {
      hoy: ctx.hoy,
      fechaIngreso: ctx.fechaIngreso,
      sueldo: ctx.sueldo,
      disponibleFiniquito: ctx.limite.disponible,
      disponibleIndemnizacion: ctx.limitePrestamo.disponible,
      sancion: ctx.sancion,
    });
  }

  /** Dentro de la transaccion: lo que debe y lo pedido, de nuevo, sobre el mismo tope. */
  private async recalcular(
    tx: Prisma.TransactionClient,
    empresaId: number,
    empleadoId: number,
    base: LimiteAdelanto,
    sinContar?: number,
  ): Promise<LimiteAdelanto> {
    const filas = await tx.adelanto.findMany({
      where: { empresaId, empleadoId, estado: { in: ['solicitado', 'aprobado', 'pagado'] }, ...(sinContar ? { id: { not: sinContar } } : {}) },
      select: { estado: true, monto: true, devuelto: true },
    });
    const { debe, enTramite } = deudaAdelantos(filas.map(paraDeuda));
    if (base.motivo === 'sin_ingreso' || base.motivo === 'antiguedad' || base.motivo === 'sin_sueldo') return base;
    const disponible = Math.max(0, Math.round((base.tope - debe - enTramite) * 100) / 100);
    return { ...base, debe, enTramite, disponible, puede: disponible > 0, motivo: disponible > 0 ? null : 'sin_saldo' };
  }

  private limiteDto(l: LimiteAdelanto): LimiteDto {
    return {
      puede: l.puede,
      motivo: l.motivo ? this.textoMotivo(l) : null,
      desde: l.desde,
      disponible: l.disponible,
      debe: l.debe,
      enTramite: l.enTramite,
    };
  }

  private textoMotivo(l: LimiteAdelanto): string {
    if (!l.motivo) return '';
    if (l.motivo === 'antiguedad' && l.desde) {
      const [y, m, d] = l.desde.split('-');
      return `Se puede pedir desde los 90 días de trabajo: desde el ${d}/${m}/${y}`;
    }
    return MOTIVOS_SIN_ADELANTO[l.motivo];
  }

  /** Para RRHH, sin numeros del tope. */
  private textoMotivoRrhh(l: LimiteAdelanto): string {
    if (l.motivo === 'sin_ingreso') return 'La ficha no tiene fecha de ingreso.';
    if (l.motivo === 'antiguedad') return 'Todavía no cumple 90 días de trabajo.';
    if (l.motivo === 'sin_sueldo') return 'No tiene sueldo cargado en el ERP.';
    return 'Con lo que ya debe y lo que pidió, pasa el tope.';
  }

  // ---------- apoyo ----------

  private exigirAprobar(u: UsuarioSesion): void {
    if (!tiene(u, 'adelantos.aprobar')) throw new ForbiddenException('Los adelantos los aprueba RR.HH.');
  }

  private async obtener(empresaId: number, id: number) {
    const a = await this.prisma.client.adelanto.findFirst({ where: { id, empresaId } });
    if (!a) throw new NotFoundException('Adelanto no encontrado');
    return a;
  }

  /** Como se muestra un adelanto, con lo que paso en el ERP. */
  private async dtos(empresaId: number, filas: Fila[]) {
    const envios = filas.length
      ? await this.prisma.client.erpEnvio.findMany({
          where: { empresaId, clave: { in: filas.map((f) => `adelanto:${f.id}`) } },
          select: { clave: true, estado: true, ultimoError: true },
        })
      : [];
    const envioDe = new Map(envios.map((e) => [e.clave, e]));
    return filas.map((a) => {
      const envio = envioDe.get(`adelanto:${a.id}`);
      return {
        id: a.id,
        empleado: {
          id: a.empleado.id,
          nombre: a.empleado.nombre,
          area: a.empleado.area?.nombre ?? null,
          sucursal: a.empleado.sucursal.codigo,
          fotoUrl: fotoDeEmpleado(a.empleado),
        },
        monto: Number(a.monto),
        // Un prestamo: en cuantas cuotas y de cuanto (ADR-062).
        cuotas: a.cuotas,
        ...(a.cuotas > 1 ? planDeCuotas(Number(a.monto), a.cuotas) : { cuota: Number(a.monto), ultima: Number(a.monto) }),
        motivo: a.motivo,
        estado: a.estado,
        // Sin la carta firmada no se aprueba (ADR-102): eso es lo que falta.
        estadoTexto: a.estado === 'solicitado' && !a.carta ? 'Falta la carta firmada' : estadoAdelantoTexto(a.estado, a.erpContabilidad),
        creado: a.creado,
        resueltoPor: a.resueltoPor ? a.resueltoPor.nombreCompleto || a.resueltoPor.email : null,
        resueltoEn: a.resueltoEn,
        rechazoMotivo: a.rechazoMotivo,
        devuelto: Number(a.devuelto),
        pagadoEn: a.pagadoEn,
        descontadoEn: a.descontadoEn,
        // La carta firmada (ADR-102): cuando y quien la subio; los bytes, en GET /adelantos/:id/carta
        carta: a.carta
          ? { subidaEn: a.carta.subido, nombre: a.carta.nombreArchivo, mime: a.carta.mime, tamano: a.carta.tamano, por: a.carta.subidoPor.nombreCompleto || a.carta.subidoPor.email }
          : null,
        erp: a.erpAdelanto
          ? {
              documento: a.erpAdelanto,
              estado: a.erpEstado,
              envio: 'enviado' as const,
              error: null,
              // Lo que dijo contabilidad en el ERP (ADR-068): por aprobar, aprobado, observado o rechazado
              contabilidad: a.erpContabilidad,
              nota: a.erpContabilidadNota,
              // Lo que le respondio RRHH cuando lo observo
              respuesta: a.rrhhRespuesta
                ? { texto: a.rrhhRespuesta, por: a.rrhhRespuestaPor?.nombreCompleto || a.rrhhRespuestaPor?.email || 'RR.HH.', en: a.rrhhRespuestaEn }
                : null,
            }
          : envio
            ? { documento: null, estado: null, envio: envio.estado as 'pendiente' | 'error' | 'enviado', error: envio.ultimoError, contabilidad: null, nota: null, respuesta: null }
            : null,
      };
    });
  }

  /** A quienes aprueban (`adelantos.aprobar`, RRHH de fabrica), en la campana. */
  private async avisarAprobadores(empresaId: number, adelantoId: number, de: string, plantilla = 'adelanto_pendiente'): Promise<void> {
    const usuarios = await this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, empresaId: true, rol: true, canEditMarks: true },
    });
    const ids: number[] = [];
    for (const x of usuarios) if ((await this.acceso.efectivos(x)).includes('adelantos.aprobar')) ids.push(x.id);
    if (!ids.length) return;
    await this.prisma.client.notificacionOutbox.createMany({
      data: ids.map((id) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: id,
        destinatario: String(id),
        plantilla,
        payload: { adelantoId, de },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async avisarSolicitante(usuarioId: number, empresaId: number, adelantoId: number, plantilla: string): Promise<void> {
    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId,
        canal: 'inapp',
        usuarioId,
        destinatario: String(usuarioId),
        plantilla,
        payload: { adelantoId },
        estado: 'enviado',
        enviadoEn: new Date(),
      },
    });
  }

  private auditar(u: UsuarioSesion, id: number, accion: string, detalle?: Record<string, unknown>) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'adelanto',
        entidadId: String(id),
        despues: detalle ? JSON.parse(JSON.stringify(detalle)) : undefined,
      },
    });
  }
}

function paraDeuda(a: { estado: EstadoAdelanto; monto: Prisma.Decimal; devuelto: Prisma.Decimal }) {
  return { estado: a.estado, monto: Number(a.monto), devuelto: Number(a.devuelto) };
}

/** Si un pedido entra en el tope: lo demas que pidio cuenta, el mismo no. */
function entraSinEste(l: LimiteAdelanto, monto: number): boolean {
  if (l.motivo && l.motivo !== 'sin_saldo') return false;
  const disponible = Math.round((l.tope - l.debe - (l.enTramite - monto)) * 100) / 100;
  return monto > 0 && monto <= disponible;
}

/** Si el ERP no responde al calcular el tope de alguien, no se sabe si entra. */
function sinLimite(): LimiteAdelanto {
  return { tope: 0, debe: 0, enTramite: 0, disponible: 0, puede: false, motivo: 'sin_sueldo', desde: null };
}

/** "MONICA RUIZ CASTRO" → "Monica Ruiz Castro"; un nombre ya escrito con mayusculas y minusculas queda igual. */
function nombrePropio(nombre: string): string {
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  if (limpio !== limpio.toUpperCase()) return limpio;
  return limpio.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, espacio: string, letra: string) => espacio + letra.toUpperCase());
}
