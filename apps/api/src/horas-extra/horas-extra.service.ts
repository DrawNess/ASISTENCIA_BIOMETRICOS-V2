import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  ESTADOS_HORA_EXTRA,
  TIPOS_DIA_EXTRA,
  dentroDelPlazo,
  factorPago,
  horasPedibles,
  horasPonderadasErp,
  limpiarReglasHorasExtra,
  montoHorasExtra,
  redondearHoras,
  tipoDiaExtra,
  type EstadoHoraExtra,
  type ReglasHorasExtra,
  type TipoDiaExtra,
} from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { ReportesService, type DiaReporte } from '../reportes/reportes.service';
import { AreasService } from '../config/areas.service';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';
import { erpActivo } from '../integraciones/ajuste-erp';
import { FICHA_FOTO, fotoDeEmpleado } from '../fichas/foto-perfil';

/** Lo marcado de mas de un dia segun la regla: solo despues de la salida, o todo lo que pase de la jornada. */
const marcadasDe = (d: DiaReporte, reglas: ReglasHorasExtra): number => (reglas.soloDespuesSalida ? d.extrasSalidaHoras : marcadasDe(d, reglas));

/** Clave del ajuste con las reglas de la empresa. */
const CLAVE_REGLAS = 'horas_extra';

const INCLUIR = {
  empleado: { select: { id: true, nombre: true, area: { select: { nombre: true } }, sucursal: { select: { codigo: true } }, ...FICHA_FOTO } },
  solicitadoPor: { select: { nombreCompleto: true, email: true } },
  aprobadaJefePor: { select: { nombreCompleto: true, email: true } },
  resueltoPor: { select: { nombreCompleto: true, email: true } },
} satisfies Prisma.HoraExtraInclude;

type Fila = Prisma.HoraExtraGetPayload<{ include: typeof INCLUIR }>;

export interface HoraExtraDto {
  id: number;
  empleadoId: number;
  empleado: { nombre: string; area: string | null; sucursal: string; fotoUrl: string | null };
  fecha: string;
  tipo: TipoDiaExtra;
  tipoTexto: string;
  factor: number;
  horasMarcadas: number;
  horasPedidas: number;
  horasAprobadas: number | null;
  /** Las que valen: aprobadas si ya se resolvio, pedidas mientras espera. */
  horas: number;
  motivo: string;
  nota: string | null;
  estado: EstadoHoraExtra;
  estadoTexto: string;
  rechazoMotivo: string | null;
  montoEstimado: number | null;
  solicitadoPor: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  creado: string;
  /** Pedida y todavia sin la autorizacion del jefe de area (2026-10-20). */
  esperaJefe: boolean;
  aprobadaJefePor: string | null;
  aprobadaJefeEn: string | null;
  puede: { cancelar: boolean; aprobar: boolean; rechazar: boolean; aprobarJefe: boolean; rechazarJefe: boolean };
}

/** Un dia del mes, para la pantalla de pedir: lo que marco y lo que se puede pedir. */
export interface DiaHoraExtraDto {
  fecha: string;
  tipo: TipoDiaExtra;
  tipoTexto: string;
  factor: number;
  horasTrabajadas: number;
  horasMarcadas: number;
  horasPedibles: number;
  montoEstimado: number | null;
  /** Por que no se puede pedir (plazo, minimo, ya pedido); null si se puede. */
  motivoNo: string | null;
  puedePedir: boolean;
  solicitud: HoraExtraDto | null;
}

const ISO = (d: Date) => d.toISOString().slice(0, 10);
const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? null : Number(d));

/** "Ya está …", con el estado bien escrito para un mensaje. */
const YA_ESTA: Record<EstadoHoraExtra, string> = {
  solicitada: 'ya está pedido y espera autorización',
  aprobada_jefe: 'ya lo autorizó el jefe de área y espera a RR.HH.',
  aprobada: 'ya está aprobado',
  rechazada: 'ya está rechazado',
  cancelada: 'ya está cancelado',
};

/**
 * Horas extra (ADR-070): la persona pide por dia lo que el motor calculo de
 * mas, RRHH aprueba (puede bajar las horas) y lo aprobado del mes lo manda
 * Descuentos a la planilla del ERP. Nada se paga sin solicitud aprobada.
 */
@Injectable()
export class HorasExtraService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: PermisosAccesoService,
    private readonly reportes: ReportesService,
    private readonly erp: ErpnextCliente,
    private readonly areas: AreasService,
  ) {}

  // ---------- reglas ----------

  async reglas(empresaId: number): Promise<ReglasHorasExtra> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: CLAVE_REGLAS } },
    });
    return limpiarReglasHorasExtra((fila?.valor ?? null) as Partial<ReglasHorasExtra> | null);
  }

  async guardarReglas(u: UsuarioSesion, entrada: Partial<ReglasHorasExtra>): Promise<ReglasHorasExtra> {
    if (!tiene(u, 'horas_extra.reglas')) throw new ForbiddenException('Las reglas de horas extra las cambian RR.HH. o el admin');
    const reglas = limpiarReglasHorasExtra(entrada);
    const previo = await this.reglas(u.empresaId);
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE_REGLAS } },
      create: { empresaId: u.empresaId, clave: CLAVE_REGLAS, valor: reglas as object },
      update: { valor: reglas as object },
    });
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'horas_extra.reglas',
        entidad: 'ajuste',
        entidadId: CLAVE_REGLAS,
        antes: previo as object,
        despues: reglas as object,
      },
    });
    return reglas;
  }

  // ---------- lo mio: dias del mes y pedir ----------

  /** Los dias del mes con horas de mas (o ya pedidos), con lo que se puede pedir de cada uno. */
  async diasDelMes(u: UsuarioSesion, mes: string): Promise<{ reglas: ReglasHorasExtra; sueldo: number | null; dias: DiaHoraExtraDto[] }> {
    const empleadoId = this.exigirEmpleado(u);
    const reglas = await this.reglas(u.empresaId);
    const desde = `${mes}-01`;
    const hasta = ISO(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)));
    const hoy = await this.hoy(u.empresaId);
    const [reporte, recargos, pedidas, sueldo] = await Promise.all([
      this.reportes.construir(u.empresaId, desde, hoy < hasta ? hoy : hasta, { empleadoId }),
      this.recargosFeriado(u.empresaId, desde, hasta),
      this.prisma.client.horaExtra.findMany({
        where: { empleadoId, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } },
        include: INCLUIR,
        orderBy: [{ fecha: 'asc' }, { id: 'desc' }],
      }),
      this.sueldoDe(u.empresaId, empleadoId),
    ]);
    const porFecha = new Map<string, Fila>();
    // La vigente manda; si no hay, la ultima (rechazada o cancelada) se muestra igual.
    for (const p of pedidas) {
      const k = ISO(p.fecha);
      const actual = porFecha.get(k);
      if (!actual || this.vigente(p) || !this.vigente(actual)) porFecha.set(k, p);
    }
    const puedePedir = tiene(u, 'horas_extra.pedir');
    const dias: DiaHoraExtraDto[] = [];
    const diasReporte = reporte[0]?.dias ?? [];
    for (const d of diasReporte) {
      const sol = porFecha.get(d.fecha) ?? null;
      if (!(marcadasDe(d, reglas) > 0) && !sol) continue;
      dias.push(this.diaDto(u, d, reglas, recargos, sueldo, hoy, sol, puedePedir));
    }
    // Pedidos de dias que el reporte ya no muestra (p. ej. un dia futuro corregido): igual se listan.
    for (const [fecha, sol] of porFecha) {
      if (!dias.some((x) => x.fecha === fecha)) {
        dias.push({
          fecha,
          tipo: sol.tipo as TipoDiaExtra,
          tipoTexto: TIPOS_DIA_EXTRA[sol.tipo as TipoDiaExtra] ?? sol.tipo,
          factor: Number(sol.factor),
          horasTrabajadas: 0,
          horasMarcadas: Number(sol.horasMarcadas),
          horasPedibles: 0,
          montoEstimado: num(sol.montoEstimado),
          motivoNo: 'Ya pedido',
          puedePedir: false,
          solicitud: this.dto(u, sol),
        });
      }
    }
    dias.sort((a, b) => b.fecha.localeCompare(a.fecha));
    return { reglas, sueldo, dias };
  }

  async pedir(u: UsuarioSesion, input: { fecha: string; horas?: number; motivo: string }): Promise<HoraExtraDto> {
    if (!tiene(u, 'horas_extra.pedir')) throw new ForbiddenException('Todavía no tienes habilitado pedir horas extra');
    const empleadoId = this.exigirEmpleado(u);
    const reglas = await this.reglas(u.empresaId);
    const hoy = await this.hoy(u.empresaId);
    const plazo = dentroDelPlazo(input.fecha, hoy, reglas);
    if (!plazo.ok) throw new BadRequestException(plazo.motivo);
    const vigente = await this.prisma.client.horaExtra.findFirst({
      where: { empleadoId, fecha: new Date(`${input.fecha}T00:00:00Z`), estado: { in: ['solicitada', 'aprobada_jefe', 'aprobada'] } },
    });
    if (vigente) throw new BadRequestException(`Ese día ${YA_ESTA[vigente.estado]}`);

    const [reporte, recargos, sueldo] = await Promise.all([
      this.reportes.construir(u.empresaId, input.fecha, input.fecha, { empleadoId }),
      this.recargosFeriado(u.empresaId, input.fecha, input.fecha),
      this.sueldoDe(u.empresaId, empleadoId),
    ]);
    const d = reporte[0]?.dias.find((x) => x.fecha === input.fecha);
    if (!d) throw new BadRequestException('No se pudo calcular ese día');
    const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
    const factor = factorPago(tipo, reglas, recargos.get(input.fecha));
    const pedible = horasPedibles(marcadasDe(d, reglas), tipo, reglas);
    if (pedible.horas <= 0) throw new BadRequestException(pedible.motivo ?? 'Ese día no tiene horas de más');
    let horas = input.horas != null ? redondearHoras(input.horas, reglas) : pedible.horas;
    if (!(horas > 0)) throw new BadRequestException('Las horas tienen que ser más de cero');
    if (horas > pedible.horas) horas = pedible.horas;

    const nuevo = await this.prisma.client.horaExtra.create({
      data: {
        empresaId: u.empresaId,
        empleadoId,
        fecha: new Date(`${input.fecha}T00:00:00Z`),
        tipo,
        factor,
        horasMarcadas: marcadasDe(d, reglas),
        horasPedidas: horas,
        motivo: input.motivo.trim(),
        sueldoBase: sueldo,
        montoEstimado: sueldo ? montoHorasExtra(sueldo, horas, factor, reglas) : null,
        solicitadoPorId: u.id,
      },
      include: INCLUIR,
    });
    await this.auditar(u, nuevo.id, 'horas_extra.pedir', { empleadoId, fecha: input.fecha, horas, tipo, factor });
    // Con la autorizacion del jefe prendida avisa al jefe de area; sin jefe (o sin la regla), a RR.HH.
    const jefes = reglas.aprobacionJefe ? await this.jefesDe(u.empresaId, empleadoId, u.id) : [];
    if (jefes.length) await this.avisar(jefes, u.empresaId, nuevo, 'hora_extra_pendiente');
    else await this.avisarRrhh(u.empresaId, nuevo);
    return this.dto(u, nuevo);
  }

  async mias(u: UsuarioSesion): Promise<HoraExtraDto[]> {
    // Una cuenta sin empleado (RR.HH., admin) no tiene horas propias: lista vacia, no error.
    if (!u.empleadoId) return [];
    const empleadoId = this.exigirEmpleado(u);
    const filas = await this.prisma.client.horaExtra.findMany({
      where: { empleadoId },
      include: INCLUIR,
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      take: 120,
    });
    return filas.map((f) => this.dto(u, f));
  }

  async cancelar(u: UsuarioSesion, id: number): Promise<HoraExtraDto> {
    const h = await this.obtener(u.empresaId, id);
    if (h.solicitadoPorId !== u.id && h.empleadoId !== u.empleadoId) throw new ForbiddenException('Solo quien pidió puede cancelar');
    if (h.estado !== 'solicitada' && h.estado !== 'aprobada_jefe') throw new BadRequestException(`El pedido ${YA_ESTA[h.estado]}`);
    const r = await this.prisma.client.horaExtra.update({ where: { id }, data: { estado: 'cancelada' }, include: INCLUIR });
    await this.auditar(u, id, 'horas_extra.cancelar');
    return this.dto(u, r);
  }

  // ---------- RRHH ----------

  async bandeja(u: UsuarioSesion, filtro: { estado?: EstadoHoraExtra | 'pendiente'; mes?: string }): Promise<HoraExtraDto[]> {
    this.exigirGestionar(u);
    const where: Prisma.HoraExtraWhereInput = { empresaId: u.empresaId };
    if (filtro.estado === 'pendiente') where.estado = { in: ['solicitada', 'aprobada_jefe'] };
    else if (filtro.estado) where.estado = filtro.estado;
    if (filtro.mes) {
      const desde = `${filtro.mes}-01`;
      const hasta = ISO(new Date(Date.UTC(Number(filtro.mes.slice(0, 4)), Number(filtro.mes.slice(5, 7)), 0)));
      where.fecha = { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) };
    }
    const filas = await this.prisma.client.horaExtra.findMany({
      where,
      include: INCLUIR,
      orderBy: filtro.estado === 'solicitada' || filtro.estado === 'pendiente' || !filtro.estado ? [{ creado: 'asc' }] : [{ fecha: 'desc' }, { id: 'desc' }],
      take: 500,
    });
    const reglas = await this.reglas(u.empresaId);
    const jefes = reglas.aprobacionJefe ? await this.areas.aprobadoresPorEmpleado(u.empresaId) : null;
    return filas.map((f) => this.dto(u, f, { esperaJefe: f.estado === 'solicitada' && !!jefes?.get(f.empleadoId)?.usuarioIds.length }));
  }

  // ---------- el jefe de area (2026-10-20) ----------

  /** Lo que la gente a cargo de quien pregunta pidió y espera su autorización. */
  async bandejaJefe(u: UsuarioSesion, mes?: string): Promise<HoraExtraDto[]> {
    const reglas = await this.reglas(u.empresaId);
    if (!reglas.aprobacionJefe) return [];
    const jefes = await this.areas.aprobadoresPorEmpleado(u.empresaId);
    const mios = [...jefes.entries()].filter(([, a]) => a?.usuarioIds.includes(u.id)).map(([id]) => id);
    if (!mios.length) return [];
    const where: Prisma.HoraExtraWhereInput = { empresaId: u.empresaId, estado: 'solicitada', empleadoId: { in: mios } };
    if (mes) {
      const desde = `${mes}-01`;
      const hasta = ISO(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)));
      where.fecha = { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) };
    }
    const filas = await this.prisma.client.horaExtra.findMany({ where, include: INCLUIR, orderBy: [{ creado: 'asc' }], take: 300 });
    return filas.filter((f) => f.empleadoId !== u.empleadoId).map((f) => this.dto(u, f, { esperaJefe: true, soyJefe: true }));
  }

  /** El jefe de area autoriza: pasa a RR.HH. con las horas tal como se pidieron. */
  async aprobarJefe(u: UsuarioSesion, id: number): Promise<HoraExtraDto> {
    const h = await this.obtener(u.empresaId, id);
    if (h.estado !== 'solicitada') throw new BadRequestException(`El pedido ${YA_ESTA[h.estado]}`);
    await this.exigirJefe(u, h);
    const r = await this.prisma.client.horaExtra.update({
      where: { id },
      data: { estado: 'aprobada_jefe', aprobadaJefePorId: u.id, aprobadaJefeEn: new Date() },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'horas_extra.aprobar_jefe', { empleadoId: h.empleadoId, fecha: ISO(h.fecha), horas: Number(h.horasPedidas) });
    await this.avisarRrhh(u.empresaId, r);
    await this.avisarSolicitante(h.solicitadoPorId, u.empresaId, r, 'hora_extra_autorizada');
    return this.dto(u, r);
  }

  async rechazarJefe(u: UsuarioSesion, id: number, motivo: string): Promise<HoraExtraDto> {
    const h = await this.obtener(u.empresaId, id);
    if (h.estado !== 'solicitada') throw new BadRequestException(`El pedido ${YA_ESTA[h.estado]}`);
    await this.exigirJefe(u, h);
    const r = await this.prisma.client.horaExtra.update({
      where: { id },
      data: { estado: 'rechazada', rechazoMotivo: motivo.trim(), resueltoPorId: u.id, resueltoEn: new Date() },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'horas_extra.rechazar_jefe', { motivo });
    await this.avisarSolicitante(h.solicitadoPorId, u.empresaId, r, 'hora_extra_rechazada');
    return this.dto(u, r);
  }

  /** Quien autoriza: el aprobador de la persona segun el organigrama, o alguien de mas arriba en su cadena. */
  private async exigirJefe(u: UsuarioSesion, h: Fila): Promise<void> {
    if (h.empleadoId === u.empleadoId) throw new ForbiddenException('Tus horas extra las autoriza tu jefe');
    const jefes = await this.jefesDe(u.empresaId, h.empleadoId, h.solicitadoPorId);
    if (jefes.includes(u.id)) return;
    const cadena = await this.areas.cadenaDeMando(u.empresaId, h.empleadoId);
    if (cadena.includes(u.id)) return;
    throw new ForbiddenException('Solo el jefe de área de la persona puede autorizar sus horas extra');
  }

  private async jefesDe(empresaId: number, empleadoId: number, solicitanteId: number | null): Promise<number[]> {
    const ap = await this.areas.aprobadorDe(empresaId, empleadoId, solicitanteId);
    return ap?.usuarioIds ?? [];
  }

  async detalle(u: UsuarioSesion, id: number): Promise<HoraExtraDto> {
    const h = await this.obtener(u.empresaId, id);
    const mio = h.empleadoId === u.empleadoId || h.solicitadoPorId === u.id;
    if (!mio && !tiene(u, 'permisos.gestionar')) throw new ForbiddenException('No puedes ver esta solicitud');
    return this.dto(u, h);
  }

  async aprobar(u: UsuarioSesion, id: number, input: { horas?: number; nota?: string }): Promise<HoraExtraDto> {
    this.exigirGestionar(u);
    const h = await this.obtener(u.empresaId, id);
    if (h.estado !== 'solicitada' && h.estado !== 'aprobada_jefe') throw new BadRequestException(`El pedido ${YA_ESTA[h.estado]}`);
    if (h.empleadoId === u.empleadoId) throw new ForbiddenException('Tus horas extra las aprueba otra persona de RR.HH.');
    const reglas = await this.reglas(u.empresaId);
    // Previa autorizacion del jefe de area (2026-10-20): RR.HH. aprueba despues, salvo que la persona no tenga jefe
    if (h.estado === 'solicitada' && reglas.aprobacionJefe && (await this.jefesDe(u.empresaId, h.empleadoId, h.solicitadoPorId)).length) {
      throw new BadRequestException('Falta la autorización del jefe de área');
    }
    const pedidas = Number(h.horasPedidas);
    let horas = input.horas != null ? redondearHoras(input.horas, reglas) : pedidas;
    if (!(horas > 0)) throw new BadRequestException('Para aprobar con cero horas, mejor rechaza con el motivo');
    if (horas > pedidas) throw new BadRequestException(`No se puede aprobar más de lo pedido (${pedidas} h)`);
    if (horas < pedidas && !input.nota?.trim()) throw new BadRequestException('Si apruebas menos horas, escribe por qué');
    const sueldo = num(h.sueldoBase) ?? (await this.sueldoDe(u.empresaId, h.empleadoId));
    const r = await this.prisma.client.horaExtra.update({
      where: { id },
      data: {
        estado: 'aprobada',
        horasAprobadas: horas,
        nota: input.nota?.trim() || null,
        montoEstimado: sueldo ? montoHorasExtra(sueldo, horas, Number(h.factor), reglas) : null,
        resueltoPorId: u.id,
        resueltoEn: new Date(),
      },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'horas_extra.aprobar', { empleadoId: h.empleadoId, fecha: ISO(h.fecha), pedidas, aprobadas: horas });
    await this.avisarSolicitante(h.solicitadoPorId, u.empresaId, r, 'hora_extra_aprobada');
    return this.dto(u, r);
  }

  async rechazar(u: UsuarioSesion, id: number, motivo: string): Promise<HoraExtraDto> {
    this.exigirGestionar(u);
    const h = await this.obtener(u.empresaId, id);
    if (h.estado !== 'solicitada' && h.estado !== 'aprobada_jefe') throw new BadRequestException(`El pedido ${YA_ESTA[h.estado]}`);
    const r = await this.prisma.client.horaExtra.update({
      where: { id },
      data: { estado: 'rechazada', rechazoMotivo: motivo.trim(), resueltoPorId: u.id, resueltoEn: new Date() },
      include: INCLUIR,
    });
    await this.auditar(u, id, 'horas_extra.rechazar', { motivo });
    await this.avisarSolicitante(h.solicitadoPorId, u.empresaId, r, 'hora_extra_rechazada');
    return this.dto(u, r);
  }

  // ---------- para Descuentos del mes y el ERP (bloque C) ----------

  /**
   * Lo aprobado de un mes por persona: horas reales, horas como las entiende la
   * planilla del ERP (al doble) y el detalle por dia.
   */
  async aprobadasDelMes(empresaId: number, mes: string) {
    const desde = `${mes}-01`;
    const hasta = ISO(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)));
    const filas = await this.prisma.client.horaExtra.findMany({
      where: { empresaId, estado: 'aprobada', fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } },
      orderBy: [{ empleadoId: 'asc' }, { fecha: 'asc' }],
    });
    const porEmpleado = new Map<
      number,
      { horasReales: number; horasPonderadas: number; lineas: Array<{ fecha: string; horas: number; tipo: TipoDiaExtra; factor: number; motivo: string }> }
    >();
    for (const f of filas) {
      const horas = Number(f.horasAprobadas ?? f.horasPedidas);
      const factor = Number(f.factor);
      const e = porEmpleado.get(f.empleadoId) ?? { horasReales: 0, horasPonderadas: 0, lineas: [] };
      e.horasReales = Math.round((e.horasReales + horas) * 100) / 100;
      e.horasPonderadas = Math.round((e.horasPonderadas + horasPonderadasErp(horas, factor)) * 100) / 100;
      e.lineas.push({ fecha: ISO(f.fecha), horas, tipo: f.tipo as TipoDiaExtra, factor, motivo: f.motivo });
      porEmpleado.set(f.empleadoId, e);
    }
    return porEmpleado;
  }

  // ---------- internos ----------

  private diaDto(
    u: UsuarioSesion,
    d: DiaReporte,
    reglas: ReglasHorasExtra,
    recargos: Map<string, number>,
    sueldo: number | null,
    hoy: string,
    sol: Fila | null,
    puedePedir: boolean,
  ): DiaHoraExtraDto {
    const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
    const factor = factorPago(tipo, reglas, recargos.get(d.fecha));
    const pedible = horasPedibles(marcadasDe(d, reglas), tipo, reglas);
    const plazo = dentroDelPlazo(d.fecha, hoy, reglas);
    let motivoNo: string | null = null;
    if (sol && this.vigente(sol)) motivoNo = sol.estado === 'aprobada' ? 'Ya aprobado' : 'Ya pedido, espera a RR.HH.';
    else if (!puedePedir) motivoNo = 'No tienes habilitado pedir horas extra';
    else if (pedible.horas <= 0) motivoNo = pedible.motivo;
    else if (!plazo.ok) motivoNo = plazo.motivo;
    return {
      fecha: d.fecha,
      tipo,
      tipoTexto: TIPOS_DIA_EXTRA[tipo],
      factor,
      horasTrabajadas: d.horasTrabajadas,
      horasMarcadas: marcadasDe(d, reglas),
      horasPedibles: pedible.horas,
      montoEstimado: sueldo && pedible.horas > 0 ? montoHorasExtra(sueldo, pedible.horas, factor, reglas) : null,
      motivoNo,
      puedePedir: motivoNo === null,
      solicitud: sol ? this.dto(u, sol) : null,
    };
  }

  private dto(u: UsuarioSesion, f: Fila, extra: { esperaJefe?: boolean; soyJefe?: boolean } = {}): HoraExtraDto {
    const gestor = tiene(u, 'permisos.gestionar');
    const mio = f.empleadoId === u.empleadoId || f.solicitadoPorId === u.id;
    const horasAprobadas = num(f.horasAprobadas);
    const esperaJefe = extra.esperaJefe ?? false;
    const pendienteRrhh = f.estado === 'aprobada_jefe' || (f.estado === 'solicitada' && !esperaJefe);
    return {
      id: f.id,
      empleadoId: f.empleadoId,
      empleado: {
        nombre: f.empleado.nombre,
        area: f.empleado.area?.nombre ?? null,
        sucursal: f.empleado.sucursal.codigo,
        fotoUrl: fotoDeEmpleado(f.empleado),
      },
      fecha: ISO(f.fecha),
      tipo: f.tipo as TipoDiaExtra,
      tipoTexto: TIPOS_DIA_EXTRA[f.tipo as TipoDiaExtra] ?? f.tipo,
      factor: Number(f.factor),
      horasMarcadas: Number(f.horasMarcadas),
      horasPedidas: Number(f.horasPedidas),
      horasAprobadas,
      horas: f.estado === 'aprobada' && horasAprobadas != null ? horasAprobadas : Number(f.horasPedidas),
      motivo: f.motivo,
      nota: f.nota,
      estado: f.estado,
      estadoTexto: ESTADOS_HORA_EXTRA[f.estado],
      rechazoMotivo: f.rechazoMotivo,
      montoEstimado: num(f.montoEstimado),
      solicitadoPor: f.solicitadoPor.nombreCompleto || f.solicitadoPor.email,
      resueltoPor: f.resueltoPor ? f.resueltoPor.nombreCompleto || f.resueltoPor.email : null,
      resueltoEn: f.resueltoEn?.toISOString() ?? null,
      creado: f.creado.toISOString(),
      esperaJefe,
      aprobadaJefePor: f.aprobadaJefePor ? f.aprobadaJefePor.nombreCompleto || f.aprobadaJefePor.email : null,
      aprobadaJefeEn: f.aprobadaJefeEn?.toISOString() ?? null,
      puede: {
        cancelar: mio && (f.estado === 'solicitada' || f.estado === 'aprobada_jefe'),
        aprobar: gestor && pendienteRrhh && f.empleadoId !== u.empleadoId,
        rechazar: gestor && (f.estado === 'solicitada' || f.estado === 'aprobada_jefe'),
        aprobarJefe: !!extra.soyJefe && f.estado === 'solicitada',
        rechazarJefe: !!extra.soyJefe && f.estado === 'solicitada',
      },
    };
  }

  private vigente(f: { estado: EstadoHoraExtra }): boolean {
    return f.estado === 'solicitada' || f.estado === 'aprobada_jefe' || f.estado === 'aprobada';
  }

  private exigirEmpleado(u: UsuarioSesion): number {
    if (!u.empleadoId) throw new BadRequestException('Tu cuenta no tiene ficha de empleado');
    return u.empleadoId;
  }

  private exigirGestionar(u: UsuarioSesion): void {
    if (!tiene(u, 'permisos.gestionar')) throw new ForbiddenException('Las horas extra las aprueba RR.HH.');
  }

  private async obtener(empresaId: number, id: number): Promise<Fila> {
    const h = await this.prisma.client.horaExtra.findFirst({ where: { id, empresaId }, include: INCLUIR });
    if (!h) throw new NotFoundException('Solicitud no encontrada');
    return h;
  }

  /** Hoy en la zona horaria de la empresa, como YYYY-MM-DD. */
  private async hoy(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return new Intl.DateTimeFormat('en-CA', { timeZone: e?.timezone || 'America/La_Paz' }).format(new Date());
  }

  /**
   * El haber basico para estimar el monto: el de la ficha; si no esta, el que
   * dice la planilla del ERP para la persona vinculada (integration_day_values).
   * Es solo una estimacion: la planilla del ERP es la que paga.
   */
  async sueldoDe(empresaId: number, empleadoId: number): Promise<number | null> {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: { ficha: { select: { salarioBasico: true } }, erpVinculo: { select: { erpEmpleado: true } } },
    });
    const s = e?.ficha?.salarioBasico;
    if (s && Number(s) > 0) return Number(s);
    const erpEmpleado = e?.erpVinculo?.erpEmpleado;
    if (!erpEmpleado || !(await erpActivo(this.prisma, empresaId))) return null;
    try {
      const hoy = await this.hoy(empresaId);
      const valores = await this.erp.valoresDelDia(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)));
      const basico = valores?.get(erpEmpleado)?.basic;
      return basico && basico > 0 ? basico : null;
    } catch {
      return null;
    }
  }

  private async recargosFeriado(empresaId: number, desde: string, hasta: string): Promise<Map<string, number>> {
    const filas = await this.prisma.client.feriado.findMany({
      where: { empresaId, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } },
      select: { fecha: true, recargo: true },
    });
    return new Map(filas.map((f) => [ISO(f.fecha), Number(f.recargo)]));
  }

  private async avisarRrhh(empresaId: number, h: Fila): Promise<void> {
    const usuarios = await this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, empresaId: true, rol: true, canEditMarks: true },
    });
    const ids: number[] = [];
    for (const x of usuarios) if ((await this.acceso.efectivos(x)).includes('permisos.gestionar')) ids.push(x.id);
    await this.avisar(ids, empresaId, h, 'hora_extra_pendiente');
  }

  private async avisar(ids: number[], empresaId: number, h: Fila, plantilla: string): Promise<void> {
    if (!ids.length) return;
    await this.prisma.client.notificacionOutbox.createMany({
      data: ids.map((id) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: id,
        destinatario: String(id),
        plantilla,
        payload: { horaExtraId: h.id, de: h.empleado.nombre, fecha: ISO(h.fecha), horas: Number(h.horasPedidas) },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async avisarSolicitante(usuarioId: number, empresaId: number, h: Fila, plantilla: string): Promise<void> {
    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId,
        canal: 'inapp',
        usuarioId,
        destinatario: String(usuarioId),
        plantilla,
        payload: { horaExtraId: h.id, fecha: ISO(h.fecha), horas: Number(h.horasAprobadas ?? h.horasPedidas), motivo: h.rechazoMotivo ?? undefined },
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
        entidad: 'hora_extra',
        entidadId: String(id),
        despues: detalle ? JSON.parse(JSON.stringify(detalle)) : undefined,
      },
    });
  }
}
