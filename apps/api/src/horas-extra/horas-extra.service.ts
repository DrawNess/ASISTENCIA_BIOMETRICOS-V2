import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  ESTADOS_HORA_EXTRA,
  TIPOS_DIA_EXTRA,
  dentroDelPlazo,
  factorPago,
  fueraDelHorario,
  horasFueraDelHorario,
  horasPedibles,
  horasPonderadasErp,
  limpiarReglasHorasExtra,
  montoHorasExtra,
  redondearHoras,
  tipoDiaExtra,
  topeDelDia,
  MARCAS_EXTRA_DESDE,
  type EstadoHoraExtra,
  type ReglasHorasExtra,
  type TipoDiaExtra,
  type CorreccionErp,
} from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { ReportesService, type DiaReporte } from '../reportes/reportes.service';
import { AreasService } from '../config/areas.service';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';
import { erpActivo } from '../integraciones/ajuste-erp';
import { FICHA_FOTO, fotoDeEmpleado } from '../fichas/foto-perfil';
import { ajustesVigentes, exigirReglasEnLaApp, feriadosDeLaEmpresa } from '../integraciones/ajustes-copia';
import { avisar } from '../movil/revisores';

/** Hasta que marca ya se aviso al jefe directo (ADR-132), por empresa. */
const CLAVE_AVISO_MARCAS = 'avisos.fuera_horario';

/** Lo marcado de mas de un dia segun la regla: solo despues de la salida, o todo lo que pase de la jornada. */
const marcadasDe = (d: DiaReporte, reglas: ReglasHorasExtra): number => (reglas.soloDespuesSalida ? d.extrasSalidaHoras : d.extrasHoras);

/**
 * Las marcas de un dia que caen fuera del horario: esas las deciden el jefe directo o
 * RR.HH. Hasta el 27/11, solo las del celular (ADR-107); desde MARCAS_EXTRA_DESDE,
 * tambien las del reloj y las manuales (ADR-132).
 */
const fueraDe = (d: DiaReporte, reglas: ReglasHorasExtra): string[] => {
  const horas = d.fecha >= MARCAS_EXTRA_DESDE ? d.marcasDelDia.map((m) => m.hora) : d.delCelular.map((m) => m.hora);
  return horas.length
    ? fueraDelHorario(
        { laborable: d.laborable, feriado: d.feriadoNombre !== null, permiso: d.permiso, asignaciones: d.asignaciones },
        horas,
        reglas.minimoMin,
      )
    : [];
};

/**
 * Lo marcado de mas de un dia con marcas del celular fuera del horario (ADR-107): lo del
 * motor o, si el motor dejo esas marcas sueltas (despues de salir por el reloj, un domingo
 * sin turno), lo que dan ellas. Lo mayor de las dos.
 */
const marcadasFuera = (d: DiaReporte, reglas: ReglasHorasExtra, fuera: string[]): number =>
  // Desde MARCAS_EXTRA_DESDE (ADR-132), lo de los tramos: despues de la salida del horario, de a pares.
  d.fecha >= MARCAS_EXTRA_DESDE
    ? d.horasTramosExtra
    : Math.max(
    marcadasDe(d, reglas),
    horasFueraDelHorario(
      { laborable: d.laborable, feriado: d.feriadoNombre !== null, permiso: d.permiso, asignaciones: d.asignaciones },
      [...d.asignaciones.map((a) => a.marca).filter((m): m is string => !!m), ...d.huerfanas],
      fuera,
      reglas.soloDespuesSalida,
    ),
  );

/** Lo que decidio RR.HH. sobre las marcas fuera del horario y todavia no se le aviso a la persona: ella no lo ve (ADR-107). */
const SIN_AVISAR: Prisma.HoraExtraWhereInput = { origen: 'fuera_horario', avisadoEn: null };

/** Lo que se le dice a la persona de un dia con marcas del celular fuera del horario. */
const LO_DECIDE_RRHH = 'Las marcas fuera del horario las revisan tu jefe o RR.HH.: a fin de mes te avisamos si cuentan como horas extra';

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
  /** 'fuera_horario': marcas del celular fuera del horario que decidio RR.HH. sin que la persona pidiera (ADR-107). */
  origen: 'pedido' | 'fuera_horario' | 'rrhh' | 'erp';
  /** Pedida y todavia sin la autorizacion del jefe de area (2026-10-20). */
  esperaJefe: boolean;
  aprobadaJefePor: string | null;
  aprobadaJefeEn: string | null;
  puede: { cancelar: boolean; aprobar: boolean; rechazar: boolean; aprobarJefe: boolean; rechazarJefe: boolean };
}

/** Un dia con marcas del celular fuera del horario, para que RR.HH. decida (ADR-107). */
export interface DiaFueraHorarioDto {
  empleadoId: number;
  empleado: { nombre: string; area: string | null; sucursal: string; fotoUrl: string | null };
  fecha: string;
  tipo: TipoDiaExtra;
  tipoTexto: string;
  factor: number;
  /** El horario del dia ('08:40–18:30'); null en un dia sin turno. */
  horario: string | null;
  /**
   * Las marcas del dia; `fuera` las que caen fuera del horario. Hasta el 27/11, solo las del
   * celular; desde MARCAS_EXTRA_DESDE, todas (ADR-132). `id`: la marca del celular si es de
   * ahi (para abrir su foto), si no la marcacion.
   */
  marcas: Array<{
    id: number;
    marcacionId: number | null;
    hora: string;
    fuera: boolean;
    origen: 'biometrico' | 'manual' | 'movil' | 'erp';
    estado: 'por_revisar' | 'aceptada' | 'rechazada';
    comentario: string | null;
  }>;
  /** Lo trabajado fuera del horario, por tramos (ADR-132). Vacio antes del 28/11. */
  tramos: Array<{ desde: string; hasta: string; horas: number }>;
  horasTrabajadas: number;
  horasMarcadas: number;
  /** Lo que se podria contar con las reglas (minimo y tope). */
  horasPropuestas: number;
  montoPropuesto: number | null;
  decision: {
    id: number;
    cuenta: boolean;
    horas: number | null;
    nota: string | null;
    por: string | null;
    en: string | null;
    /** Cuando se le aviso a la persona: desde ahi no se cambia. */
    avisadoEn: string | null;
  } | null;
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
/** Las horas de los tramos con el minimo y el redondeo de las reglas, sin tope (ADR-136: RR.HH. revisa). */
function horasSinTope(horas: number, reglas: ReglasHorasExtra): number {
  const minutos = Math.round(Math.max(0, horas) * 60);
  if (minutos <= 0 || (reglas.minimoMin > 0 && minutos < reglas.minimoMin)) return 0;
  return redondearHoras(horas, reglas);
}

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

  /**
   * Las reglas que rigen un dia (hoy si no se dice). Con los ajustes en el ERP
   * (ADR-117) son las de la version vigente ese dia: el recargo y el tope de
   * una hora extra son los del dia en que se trabajo, no los del dia del pedido.
   */
  async reglas(empresaId: number, fecha?: string): Promise<ReglasHorasExtra> {
    return (await this.reglasPorDia(empresaId))(fecha);
  }

  /** Lo mismo para muchos dias de una sola lectura: devuelve la funcion que da las reglas de cada dia. */
  async reglasPorDia(empresaId: number): Promise<(fecha?: string) => ReglasHorasExtra> {
    const [erp, fila, hoy] = await Promise.all([
      ajustesVigentes(this.prisma, empresaId),
      this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_REGLAS } } }),
      this.hoy(empresaId),
    ]);
    const propias = limpiarReglasHorasExtra((fila?.valor ?? null) as Partial<ReglasHorasExtra> | null);
    if (!erp) return () => propias;
    const cache = new Map<string, ReglasHorasExtra>();
    return (fecha = hoy) => {
      let r = cache.get(fecha);
      if (!r) {
        const v = erp.reglasHorasExtra(fecha);
        r = v ? limpiarReglasHorasExtra(v.reglas) : propias;
        cache.set(fecha, r);
      }
      return r;
    };
  }

  /** Las reglas de hoy para la pantalla, con su origen y el tope de horas del mes de la planilla del ERP. */
  async reglasVista(empresaId: number): Promise<ReglasHorasExtra & { delErp: boolean; maxHorasMes: number | null; sinAplicar: Record<string, unknown> }> {
    const hoy = await this.hoy(empresaId);
    const v = (await ajustesVigentes(this.prisma, empresaId))?.reglasHorasExtra(hoy) ?? null;
    return { ...(await this.reglas(empresaId, hoy)), delErp: v !== null, maxHorasMes: v?.reglas.maxHorasMes ?? null, sinAplicar: v?.sinAplicar ?? {} };
  }

  /** El maximo de horas extra por persona en el mes que acepta la planilla del ERP, o null si no hay tope. */
  async maxHorasMes(empresaId: number, fecha: string): Promise<number | null> {
    return (await ajustesVigentes(this.prisma, empresaId))?.reglasHorasExtra(fecha)?.reglas.maxHorasMes ?? null;
  }

  async guardarReglas(u: UsuarioSesion, entrada: Partial<ReglasHorasExtra>): Promise<ReglasHorasExtra> {
    if (!tiene(u, 'horas_extra.reglas')) throw new ForbiddenException('Las reglas de horas extra las cambian RR.HH. o el admin');
    await exigirReglasEnLaApp(this.prisma, u.empresaId, 'horasExtra', 'Las reglas de horas extra');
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
    const reglasDe = await this.reglasPorDia(u.empresaId);
    const reglas = reglasDe();
    const desde = `${mes}-01`;
    const hasta = ISO(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)));
    const hoy = await this.hoy(u.empresaId);
    const [reporte, recargos, pedidas, sueldo] = await Promise.all([
      this.reportes.construir(u.empresaId, desde, hoy < hasta ? hoy : hasta, { empleadoId }),
      this.recargosFeriado(u.empresaId, desde, hasta),
      this.prisma.client.horaExtra.findMany({
        where: { empleadoId, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) }, NOT: SIN_AVISAR },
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
      if (!(marcadasDe(d, reglasDe(d.fecha)) > 0) && !sol) continue;
      dias.push(this.diaDto(u, d, reglasDe(d.fecha), recargos, sueldo, hoy, sol, puedePedir));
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
    const reglas = await this.reglas(u.empresaId, input.fecha);
    const hoy = await this.hoy(u.empresaId);
    const plazo = dentroDelPlazo(input.fecha, hoy, reglas);
    if (!plazo.ok) throw new BadRequestException(plazo.motivo);
    const [reporte, recargos, sueldo] = await Promise.all([
      this.reportes.construir(u.empresaId, input.fecha, input.fecha, { empleadoId }),
      this.recargosFeriado(u.empresaId, input.fecha, input.fecha),
      this.sueldoDe(u.empresaId, empleadoId),
    ]);
    const d = reporte[0]?.dias.find((x) => x.fecha === input.fecha);
    if (!d) throw new BadRequestException('No se pudo calcular ese día');
    // Las marcas del celular fuera del horario no se piden: las decide RR.HH. (ADR-107).
    if (fueraDe(d, reglas).length) throw new BadRequestException(`${LO_DECIDE_RRHH}.`);
    const vigente = await this.prisma.client.horaExtra.findFirst({
      where: { empleadoId, fecha: new Date(`${input.fecha}T00:00:00Z`), estado: { in: ['solicitada', 'aprobada_jefe', 'aprobada'] } },
    });
    if (vigente) {
      // Lo que RR.HH. decidio y todavia no se aviso no se nombra.
      throw new BadRequestException(vigente.origen === 'fuera_horario' && !vigente.avisadoEn ? 'Ese día lo revisa RR.HH.' : `Ese día ${YA_ESTA[vigente.estado]}`);
    }
    const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
    const factor = factorPago(tipo, reglas, recargos.get(input.fecha), input.fecha);
    const pedible = horasPedibles(marcadasDe(d, reglas), tipo, reglas, d.fecha);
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
      where: { empleadoId, NOT: SIN_AVISAR },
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
    if (h.origen === 'fuera_horario' && !h.avisadoEn && !tiene(u, 'permisos.gestionar')) throw new NotFoundException('Solicitud no encontrada');
    return this.dto(u, h);
  }

  async aprobar(u: UsuarioSesion, id: number, input: { horas?: number; nota?: string }): Promise<HoraExtraDto> {
    this.exigirGestionar(u);
    const h = await this.obtener(u.empresaId, id);
    if (h.estado !== 'solicitada' && h.estado !== 'aprobada_jefe') throw new BadRequestException(`El pedido ${YA_ESTA[h.estado]}`);
    if (h.empleadoId === u.empleadoId) throw new ForbiddenException('Tus horas extra las aprueba otra persona de RR.HH.');
    const reglas = await this.reglas(u.empresaId, ISO(h.fecha));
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

  // ---------- marcas del celular fuera del horario: decide RR.HH. (ADR-107) ----------

  /**
   * Los dias del mes con marcas del celular fuera del horario de la persona,
   * con lo que se podria contar y lo que ya decidio RR.HH. Lo que la persona
   * pidio por su cuenta va por la bandeja de siempre y no aparece aca.
   */
  async fueraDeHorario(u: UsuarioSesion, mes: string): Promise<{ mes: string; pendientes: number; dias: DiaFueraHorarioDto[] }> {
    // RR.HH. ve a toda la empresa; el jefe directo, solo a su gente (ADR-132).
    const mios = await this.genteQueDecide(u);
    const reglasDe = await this.reglasPorDia(u.empresaId);
    const hoy = await this.hoy(u.empresaId);
    const desde = `${mes}-01`;
    const finMes = ISO(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)));
    const hasta = hoy < finMes ? hoy : finMes;
    if (desde > hasta) return { mes, pendientes: 0, dias: [] };
    // Quienes marcaron desde el celular ese mes (un dia de mas a cada lado por la zona horaria).
    const conCelular = await this.prisma.client.marcaMovil.findMany({
      where: {
        empresaId: u.empresaId,
        estado: { not: 'rechazada' },
        hora: { gte: new Date(`${sumarDias(desde, -1)}T00:00:00Z`), lt: new Date(`${sumarDias(hasta, 2)}T00:00:00Z`) },
      },
      select: { empleadoId: true },
      distinct: ['empleadoId'],
    });
    // Desde MARCAS_EXTRA_DESDE (ADR-132) cuentan tambien las del reloj y las manuales: entra quien marco.
    const desdeTodas = desde > MARCAS_EXTRA_DESDE ? desde : MARCAS_EXTRA_DESDE;
    const conMarcas =
      hasta >= MARCAS_EXTRA_DESDE
        ? await this.prisma.client.marcacion.findMany({
            where: {
              empresaId: u.empresaId,
              empleadoId: { not: null },
              punchLocal: { gte: new Date(`${desdeTodas}T00:00:00Z`), lt: new Date(`${sumarDias(hasta, 1)}T00:00:00Z`) },
            },
            select: { empleadoId: true },
            distinct: ['empleadoId'],
          })
        : [];
    const ids = [...new Set([...conCelular.map((x) => x.empleadoId), ...conMarcas.map((x) => x.empleadoId!)])].filter(
      (id) => !mios || mios.has(id),
    );
    if (!ids.length) return { mes, pendientes: 0, dias: [] };
    const [reporte, recargos, filas] = await Promise.all([
      this.reportes.construir(u.empresaId, desde, hasta, { empleadoIds: ids }),
      this.recargosFeriado(u.empresaId, desde, hasta),
      this.prisma.client.horaExtra.findMany({
        where: { empresaId: u.empresaId, empleadoId: { in: ids }, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } },
        include: INCLUIR,
        orderBy: { id: 'desc' },
      }),
    ]);
    const idsCelular = reporte.flatMap((e) => e.dias.flatMap((d) => d.delCelular.map((m) => m.id)));
    const comentarios = new Map(
      (await this.prisma.client.marcaMovil.findMany({ where: { id: { in: idsCelular } }, select: { id: true, comentario: true } })).map((m) => [m.id, m.comentario]),
    );
    const sueldos = new Map<number, number | null>();
    const dias: DiaFueraHorarioDto[] = [];
    for (const e of reporte) {
      for (const d of e.dias) {
        const reglas = reglasDe(d.fecha);
        const fuera = fueraDe(d, reglas);
        if (!fuera.length) continue;
        const delDia = filas.filter((f) => f.empleadoId === e.empleadoId && ISO(f.fecha) === d.fecha);
        // Lo pidio la persona: se resuelve en la bandeja de horas extra.
        if (delDia.some((f) => f.origen === 'pedido' && this.vigente(f))) continue;
        if (!sueldos.has(e.empleadoId)) sueldos.set(e.empleadoId, await this.sueldoDe(u.empresaId, e.empleadoId));
        dias.push(this.diaFueraDto(e, d, fuera, reglas, recargos, sueldos.get(e.empleadoId) ?? null, comentarios, delDia.find((f) => f.origen === 'fuera_horario') ?? null));
      }
    }
    // Primero lo que falta decidir, y de lo mas nuevo a lo mas viejo.
    dias.sort((a, b) => Number(!!a.decision) - Number(!!b.decision) || b.fecha.localeCompare(a.fecha) || a.empleado.nombre.localeCompare(b.empleado.nombre));
    return { mes, pendientes: dias.filter((x) => !x.decision).length, dias };
  }

  /**
   * RR.HH. decide si las marcas fuera del horario de un dia cuentan como horas
   * extra. Cuentan: quedan como horas extra aprobadas y van a la planilla del
   * mes. No cuentan: quedan rechazadas. La persona no se entera hasta fin de
   * mes (AvisoFueraHorarioService); hasta ese aviso, la decision se puede cambiar.
   */
  async decidirFueraDeHorario(
    u: UsuarioSesion,
    input: { empleadoId: number; fecha: string; cuenta: boolean; horas?: number; nota?: string },
  ): Promise<DiaFueraHorarioDto> {
    const mios = await this.genteQueDecide(u);
    if (mios && !mios.has(input.empleadoId)) throw new ForbiddenException('Solo decides por la gente que tienes a cargo directamente');
    if (input.empleadoId === u.empleadoId) throw new ForbiddenException('Tus horas extra las decide tu jefe o RR.HH.');
    const empleado = await this.prisma.client.empleado.findFirst({ where: { id: input.empleadoId, empresaId: u.empresaId }, select: { id: true } });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    const reglas = await this.reglas(u.empresaId, input.fecha);
    if (input.fecha > (await this.hoy(u.empresaId))) throw new BadRequestException('Ese día todavía no llega');
    const [reporte, recargos, sueldo, delDia] = await Promise.all([
      this.reportes.construir(u.empresaId, input.fecha, input.fecha, { empleadoId: input.empleadoId }),
      this.recargosFeriado(u.empresaId, input.fecha, input.fecha),
      this.sueldoDe(u.empresaId, input.empleadoId),
      this.prisma.client.horaExtra.findMany({ where: { empleadoId: input.empleadoId, fecha: new Date(`${input.fecha}T00:00:00Z`) }, include: INCLUIR, orderBy: { id: 'desc' } }),
    ]);
    const e = reporte[0];
    const d = e?.dias.find((x) => x.fecha === input.fecha);
    if (!e || !d) throw new BadRequestException('No se pudo calcular ese día');
    const fuera = fueraDe(d, reglas);
    if (!fuera.length) throw new BadRequestException('Ese día no tiene marcas fuera del horario');
    if (delDia.some((f) => f.origen === 'pedido' && this.vigente(f))) {
      throw new BadRequestException('La persona ya pidió ese día: se resuelve en la bandeja de horas extra');
    }
    const previa = delDia.find((f) => f.origen === 'fuera_horario') ?? null;
    if (previa?.avisadoEn) throw new BadRequestException('Ya se le avisó a la persona: la decisión no se cambia');

    const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
    const factor = factorPago(tipo, reglas, recargos.get(input.fecha), input.fecha);
    const marcadas = marcadasFuera(d, reglas, fuera);
    const propuesta = horasPedibles(marcadas, tipo, reglas, d.fecha).horas;
    let horas = 0;
    if (input.cuenta) {
      horas = input.horas != null ? redondearHoras(input.horas, reglas) : propuesta;
      if (!(horas > 0)) throw new BadRequestException('Escribe cuántas horas cuentan');
      const tope = topeDelDia(tipo, reglas, input.fecha) ?? 24;
      if (horas > tope) throw new BadRequestException(`El tope es de ${tope} h por día`);
    }
    const nota = input.nota?.trim() || null;
    const datos = {
      tipo,
      factor,
      horasMarcadas: marcadas,
      horasPedidas: input.cuenta ? horas : propuesta,
      horasAprobadas: input.cuenta ? horas : null,
      motivo: `${d.fecha >= MARCAS_EXTRA_DESDE ? 'Marcas' : 'Marcas del celular'} fuera del horario: ${fuera.map((h) => h.slice(0, 5)).join(', ')}`,
      nota,
      estado: (input.cuenta ? 'aprobada' : 'rechazada') as EstadoHoraExtra,
      rechazoMotivo: input.cuenta ? null : (nota ?? 'No cuenta como horas extra'),
      sueldoBase: sueldo,
      montoEstimado: input.cuenta && sueldo ? montoHorasExtra(sueldo, horas, factor, reglas) : null,
      resueltoPorId: u.id,
      resueltoEn: new Date(),
    };
    const r = previa
      ? await this.prisma.client.horaExtra.update({ where: { id: previa.id }, data: datos, include: INCLUIR })
      : await this.prisma.client.horaExtra.create({
          data: {
            ...datos,
            empresaId: u.empresaId,
            empleadoId: input.empleadoId,
            fecha: new Date(`${input.fecha}T00:00:00Z`),
            origen: 'fuera_horario',
            solicitadoPorId: u.id,
          },
          include: INCLUIR,
        });
    await this.auditar(u, r.id, 'horas_extra.fuera_horario', {
      empleadoId: input.empleadoId,
      fecha: input.fecha,
      cuenta: input.cuenta,
      horas: input.cuenta ? horas : 0,
      marcas: fuera,
      ...(previa ? { antes: { estado: previa.estado, horas: num(previa.horasAprobadas) } } : {}),
    });
    const comentarios = new Map(
      (await this.prisma.client.marcaMovil.findMany({ where: { id: { in: d.delCelular.map((m) => m.id) } }, select: { id: true, comentario: true } })).map((m) => [m.id, m.comentario]),
    );
    return this.diaFueraDto(e, d, fuera, reglas, recargos, sueldo, comentarios, r);
  }

  private diaFueraDto(
    e: { empleadoId: number; nombre: string; area: string | null; sucursal: string; fotoUrl: string | null },
    d: DiaReporte,
    fuera: string[],
    reglas: ReglasHorasExtra,
    recargos: Map<string, number>,
    sueldo: number | null,
    comentarios: Map<number, string | null>,
    f: Fila | null,
  ): DiaFueraHorarioDto {
    const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
    const factor = factorPago(tipo, reglas, recargos.get(d.fecha), d.fecha);
    const marcadas = marcadasFuera(d, reglas, fuera);
    const propuesta = horasPedibles(marcadas, tipo, reglas, d.fecha).horas;
    const entrada = d.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
    const salida = [...d.asignaciones].reverse().find((a) => a.rol === 'salida_jornada')?.esperado;
    return {
      empleadoId: e.empleadoId,
      empleado: { nombre: e.nombre, area: e.area, sucursal: e.sucursal, fotoUrl: e.fotoUrl },
      fecha: d.fecha,
      tipo,
      tipoTexto: TIPOS_DIA_EXTRA[tipo],
      factor,
      horario: d.laborable && entrada && salida ? `${entrada}–${salida}` : null,
      marcas:
        d.fecha >= MARCAS_EXTRA_DESDE
          ? d.marcasDelDia.map((x) => {
              const cel = x.origen === 'movil' ? d.delCelular.find((c) => c.hora === x.hora) : undefined;
              return {
                id: cel?.id ?? x.marcacionId,
                marcacionId: x.marcacionId,
                hora: x.hora,
                fuera: fuera.includes(x.hora),
                origen: x.origen,
                estado: cel?.estado ?? 'aceptada',
                comentario: cel ? (comentarios.get(cel.id) ?? null) : null,
              };
            })
          : d.delCelular.map((m) => ({
              id: m.id,
              marcacionId: null,
              hora: m.hora,
              fuera: fuera.includes(m.hora),
              origen: 'movil' as const,
              estado: m.estado,
              comentario: comentarios.get(m.id) ?? null,
            })),
      tramos: d.tramosExtra,
      horasTrabajadas: d.horasTrabajadas,
      horasMarcadas: marcadas,
      horasPropuestas: propuesta,
      montoPropuesto: sueldo && propuesta > 0 ? montoHorasExtra(sueldo, propuesta, factor, reglas) : null,
      decision: f
        ? {
            id: f.id,
            cuenta: f.estado === 'aprobada',
            horas: f.estado === 'aprobada' ? num(f.horasAprobadas) : null,
            nota: f.nota,
            por: f.resueltoPor ? f.resueltoPor.nombreCompleto || f.resueltoPor.email : null,
            en: f.resueltoEn?.toISOString() ?? null,
            avisadoEn: f.avisadoEn?.toISOString() ?? null,
          }
        : null,
    };
  }

  // ---------- horas extra que registra RR.HH. (ADR-136) ----------

  /**
   * Los dias de una persona con lo que dan sus marcas, para que RR.HH. registre las horas
   * extra: lo trabajado despues de la salida del horario, de a pares (el almuerzo no cuenta);
   * sin horario, todo lo trabajado. En cualquier fecha, tambien antes del 28/11. Sin tope.
   */
  async registroDias(u: UsuarioSesion, empleadoId: number, desde: string, hasta: string) {
    if (!tiene(u, 'permisos.gestionar')) throw new ForbiddenException('Las horas extra las registra RR.HH.');
    if (desde > hasta) throw new BadRequestException('El primer día va antes del último');
    if ((Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > 62) throw new BadRequestException('Hasta dos meses de una vez');
    const hoy = await this.hoy(u.empresaId);
    const tope = hasta > hoy ? hoy : hasta;
    const [reporte, recargos, sueldo, filas] = await Promise.all([
      this.reportes.construir(u.empresaId, desde, tope, { empleadoId, incluirInactivos: true }),
      this.recargosFeriado(u.empresaId, desde, tope),
      this.sueldoDe(u.empresaId, empleadoId),
      this.prisma.client.horaExtra.findMany({
        where: { empresaId: u.empresaId, empleadoId, fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${tope}T00:00:00Z`) } },
        include: INCLUIR,
        orderBy: { id: 'desc' },
      }),
    ]);
    const e = reporte[0];
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const dias = [];
    for (const d of e.dias) {
      const existentes = filas.filter((f) => ISO(f.fecha) === d.fecha);
      if (!d.nMarcas && !existentes.length) continue;
      const reglas = await this.reglas(u.empresaId, d.fecha);
      const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
      const factor = factorPago(tipo, reglas, recargos.get(d.fecha), d.fecha);
      const salida = [...d.asignaciones].reverse().find((a) => a.rol === 'salida_jornada')?.esperado ?? null;
      const propuesta = horasSinTope(d.horasTramosExtra, reglas);
      const vigente = existentes.find((f) => this.vigente(f)) ?? null;
      dias.push({
        fecha: d.fecha,
        tipo,
        tipoTexto: TIPOS_DIA_EXTRA[tipo],
        factor,
        /** Desde que hora cuenta: la salida del horario; sin horario, todo el dia. */
        desde: d.laborable && salida ? salida.slice(0, 5) : null,
        marcas: d.marcasDelDia.map((x) => ({ hora: x.hora.slice(0, 5), origen: x.origen, rol: x.rol })),
        tramos: d.tramosExtra.map((t) => ({ desde: t.desde.slice(0, 5), hasta: t.hasta.slice(0, 5), horas: t.horas })),
        tramoAbierto: d.tramoAbierto,
        horasMarcadas: d.horasTramosExtra,
        horasPropuestas: propuesta,
        montoPropuesto: sueldo && propuesta > 0 ? montoHorasExtra(sueldo, propuesta, factor, reglas) : null,
        /** Lo que ya hay ese dia: un pedido de la persona, una decision del jefe o lo que registro RR.HH. */
        ya: vigente
          ? {
              id: vigente.id,
              origen: vigente.origen,
              estado: vigente.estado,
              estadoTexto: ESTADOS_HORA_EXTRA[vigente.estado],
              horas: num(vigente.horasAprobadas) ?? Number(vigente.horasPedidas),
              por: vigente.resueltoPor ? vigente.resueltoPor.nombreCompleto || vigente.resueltoPor.email : null,
            }
          : null,
      });
    }
    return { empleado: { id: e.empleadoId, nombre: e.nombre, sucursal: e.sucursal, area: e.area }, sueldo: sueldo !== null, dias };
  }

  /**
   * RR.HH. registra las horas extra de unos dias (ADR-136): quedan aprobadas y van a la
   * planilla del mes. Sin tope (RR.HH. revisa); hasta 16 h por dia, como acepta el ERP. Un
   * dia que la persona pidio y espera se resuelve en la bandeja; lo que decidio el jefe o
   * RR.HH. antes, se reemplaza.
   */
  async registrar(u: UsuarioSesion, input: { empleadoId: number; dias: Array<{ fecha: string; horas: number; nota?: string | null }> }) {
    if (!tiene(u, 'permisos.gestionar')) throw new ForbiddenException('Las horas extra las registra RR.HH.');
    if (input.empleadoId === u.empleadoId) throw new ForbiddenException('Tus horas extra las registra otra persona de RR.HH.');
    const fechas = input.dias.map((d) => d.fecha).sort();
    if (new Set(fechas).size !== fechas.length) throw new BadRequestException('Un día va una sola vez');
    const hoy = await this.hoy(u.empresaId);
    if (fechas.some((f) => f > hoy)) throw new BadRequestException('Hay un día que todavía no llega');
    const [reporte, recargos, sueldo, filas] = await Promise.all([
      this.reportes.construir(u.empresaId, fechas[0]!, fechas[fechas.length - 1]!, { empleadoId: input.empleadoId, incluirInactivos: true }),
      this.recargosFeriado(u.empresaId, fechas[0]!, fechas[fechas.length - 1]!),
      this.sueldoDe(u.empresaId, input.empleadoId),
      this.prisma.client.horaExtra.findMany({
        where: { empresaId: u.empresaId, empleadoId: input.empleadoId, fecha: { in: fechas.map((f) => new Date(`${f}T00:00:00Z`)) } },
        orderBy: { id: 'desc' },
      }),
    ]);
    const e = reporte[0];
    if (!e) throw new NotFoundException('Empleado no encontrado');
    // Primero se revisa todo; si un dia no se puede, no se guarda ninguno.
    const planes = [];
    for (const dia of input.dias) {
      const d = e.dias.find((x) => x.fecha === dia.fecha);
      if (!d) throw new BadRequestException(`No se pudo calcular el ${dia.fecha}`);
      const delDia = filas.filter((f) => ISO(f.fecha) === dia.fecha);
      const pedido = delDia.find((f) => f.origen === 'pedido' && (f.estado === 'solicitada' || f.estado === 'aprobada_jefe'));
      if (pedido) throw new BadRequestException(`El ${dia.fecha} la persona ya pidió horas extra: resuélvelo en la bandeja`);
      if (!(dia.horas > 0) || dia.horas > 16) throw new BadRequestException(`El ${dia.fecha}: las horas van de 0 a 16`);
      const reglas = await this.reglas(u.empresaId, dia.fecha);
      const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
      const factor = factorPago(tipo, reglas, recargos.get(dia.fecha), dia.fecha);
      const horas = Math.round(dia.horas * 100) / 100;
      const previa = delDia.find((f) => f.origen !== 'pedido' || f.estado === 'aprobada') ?? null;
      planes.push({ dia, d, reglas, tipo, factor, horas, previa });
    }
    const ids: number[] = [];
    for (const p of planes) {
      const tramos = p.d.tramosExtra.map((t) => `${t.desde.slice(0, 5)} a ${t.hasta.slice(0, 5)}`).join(', ');
      const nota = p.dia.nota?.trim() || null;
      const datos = {
        tipo: p.tipo,
        factor: p.factor,
        horasMarcadas: p.d.horasTramosExtra,
        horasPedidas: p.horas,
        horasAprobadas: p.horas,
        motivo: `Registrada por RR.HH.${tramos ? `: ${tramos}` : ''}`,
        nota,
        estado: 'aprobada' as EstadoHoraExtra,
        rechazoMotivo: null,
        sueldoBase: sueldo,
        montoEstimado: sueldo ? montoHorasExtra(sueldo, p.horas, p.factor, p.reglas) : null,
        origen: 'rrhh',
        resueltoPorId: u.id,
        resueltoEn: new Date(),
      };
      const r = p.previa
        ? await this.prisma.client.horaExtra.update({ where: { id: p.previa.id }, data: datos })
        : await this.prisma.client.horaExtra.create({
            data: { ...datos, empresaId: u.empresaId, empleadoId: input.empleadoId, fecha: new Date(`${p.dia.fecha}T00:00:00Z`), solicitadoPorId: u.id },
          });
      ids.push(r.id);
      await this.auditar(u, r.id, 'horas_extra.registrar', {
        empleadoId: input.empleadoId,
        fecha: p.dia.fecha,
        horas: p.horas,
        horasMarcadas: p.d.horasTramosExtra,
        ...(p.previa ? { antes: { origen: p.previa.origen, estado: p.previa.estado, horas: num(p.previa.horasAprobadas) ?? Number(p.previa.horasPedidas) } } : {}),
      });
    }
    return { registradas: ids.length };
  }

  /**
   * Las horas extra que RR.HH. corrigio en el ERP (ADR-136, lugar 'extra' de sus correcciones):
   * quedan como `hora_extra` aprobada con origen 'erp' y van a la planilla. Si en la app se
   * registro o decidio ese dia despues, gana la app. 0 horas: no cuenta. La que el ERP deja
   * de mandar (anulada) se cancela. Devuelve cuantas cambio.
   */
  async sincronizarExtrasErp(empresaId: number, lista: CorreccionErp[]): Promise<number> {
    const db = this.prisma.client;
    const extras = lista.filter((c) => c.lugar === 'extra');
    const codigos = [...new Set(extras.flatMap((c) => (c.empleado ? [c.empleado] : [])))];
    const vinculos = codigos.length
      ? await db.erpVinculo.findMany({ where: { empresaId, erpEmpleado: { in: codigos } }, select: { erpEmpleado: true, empleadoId: true } })
      : [];
    const idDe = new Map(vinculos.map((v) => [v.erpEmpleado, v.empleadoId]));
    const admin = await db.usuario.findFirst({ where: { empresaId, rol: 'admin', activo: true }, orderBy: { id: 'asc' }, select: { id: true } });
    if (!admin) return 0;
    let cambios = 0;
    const vigentes = new Set<string>();
    for (const c of extras) {
      const empleadoId = c.empleado ? idDe.get(c.empleado) : c.empleadoApp;
      if (!empleadoId) continue;
      vigentes.add(`${empleadoId}|${c.fecha}`);
      const fecha = new Date(`${c.fecha}T00:00:00Z`);
      const delDia = await db.horaExtra.findMany({ where: { empresaId, empleadoId, fecha }, orderBy: { id: 'desc' } });
      const enErp = Date.parse(c.en);
      const propia = delDia.find((f) => f.origen === 'erp') ?? null;
      // Lo que se registro o decidio en la app despues de la correccion del ERP gana.
      const despuesEnApp = delDia.find((f) => f.origen !== 'erp' && f.resueltoEn && f.resueltoEn.getTime() > enErp && f.estado === 'aprobada');
      if (despuesEnApp) continue;
      const pendiente = delDia.find((f) => f.origen === 'pedido' && (f.estado === 'solicitada' || f.estado === 'aprobada_jefe'));
      if (pendiente) continue; // la persona pidio y espera: se resuelve en la bandeja
      const previa = propia ?? delDia.find((f) => this.vigente(f)) ?? null;
      const motivo = `Corregida en el ERP${c.por ? ` por ${c.por}` : ''}${c.motivo ? `: ${c.motivo}` : ''}`;
      const horas = Math.round((c.horas ?? 0) * 100) / 100;
      if (previa && previa.origen === 'erp' && Number(previa.horasAprobadas ?? 0) === horas && previa.estado === (horas > 0 ? 'aprobada' : 'rechazada')) continue;
      if (!(horas > 0) && !previa) continue;
      const reglas = await this.reglas(empresaId, c.fecha);
      const reporte = await this.reportes.construir(empresaId, c.fecha, c.fecha, { empleadoId, incluirInactivos: true });
      const d = reporte[0]?.dias[0];
      if (!d) continue;
      const tipo = tipoDiaExtra({ laborable: d.laborable, feriado: d.feriadoNombre !== null });
      const factor = factorPago(tipo, reglas, (await this.recargosFeriado(empresaId, c.fecha, c.fecha)).get(c.fecha), c.fecha);
      const sueldo = await this.sueldoDe(empresaId, empleadoId);
      const datos = {
        tipo,
        factor,
        horasMarcadas: d.horasTramosExtra,
        horasPedidas: horas,
        horasAprobadas: horas > 0 ? horas : null,
        motivo: c.nota ? `${motivo} (${c.nota})` : motivo,
        nota: null,
        estado: (horas > 0 ? 'aprobada' : 'rechazada') as EstadoHoraExtra,
        rechazoMotivo: horas > 0 ? null : 'Corregida a 0 en el ERP',
        sueldoBase: sueldo,
        montoEstimado: horas > 0 && sueldo ? montoHorasExtra(sueldo, horas, factor, reglas) : null,
        origen: 'erp',
        resueltoPorId: admin.id,
        resueltoEn: new Date(enErp),
      };
      const r = previa
        ? await db.horaExtra.update({ where: { id: previa.id }, data: datos })
        : await db.horaExtra.create({ data: { ...datos, empresaId, empleadoId, fecha, solicitadoPorId: admin.id } });
      await db.auditoria.create({
        data: {
          empresaId,
          usuarioId: null,
          accion: 'horas_extra.correccion_erp',
          entidad: 'hora_extra',
          entidadId: String(r.id),
          despues: { empleadoId, fecha: c.fecha, horas, erpId: c.id, por: c.por },
        },
      });
      cambios++;
    }
    // Las del ERP que ya no vienen (anuladas alla) dejan de valer.
    const viejas = await db.horaExtra.findMany({ where: { empresaId, origen: 'erp', estado: 'aprobada' }, select: { id: true, empleadoId: true, fecha: true } });
    for (const v of viejas) {
      if (vigentes.has(`${v.empleadoId}|${ISO(v.fecha)}`)) continue;
      await db.horaExtra.update({ where: { id: v.id }, data: { estado: 'cancelada', rechazoMotivo: 'La corrección se anuló en el ERP' } });
      await db.auditoria.create({ data: { empresaId, usuarioId: null, accion: 'horas_extra.correccion_erp_anulada', entidad: 'hora_extra', entidadId: String(v.id) } });
      cambios++;
    }
    return cambios;
  }

  // ---------- aviso al jefe directo de cada marca fuera del horario (ADR-132) ----------

  /**
   * Las marcas nuevas desde la ultima vuelta: cada una que cae fuera del horario le
   * avisa a los jefes directos de la persona (o a RR.HH., si no tiene jefe), que deciden
   * si cuenta como hora extra. Vale para el reloj, el celular y las manuales, desde
   * MARCAS_EXTRA_DESDE. La primera vez solo deja la marca de hasta donde se miro: no
   * avisa lo de antes del deploy. Devuelve cuantos avisos salieron.
   */
  async avisarMarcasNuevas(empresaId: number): Promise<number> {
    const db = this.prisma.client;
    const fila = await db.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_AVISO_MARCAS } } });
    const desdeId = typeof (fila?.valor as { ultimoId?: unknown } | null)?.ultimoId === 'number' ? (fila!.valor as { ultimoId: number }).ultimoId : null;
    const guardar = (ultimoId: number) =>
      db.ajuste.upsert({
        where: { empresaId_clave: { empresaId, clave: CLAVE_AVISO_MARCAS } },
        create: { empresaId, clave: CLAVE_AVISO_MARCAS, valor: { ultimoId } },
        update: { valor: { ultimoId } },
      });
    if (desdeId === null) {
      const ultima = await db.marcacion.findFirst({ where: { empresaId }, orderBy: { id: 'desc' }, select: { id: true } });
      await guardar(ultima?.id ?? 0);
      return 0;
    }
    const nuevas = await db.marcacion.findMany({
      where: { empresaId, id: { gt: desdeId }, empleadoId: { not: null }, punchLocal: { gte: new Date(`${MARCAS_EXTRA_DESDE}T00:00:00Z`) } },
      orderBy: { id: 'asc' },
      take: 300,
      select: { id: true, empleadoId: true, punchLocal: true, origen: true, dispositivo: { select: { alias: true } } },
    });
    if (!nuevas.length) {
      const ultima = await db.marcacion.findFirst({ where: { empresaId, id: { gt: desdeId } }, orderBy: { id: 'desc' }, select: { id: true } });
      if (ultima) await guardar(ultima.id);
      return 0;
    }
    const fechas = nuevas.map((m) => ISO(m.punchLocal)).sort();
    // Un dia antes: la marca de la madrugada puede ser la salida del dia anterior.
    const desde = sumarDias(fechas[0]!, -1) < MARCAS_EXTRA_DESDE ? MARCAS_EXTRA_DESDE : sumarDias(fechas[0]!, -1);
    const hasta = fechas[fechas.length - 1]!;
    const ids = [...new Set(nuevas.map((m) => m.empleadoId!))];
    const [reporte, reglasDe, jefes, rrhh] = await Promise.all([
      this.reportes.construir(empresaId, desde, hasta, { empleadoIds: ids }),
      this.reglasPorDia(empresaId),
      this.areas.jefesDirectosPorEmpleado(empresaId),
      this.usuariosQueGestionan(empresaId),
    ]);
    let avisos = 0;
    for (const m of nuevas) {
      const e = reporte.find((x) => x.empleadoId === m.empleadoId);
      const d = e?.dias.find((x) => x.marcasDelDia.some((y) => y.marcacionId === m.id));
      if (!e || !d) continue;
      const hora = d.marcasDelDia.find((y) => y.marcacionId === m.id)!.hora;
      if (!fueraDe(d, reglasDe(d.fecha)).includes(hora)) continue;
      const destino = jefes.get(e.empleadoId)?.length ? jefes.get(e.empleadoId)! : rrhh;
      const usuarioPropio = await db.usuario.findFirst({ where: { empleadoId: e.empleadoId }, select: { id: true } });
      const a = destino.filter((id) => id !== usuarioPropio?.id);
      if (!a.length) continue;
      await avisar(this.prisma, empresaId, a, 'marca_fuera_horario', {
        empleadoId: e.empleadoId,
        de: e.nombre,
        fecha: d.fecha,
        hora: hora.slice(0, 5),
        donde: m.origen === 'movil' ? 'desde el celular' : m.origen === 'manual' ? 'a mano (RR.HH.)' : m.dispositivo?.alias ? `en el reloj ${m.dispositivo.alias}` : 'en el reloj',
      });
      avisos += a.length;
    }
    await guardar(nuevas[nuevas.length - 1]!.id);
    return avisos;
  }

  /** Los usuarios activos que deciden por toda la empresa (`permisos.gestionar`): RR.HH. */
  private async usuariosQueGestionan(empresaId: number): Promise<number[]> {
    const usuarios = await this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, empresaId: true, rol: true, canEditMarks: true },
    });
    const ids: number[] = [];
    for (const u of usuarios) if ((await this.acceso.efectivos(u)).includes('permisos.gestionar')) ids.push(u.id);
    return ids;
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
      { horasReales: number; horasPonderadas: number; lineas: Array<{ fecha: string; horas: number; tipo: TipoDiaExtra; factor: number; motivo: string; origen: string }> }
    >();
    for (const f of filas) {
      const horas = Number(f.horasAprobadas ?? f.horasPedidas);
      const factor = Number(f.factor);
      const e = porEmpleado.get(f.empleadoId) ?? { horasReales: 0, horasPonderadas: 0, lineas: [] };
      e.horasReales = Math.round((e.horasReales + horas) * 100) / 100;
      e.horasPonderadas = Math.round((e.horasPonderadas + horasPonderadasErp(horas, factor)) * 100) / 100;
      e.lineas.push({ fecha: ISO(f.fecha), horas, tipo: f.tipo as TipoDiaExtra, factor, motivo: f.motivo, origen: f.origen });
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
    const factor = factorPago(tipo, reglas, recargos.get(d.fecha), d.fecha);
    const pedible = horasPedibles(marcadasDe(d, reglas), tipo, reglas, d.fecha);
    const plazo = dentroDelPlazo(d.fecha, hoy, reglas);
    let motivoNo: string | null = null;
    if (sol && this.vigente(sol)) motivoNo = sol.estado === 'aprobada' ? 'Ya aprobado' : 'Ya pedido, espera a RR.HH.';
    else if (sol?.origen === 'fuera_horario') motivoNo = 'Lo decidió RR.HH.';
    else if (fueraDe(d, reglas).length) motivoNo = LO_DECIDE_RRHH;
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
      origen: f.origen === 'fuera_horario' || f.origen === 'rrhh' || f.origen === 'erp' ? f.origen : 'pedido',
      esperaJefe,
      aprobadaJefePor: f.aprobadaJefePor ? f.aprobadaJefePor.nombreCompleto || f.aprobadaJefePor.email : null,
      aprobadaJefeEn: f.aprobadaJefeEn?.toISOString() ?? null,
      puede: {
        cancelar: mio && f.origen === 'pedido' && (f.estado === 'solicitada' || f.estado === 'aprobada_jefe'),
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

  /**
   * A quienes les decide este usuario las marcas fuera del horario (ADR-132): null si es
   * RR.HH. (toda la empresa); si no, la gente de la que es jefe directo. Sin nadie, 403.
   */
  private async genteQueDecide(u: UsuarioSesion): Promise<Set<number> | null> {
    if (tiene(u, 'permisos.gestionar')) return null;
    const jefes = await this.areas.jefesDirectosPorEmpleado(u.empresaId);
    const mios = new Set([...jefes].filter(([, us]) => us.includes(u.id)).map(([id]) => id));
    if (!mios.size) throw new ForbiddenException('Las marcas fuera del horario las deciden el jefe directo o RR.HH.');
    return mios;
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
    // Los de toda la empresa: el feriado de una sola unidad (ADR-116) no da recargo a quien no es de ahi.
    const filas = await feriadosDeLaEmpresa(
      this.prisma,
      empresaId,
      { desde: new Date(`${desde}T00:00:00Z`), hasta: new Date(`${hasta}T00:00:00Z`) },
      { soloDeTodos: true },
    );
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

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
