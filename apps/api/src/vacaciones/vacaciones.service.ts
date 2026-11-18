import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import type { Prisma, TipoPermiso, VacacionAjusteTipo } from '@asistencia/db';
import {
  ESCALA_BOLIVIA,
  VACACION_DIAS_COMPLETOS,
  calcularSaldoVacaciones,
  libroVacaciones,
  previaSolicitud,
  type AjusteVacacion,
  type ConsumoVacacion,
  type EscalaTramo,
  type PreviaSolicitud,
  type ResumenVacaciones,
} from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { erpActivo } from '../integraciones/ajuste-erp';
import { ReportesService } from '../reportes/reportes.service';
import { AreasService } from '../config/areas.service';
import { PERMISO_VALE } from '../permisos/permiso-vale';
import { ajustesVigentes, exigirReglasEnLaApp, feriadosDeLaEmpresa } from '../integraciones/ajustes-copia';
import { colectivasDesdeErp } from '../integraciones/colectivas-copia';

/** Tipos de permiso que descuentan del saldo de vacacion. */
export const TIPOS_QUE_DESCUENTAN: TipoPermiso[] = ['vacacion', 'a_cuenta_vacacion'];

/** Reglas por empresa (tabla `ajuste`, clave 'vacaciones'). */
export interface ConfigVacaciones {
  /** Que cuenta como dia habil: el horario de cada persona, o lunes a viernes fijo. */
  diasHabiles: 'horario' | 'lunes_viernes';
  /** Pedir mas dias de los que se tienen, con aprobacion de RRHH y saldo negativo. */
  permitirAdelanto: boolean;
  /** Con estas gestiones enteras sin tomar se avisa a RRHH. */
  alertaGestiones: number;
  /** La gestion que cierra al cumplir 5 (o 10) anios ya da el tramo nuevo. */
  cruceAlCumplir: boolean;
  /** Las vacaciones se piden con estos dias de anticipacion (ADR-063); 0 = sin anticipacion. */
  diasAnticipacion: number;
  /**
   * Dias de calendario: una semana = 7, para planificar (decision del usuario del 2026-11-18).
   * Si no, dias habiles con el horario de la persona, como antes.
   */
  anticipacionCorridos: boolean;
}

export const CONFIG_DEFAULT: ConfigVacaciones = {
  diasHabiles: 'horario',
  permitirAdelanto: true,
  alertaGestiones: 2,
  cruceAlCumplir: true,
  diasAnticipacion: 7,
  anticipacionCorridos: true,
};

export interface FiltrosTablero {
  sucursalId?: number;
  q?: string;
}

export interface AjusteInput {
  gestion: number | null;
  /** Siempre positivo; el tipo decide el signo. */
  dias: number;
  tipo: VacacionAjusteTipo;
  motivo: string;
  documento?: DocumentoVacacion | null;
}

/** El documento que autorizo una vacacion (ADR-060), como lo escribe RRHH en el kardex. */
export const DOCUMENTOS_VACACION = {
  formulario: 'Formulario de solicitud de vacaciones',
  colectiva: 'Comunicado de vacaciones colectivas',
  cronica: 'Crónica laboral',
  otro: 'Otro documento',
} as const;
export type DocumentoVacacion = keyof typeof DOCUMENTOS_VACACION;

export interface ColectivaInput {
  desde: string;
  hasta: string;
  medioDia: boolean;
  /** Con medio dia de un solo dia, la manana o la tarde (ADR-096): el resto del dia se trabaja. */
  mitad?: 'manana' | 'tarde';
  motivo: string;
  comunicado: string;
  /** Vacio = toda la empresa. */
  sucursalIds: number[];
}

export interface PreviaInput {
  empleadoId?: number;
  tipo: TipoPermiso;
  desde: string;
  hasta: string;
  medioDia: boolean;
  /** El permiso que se esta revisando (al calificar o corregir): no cuenta como "en tramite". */
  excluirId?: number;
  /** RRHH califica o corrige: un hecho que ya se decidio, sin anticipacion. */
  sinAnticipacion?: boolean;
  /** Quien pide la marca como excepcion (urgente): la decide su jefe o RR.HH. (2026-11-18). */
  excepcion?: boolean;
}

/** Una fila de la plantilla de importacion ya interpretada. */
interface FilaImportada {
  fila: number;
  id: string;
  sucursal: string;
  nombre: string;
  empleadoId: number | null;
  cambios: Record<string, { antes: unknown; despues: unknown }>;
  error: string | null;
}

/**
 * La plantilla solo trae lo que la app usa (ADR-055): CI, genero y salario
 * no se cargan aca (con el ERP, viven alla).
 */
const COLUMNAS_PLANTILLA = ['ID', 'Sucursal', 'Nombre', 'Cargo', 'Fecha de ingreso'] as const;

/**
 * Vacaciones (ADR-022). El saldo nunca se guarda: se arma con la fecha de
 * ingreso, los permisos aprobados que descuentan y los ajustes de RRHH, y el
 * calendario laboral de cada persona decide que dias consume un permiso.
 */
@Injectable()
export class VacacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
    private readonly areas: AreasService,
  ) {}

  // ---------- reglas ----------

  async config(empresaId: number): Promise<ConfigVacaciones> {
    const v = await this.configVista(empresaId);
    return {
      diasHabiles: v.diasHabiles,
      permitirAdelanto: v.permitirAdelanto,
      alertaGestiones: v.alertaGestiones,
      cruceAlCumplir: v.cruceAlCumplir,
      diasAnticipacion: v.diasAnticipacion,
      anticipacionCorridos: v.anticipacionCorridos,
    };
  }

  /**
   * Las reglas que rigen hoy y de donde salen. Con los ajustes en el ERP
   * (ADR-117) son las suyas: lo que el ERP no mande queda con el valor de
   * fabrica, y lo que mande y la app no aplique va en `sinAplicar`.
   */
  async configVista(empresaId: number): Promise<ConfigVacaciones & { delErp: boolean; sinAplicar: Record<string, unknown> }> {
    const erp = (await ajustesVigentes(this.prisma, empresaId))?.reglasVacaciones(await this.hoy(empresaId)) ?? null;
    if (erp) {
      // Un ERP que manda los dias sin decir de que tipo los cuenta habiles, como siempre.
      const corridos = erp.reglas.anticipacionCorridos ?? (erp.reglas.diasAnticipacion !== undefined ? false : CONFIG_DEFAULT.anticipacionCorridos);
      return { ...CONFIG_DEFAULT, ...erp.reglas, anticipacionCorridos: corridos, delErp: true, sinAplicar: erp.sinAplicar };
    }
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: 'vacaciones' } },
    });
    const guardado = (fila?.valor ?? {}) as Partial<ConfigVacaciones>;
    // Lo guardado antes de que existiera la opcion contaba dias habiles.
    const corridos = guardado.anticipacionCorridos ?? (guardado.diasAnticipacion !== undefined ? false : CONFIG_DEFAULT.anticipacionCorridos);
    return { ...CONFIG_DEFAULT, ...guardado, anticipacionCorridos: corridos, delErp: false, sinAplicar: {} };
  }

  async guardarConfig(u: UsuarioSesion, cfg: ConfigVacaciones): Promise<ConfigVacaciones> {
    if (!tiene(u, 'vacaciones.reglas')) throw new ForbiddenException('No puedes cambiar las reglas');
    await exigirReglasEnLaApp(this.prisma, u.empresaId, 'vacaciones', 'Las reglas de vacaciones');
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: 'vacaciones' } },
      create: { empresaId: u.empresaId, clave: 'vacaciones', valor: cfg as object },
      update: { valor: cfg as object },
    });
    await this.auditar(u, 'vacaciones.config', 'empresa', String(u.empresaId), cfg);
    return cfg;
  }

  private escala(cfg: ConfigVacaciones): EscalaTramo[] {
    return cfg.cruceAlCumplir
      ? ESCALA_BOLIVIA
      : [
          { desdeAnios: 1, dias: 15 },
          { desdeAnios: 6, dias: 20 },
          { desdeAnios: 11, dias: 30 },
        ];
  }

  // ---------- calculo ----------

  /**
   * Resumen de varias personas de una vez (una consulta por tabla, no por
   * persona). Es la base del tablero de RRHH y de "mis vacaciones".
   */
  async resumenes(
    empresaId: number,
    empleadoIds: number[],
  ): Promise<Map<number, ResumenVacaciones>> {
    const salida = new Map<number, ResumenVacaciones>();
    if (empleadoIds.length === 0) return salida;
    const db = this.prisma.client;
    const [cfg, hoy, fichas, permisos, ajustes] = await Promise.all([
      this.config(empresaId),
      this.hoy(empresaId),
      db.empleadoFicha.findMany({
        where: { empleadoId: { in: empleadoIds } },
        select: { empleadoId: true, fechaIngreso: true },
      }),
      db.permiso.findMany({
        where: {
          empresaId,
          empleadoId: { in: empleadoIds },
          estado: 'aprobado',
          tipo: { in: TIPOS_QUE_DESCUENTAN },
        },
        select: {
          id: true,
          empleadoId: true,
          tipo: true,
          fechaDesde: true,
          fechaHasta: true,
          medioDia: true,
          colectivaId: true,
        },
        orderBy: { fechaDesde: 'asc' },
      }),
      db.vacacionAjuste.findMany({
        where: { empresaId, empleadoId: { in: empleadoIds } },
        orderBy: { creado: 'asc' },
      }),
    ]);

    // Dias habiles de cada permiso, todos en un lote.
    const habiles = await this.reportes.diasHabilesLote(
      empresaId,
      permisos.map((p) => ({
        empleadoId: p.empleadoId,
        desde: iso(p.fechaDesde),
        hasta: iso(p.fechaHasta),
      })),
      cfg.diasHabiles,
    );

    const ingresoPor = new Map(fichas.map((f) => [f.empleadoId, f.fechaIngreso]));
    const consumosPor = new Map<number, ConsumoVacacion[]>();
    permisos.forEach((p, i) => {
      const lista = consumosPor.get(p.empleadoId) ?? [];
      lista.push({
        id: p.id,
        desde: iso(p.fechaDesde),
        hasta: iso(p.fechaHasta),
        medioDia: p.medioDia,
        tipo: p.tipo as 'vacacion' | 'a_cuenta_vacacion',
        diasHabiles: habiles[i] ?? 0,
        colectiva: p.colectivaId !== null,
      });
      consumosPor.set(p.empleadoId, lista);
    });
    const ajustesPor = new Map<number, AjusteVacacion[]>();
    for (const a of ajustes) {
      const lista = ajustesPor.get(a.empleadoId) ?? [];
      lista.push({
        id: a.id,
        gestion: a.gestion,
        dias: Number(a.dias),
        tipo: a.tipo,
        motivo: a.motivo,
        creado: a.creado.toISOString(),
      });
      ajustesPor.set(a.empleadoId, lista);
    }

    const reglas = { escala: this.escala(cfg), alertaGestiones: cfg.alertaGestiones };
    for (const id of empleadoIds) {
      const ingreso = ingresoPor.get(id);
      salida.set(
        id,
        calcularSaldoVacaciones({
          fechaIngreso: ingreso ? iso(ingreso) : null,
          hoy,
          consumos: consumosPor.get(id) ?? [],
          ajustes: ajustesPor.get(id) ?? [],
          reglas,
        }),
      );
    }
    return salida;
  }

  /**
   * Dias habiles que descuenta cada permiso (medio dia = 0,5), con el
   * calendario de cada persona: lo que muestran las listas de permisos para
   * las vacaciones, igual que el kardex (ADR-060).
   */
  async habilesDe(
    empresaId: number,
    items: Array<{ empleadoId: number; fechaDesde: Date; fechaHasta: Date; medioDia: boolean }>,
  ): Promise<number[]> {
    if (!items.length) return [];
    const cfg = await this.config(empresaId);
    const h = await this.reportes.diasHabilesLote(
      empresaId,
      items.map((p) => ({ empleadoId: p.empleadoId, desde: iso(p.fechaDesde), hasta: iso(p.fechaHasta) })),
      cfg.diasHabiles,
    );
    return items.map((p, i) => (p.medioDia && (h[i] ?? 0) <= 1 ? Math.min(0.5, h[i] ?? 0) : (h[i] ?? 0)));
  }

  /** Tablero de RRHH: una fila por persona activa, con alertas. */
  async tablero(u: UsuarioSesion, f: FiltrosTablero) {
    this.exigirGestor(u);
    const db = this.prisma.client;
    const q = f.q?.trim();
    const empleados = await db.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ...(f.sucursalId ? { sucursalId: f.sucursalId } : {}),
        ...(q
          ? {
              OR: [
                { nombre: { contains: q, mode: 'insensitive' as const } },
                { pin: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        pin: true,
        nombre: true,
        sucursal: { select: { codigo: true } },
        area: { select: { nombre: true, color: true } },
        ficha: { select: { fotoUrl: true, cargo: true } },
      },
      orderBy: [{ nombre: 'asc' }],
    });
    const resumenes = await this.resumenes(
      u.empresaId,
      empleados.map((e) => e.id),
    );
    const hoy = await this.hoy(u.empresaId);
    const deVacacionHoy = new Set(
      (
        await db.permiso.findMany({
          where: {
            empresaId: u.empresaId,
            // De vacacion hoy: vale desde que la aprueba el jefe (ADR-099).
            estado: { in: PERMISO_VALE },
            tipo: { in: TIPOS_QUE_DESCUENTAN },
            fechaDesde: { lte: new Date(`${hoy}T00:00:00Z`) },
            fechaHasta: { gte: new Date(`${hoy}T00:00:00Z`) },
          },
          select: { empleadoId: true },
        })
      ).map((p) => p.empleadoId),
    );

    const filas = empleados.map((e) => {
      const r = resumenes.get(e.id)!;
      return {
        empleadoId: e.id,
        pin: e.pin,
        nombre: e.nombre,
        sucursal: e.sucursal.codigo,
        area: e.area?.nombre ?? null,
        areaColor: e.area?.color ?? null,
        fotoUrl: e.ficha?.fotoUrl ?? null,
        cargo: e.ficha?.cargo ?? null,
        fechaIngreso: r.fechaIngreso,
        antiguedad: r.antiguedad,
        ganados: r.ganados,
        tomados: r.tomados,
        ajustes: r.ajustes,
        tomadosPrevios: r.tomadosPrevios,
        ajustesAFavor: r.ajustesAFavor,
        saldo: r.saldo,
        totalDias: r.totalDias,
        adelanto: r.adelanto,
        proporcionalEnCurso: r.proporcionalEnCurso,
        saldoConDuodecimas: r.saldoConDuodecimas,
        gestionesSinTomar: r.gestionesSinTomar,
        proximaGestion: r.enCurso ? { numero: r.enCurso.numero, cierra: r.enCurso.hasta, dias: r.enCurso.ganados } : null,
        deVacacionHoy: deVacacionHoy.has(e.id),
        alertas: r.alertas,
      };
    });
    return {
      hoy,
      totales: {
        personas: filas.length,
        // Total dias de todos (ADR-106): lo que queda de los dias activos, sin restar lo prestado.
        diasPendientes: redondear(filas.reduce((s, x) => s + x.totalDias, 0)),
        conAcumulacion: filas.filter((x) => x.alertas.includes('acumulacion')).length,
        deVacacionHoy: filas.filter((x) => x.deVacacionHoy).length,
        sinFechaIngreso: filas.filter((x) => x.alertas.includes('sin_fecha_ingreso')).length,
      },
      filas,
    };
  }

  /**
   * Lo que ve el trabajador de si mismo. Sin `vacaciones.ver` (ADR-110) no va nada:
   * `visible: false`, y `vinculado: false` para que la app 2.11 esconda la tarjeta del Inicio.
   */
  async mias(u: UsuarioSesion) {
    if (!u.empleadoId) return { vinculado: false as const };
    if (!this.veVacaciones(u, u.empleadoId)) return { vinculado: false as const, visible: false as const };
    return { vinculado: true as const, ...(await this.detalle(u, u.empleadoId)) };
  }

  /**
   * Detalle de una persona: gestiones, cada permiso que desconto y cada ajuste.
   * Lo propio sin `vacaciones.saldo` va sin las duodecimas ni el libro (ADR-076),
   * y con Total dias, lo prestado y el saldo si tiene `vacaciones.activos` (ADR-106).
   */
  async detalle(u: UsuarioSesion, empleadoId: number) {
    if (!this.esGestor(u) && u.empleadoId !== empleadoId) {
      throw new ForbiddenException('Solo puedes ver tus propias vacaciones');
    }
    if (!this.veVacaciones(u, empleadoId)) throw new ForbiddenException('Tus vacaciones las informa RR.HH.');
    const d = await this.detalleDe(u.empresaId, empleadoId);
    return this.veSaldo(u, empleadoId) ? { saldoVisible: true as const, ...d } : sinSaldo(d, this.veActivos(u, empleadoId));
  }

  /** El detalle sin revisar quien pregunta: lo usa el kardex, que tiene su propio permiso (ADR-054). */
  async detalleDe(empresaId: number, empleadoId: number) {
    const db = this.prisma.client;
    const empleado = await db.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: {
        id: true,
        pin: true,
        nombre: true,
        sucursal: { select: { codigo: true, nombre: true } },
        area: { select: { nombre: true, color: true } },
        ficha: { select: { fotoUrl: true, cargo: true, fechaIngreso: true } },
      },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    const [resumenes, cfg, permisos, ajustes] = await Promise.all([
      this.resumenes(empresaId, [empleadoId]),
      this.config(empresaId),
      db.permiso.findMany({
        where: {
          empresaId: empresaId,
          empleadoId,
          estado: 'aprobado',
          tipo: { in: TIPOS_QUE_DESCUENTAN },
        },
        select: {
          id: true,
          tipo: true,
          fechaDesde: true,
          fechaHasta: true,
          medioDia: true,
          motivo: true,
          aprobadoRrhhEn: true,
          documento: true,
          documentoDetalle: true,
          colectivaId: true,
          solicitadoPorId: true,
          aprobadoRrhhPor: { select: { nombreCompleto: true, email: true } },
          colectiva: { select: { motivo: true, comunicado: true } },
        },
        orderBy: { fechaDesde: 'desc' },
      }),
      db.vacacionAjuste.findMany({
        where: { empresaId: empresaId, empleadoId },
        include: { usuario: { select: { nombreCompleto: true, email: true } } },
        orderBy: { creado: 'desc' },
      }),
    ]);
    const [habiles, vuelve, hoy] = await Promise.all([
      this.reportes.diasHabilesLote(
        empresaId,
        permisos.map((p) => ({ empleadoId, desde: iso(p.fechaDesde), hasta: iso(p.fechaHasta) })),
        cfg.diasHabiles,
      ),
      this.reportes.reincorporacionLote(
        empresaId,
        permisos.map((p) => ({ empleadoId, despuesDe: iso(p.fechaHasta) })),
        cfg.diasHabiles,
      ),
      this.hoy(empresaId),
    ]);
    const resumen = resumenes.get(empleadoId)!;
    // El kardex gestion por gestion (ADR-060), con los mismos dias que el saldo.
    const libro = libroVacaciones(
      resumen,
      permisos.map((p, i) => ({
        id: p.id,
        desde: iso(p.fechaDesde),
        hasta: iso(p.fechaHasta),
        medioDia: p.medioDia,
        tipo: p.tipo as 'vacacion' | 'a_cuenta_vacacion',
        diasHabiles: habiles[i] ?? 0,
        colectiva: p.colectivaId !== null,
      })),
      ajustes.map((a) => ({ id: a.id, gestion: a.gestion, dias: Number(a.dias), tipo: a.tipo, motivo: a.motivo, creado: a.creado.toISOString() })),
      hoy,
    );
    const documentoDe = (p: (typeof permisos)[number]): string => {
      if (p.colectivaId !== null) return DOCUMENTOS_VACACION.colectiva;
      if (p.documento && p.documento in DOCUMENTOS_VACACION) return DOCUMENTOS_VACACION[p.documento as DocumentoVacacion];
      return 'Solicitud en la app';
    };
    return {
      empleado: {
        id: empleado.id,
        pin: empleado.pin,
        nombre: empleado.nombre,
        sucursal: empleado.sucursal,
        area: empleado.area,
        fotoUrl: empleado.ficha?.fotoUrl ?? null,
        cargo: empleado.ficha?.cargo ?? null,
      },
      config: cfg,
      resumen,
      libro: { filas: libro.filas, corte: libro.corte, saldo: libro.saldo },
      consumos: permisos.map((p, i) => ({
        id: p.id,
        tipo: p.tipo,
        desde: iso(p.fechaDesde),
        hasta: iso(p.fechaHasta),
        medioDia: p.medioDia,
        motivo: p.motivo,
        aprobadoEn: p.aprobadoRrhhEn,
        aprobadoPor: p.aprobadoRrhhPor ? p.aprobadoRrhhPor.nombreCompleto || p.aprobadoRrhhPor.email : null,
        diasHabiles: habiles[i] ?? 0,
        dias: p.medioDia && (habiles[i] ?? 0) <= 1 ? 0.5 : (habiles[i] ?? 0),
        gestion: libro.gestionDePermiso.get(p.id) ?? null,
        // Medio dia: vuelve el mismo dia, por la tarde.
        reincorporacion: p.medioDia ? iso(p.fechaDesde) : (vuelve[i] ?? null),
        documento: documentoDe(p),
        documentoDetalle: p.colectiva ? p.colectiva.comunicado : p.documentoDetalle,
        colectiva: p.colectiva ? p.colectiva.motivo : null,
      })),
      ajustes: ajustes.map((a) => ({
        id: a.id,
        gestion: a.gestion,
        gestionLibro: libro.gestionDeAjuste.get(a.id) ?? null,
        dias: Number(a.dias),
        tipo: a.tipo,
        motivo: a.motivo,
        documento: a.documento && a.documento in DOCUMENTOS_VACACION ? DOCUMENTOS_VACACION[a.documento as DocumentoVacacion] : null,
        creado: a.creado,
        por: a.usuario,
      })),
    };
  }

  /** Movimiento manual de RRHH. `dias` llega positivo; el tipo pone el signo. */
  async agregarAjuste(u: UsuarioSesion, empleadoId: number, input: AjusteInput) {
    this.exigirGestor(u);
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    if (input.dias <= 0) throw new BadRequestException('Los dias tienen que ser mayores a cero');

    const resta = input.tipo === 'tomada_previa' || input.tipo === 'compensacion';
    const dias = resta ? -input.dias : input.dias;
    const ajuste = await this.prisma.client.vacacionAjuste.create({
      data: {
        empresaId: u.empresaId,
        empleadoId,
        gestion: input.gestion,
        dias,
        tipo: input.tipo,
        motivo: input.motivo,
        documento: input.documento ?? null,
        usuarioId: u.id,
      },
    });
    await this.auditar(u, 'vacaciones.ajuste', 'vacacion_ajuste', String(ajuste.id), {
      empleadoId,
      gestion: input.gestion,
      dias,
      tipo: input.tipo,
      motivo: input.motivo,
    });
    return ajuste;
  }

  /** Deshace un ajuste equivocado. Queda en auditoria con lo que decia. */
  async eliminarAjuste(u: UsuarioSesion, id: number) {
    this.exigirGestor(u);
    const ajuste = await this.prisma.client.vacacionAjuste.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!ajuste) throw new NotFoundException('El ajuste no existe');
    if (ajuste.tipo === 'canje_descuento') {
      throw new BadRequestException(`Lo trae el acuerdo ${ajuste.referencia ?? ''} del ERP: se quita anulando el acuerdo en el ERP (Nómina → Descuentos del mes)`);
    }
    await this.prisma.client.vacacionAjuste.delete({ where: { id } });
    await this.auditar(u, 'vacaciones.ajuste_eliminar', 'vacacion_ajuste', String(id), {
      empleadoId: ajuste.empleadoId,
      gestion: ajuste.gestion,
      dias: Number(ajuste.dias),
      tipo: ajuste.tipo,
      motivo: ajuste.motivo,
    });
    return { ok: true };
  }

  /**
   * Lo que una solicitud haria con el saldo, para mostrarlo antes de enviar
   * y para frenar al crear. Solo aplica a los tipos que descuentan. Quien no
   * puede ver su saldo (ADR-076) recibe los frenos y avisos sin numeros.
   */
  async previa(u: UsuarioSesion, input: PreviaInput): Promise<
    | { aplica: false }
    | ({ aplica: true; diasHabiles: number; solapamientos: string[] } & Omit<PreviaSolicitud, NumerosDelSaldo> &
        Partial<Pick<PreviaSolicitud, NumerosDelSaldo>>)
  > {
    if (!TIPOS_QUE_DESCUENTAN.includes(input.tipo)) return { aplica: false };
    const empleadoId = this.esGestor(u) && input.empleadoId ? input.empleadoId : u.empleadoId;
    if (!empleadoId) throw new BadRequestException('Tu cuenta no esta vinculada a un empleado');
    if (input.desde > input.hasta) throw new BadRequestException('El rango de fechas es invalido');

    const cfg = await this.config(u.empresaId);
    const [resumenes, [diasHabiles], enTramite] = await Promise.all([
      this.resumenes(u.empresaId, [empleadoId]),
      this.reportes.diasHabilesLote(u.empresaId, [{ empleadoId, desde: input.desde, hasta: input.hasta }], cfg.diasHabiles),
      this.diasEnTramite(u.empresaId, empleadoId, cfg, input.excluirId),
    ]);
    // La anticipacion es para la persona que pide su vacacion; RRHH que registra, califica o corrige no la tiene.
    const registro = this.esGestor(u) && !!input.empleadoId && input.empleadoId !== u.empleadoId;
    const primerDia =
      input.tipo === 'vacacion' && !registro && !input.sinAnticipacion ? await this.primerDia(u.empresaId, empleadoId, cfg) : null;
    // La previa cuenta sobre los dias activos, sin duodecimas: la ve quien ve esos dias (ADR-106).
    const conSaldo = this.veActivos(u, empleadoId);
    const previa = previaSolicitud(
      resumenes.get(empleadoId)!,
      { desde: input.desde, medioDia: input.medioDia, diasHabiles: diasHabiles ?? 0 },
      {
        permitirAdelanto: cfg.permitirAdelanto,
        reglas: { escala: this.escala(cfg), alertaGestiones: cfg.alertaGestiones },
        enTramite,
        primerDia,
        excepcion: input.excepcion === true,
        sinSaldo: !conSaldo,
      },
    );
    const { saldoActual, enTramite: pedidos, saldoDespues, ...sinNumeros } = previa;
    // Las vacaciones van por dias completos (2026-11-18): una version vieja de la app que pide
    // medio dia lo ve aqui, antes de enviar. Una solicitud que ya existe (excluirId) no se frena.
    if (input.medioDia && input.excluirId === undefined) sinNumeros.bloqueos = [VACACION_DIAS_COMPLETOS, ...sinNumeros.bloqueos];
    return {
      aplica: true,
      diasHabiles: diasHabiles ?? 0,
      solapamientos: await this.solapamientosEnArea(u.empresaId, empleadoId, input.desde, input.hasta),
      ...sinNumeros,
      ...(conSaldo ? { saldoActual, enTramite: pedidos, saldoDespues } : {}),
    };
  }

  /**
   * Lo mas pronto que una persona puede salir de vacacion (ADR-063): el dia
   * habil numero N despues de hoy, con su horario. Lo usa el calendario de la
   * Nueva solicitud para dejar en gris lo de antes.
   */
  async anticipacion(
    u: UsuarioSesion,
    empleadoIdPedido?: number,
  ): Promise<{ diasHabiles: number; dias: number; corridos: boolean; desde: string | null }> {
    const empleadoId = this.esGestor(u) && empleadoIdPedido ? empleadoIdPedido : u.empleadoId;
    if (!empleadoId) throw new BadRequestException('Tu cuenta no esta vinculada a un empleado');
    const cfg = await this.config(u.empresaId);
    const p = await this.primerDia(u.empresaId, empleadoId, cfg);
    // `diasHabiles` queda por las apps viejas: es el mismo numero que `dias`.
    return { diasHabiles: cfg.diasAnticipacion, dias: cfg.diasAnticipacion, corridos: cfg.anticipacionCorridos, desde: p?.fecha ?? null };
  }

  /** Lo mas pronto que se puede salir: hoy mas N dias de calendario, o el dia habil numero N con su horario. */
  private async primerDia(
    empresaId: number,
    empleadoId: number,
    cfg: ConfigVacaciones,
  ): Promise<{ fecha: string; diasHabiles: number; corridos: boolean } | null> {
    if (!(cfg.diasAnticipacion > 0)) return null;
    const hoy = await this.hoy(empresaId);
    const fecha = cfg.anticipacionCorridos
      ? new Date(Date.parse(`${hoy}T00:00:00Z`) + cfg.diasAnticipacion * 86_400_000).toISOString().slice(0, 10)
      : await this.reportes.diaHabilNumero(empresaId, empleadoId, hoy, cfg.diasAnticipacion, cfg.diasHabiles);
    return fecha ? { fecha, diasHabiles: cfg.diasAnticipacion, corridos: cfg.anticipacionCorridos } : null;
  }

  /** Dias habiles de las vacaciones que la persona ya pidio y todavia no se aprobaron (ADR-063). */
  private async diasEnTramite(empresaId: number, empleadoId: number, cfg: ConfigVacaciones, excluirId?: number): Promise<number> {
    const pendientes = await this.prisma.client.permiso.findMany({
      where: {
        empresaId,
        empleadoId,
        estado: { in: ['solicitado', 'aprobado_jefe'] },
        tipo: { in: TIPOS_QUE_DESCUENTAN },
        ...(excluirId ? { id: { not: excluirId } } : {}),
      },
      select: { fechaDesde: true, fechaHasta: true, medioDia: true },
    });
    if (!pendientes.length) return 0;
    const habiles = await this.reportes.diasHabilesLote(
      empresaId,
      pendientes.map((p) => ({ empleadoId, desde: iso(p.fechaDesde), hasta: iso(p.fechaHasta) })),
      cfg.diasHabiles,
    );
    return pendientes.reduce((s, p, i) => s + (p.medioDia && (habiles[i] ?? 0) <= 1 ? 0.5 : (habiles[i] ?? 0)), 0);
  }

  /** Quien mas del area va a estar de vacacion en esas fechas (aviso, no freno). */
  private async solapamientosEnArea(
    empresaId: number,
    empleadoId: number,
    desde: string,
    hasta: string,
  ): Promise<string[]> {
    const db = this.prisma.client;
    const yo = await db.empleado.findUnique({ where: { id: empleadoId }, select: { areaId: true } });
    if (!yo?.areaId) return [];
    const otros = await db.permiso.findMany({
      where: {
        empresaId,
        empleadoId: { not: empleadoId },
        estado: { in: ['aprobado', 'aprobado_jefe', 'solicitado'] },
        tipo: { in: TIPOS_QUE_DESCUENTAN },
        empleado: { areaId: yo.areaId },
        fechaDesde: { lte: new Date(`${hasta}T00:00:00Z`) },
        fechaHasta: { gte: new Date(`${desde}T00:00:00Z`) },
      },
      select: { fechaDesde: true, fechaHasta: true, estado: true, empleado: { select: { nombre: true } } },
    });
    return otros.map(
      (p) =>
        `${p.empleado.nombre} (${corta(iso(p.fechaDesde))} al ${corta(iso(p.fechaHasta))}${p.estado === 'aprobado' ? '' : ', en tramite'})`,
    );
  }

  /** Plantilla con toda la gente activa ya listada: RRHH solo completa. */
  async plantilla(u: UsuarioSesion): Promise<Buffer> {
    this.exigirGestor(u);
    const empleados = await this.prisma.client.empleado.findMany({
      where: { empresaId: u.empresaId, activo: true },
      select: {
        pin: true,
        nombre: true,
        sucursal: { select: { codigo: true } },
        ficha: { select: { cargo: true, fechaIngreso: true } },
      },
      orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
    });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Asistencia Gemmatex';
    const ws = wb.addWorksheet('Personal');
    ws.columns = [
      { header: COLUMNAS_PLANTILLA[0], key: 'id', width: 8 },
      { header: COLUMNAS_PLANTILLA[1], key: 'sucursal', width: 12 },
      { header: COLUMNAS_PLANTILLA[2], key: 'nombre', width: 30 },
      { header: COLUMNAS_PLANTILLA[3], key: 'cargo', width: 24 },
      { header: COLUMNAS_PLANTILLA[4], key: 'ingreso', width: 18 },
    ];
    ws.getRow(1).font = { bold: true, color: { argb: 'FF00123C' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF6FF' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    for (const e of empleados) {
      const row = ws.addRow({
        id: e.pin,
        sucursal: e.sucursal.codigo,
        nombre: e.nombre,
        cargo: e.ficha?.cargo ?? '',
        ingreso: e.ficha?.fechaIngreso ? e.ficha.fechaIngreso : null,
      });
      row.getCell('ingreso').numFmt = 'dd/mm/yyyy';
    }
    // Lista desplegable en la hoja: el catalogo de cargos de la empresa. Se
    // pone celda por celda (exceljs tipa la validacion ahi).
    const ultima = Math.max(2, empleados.length + 1) + 200;
    const cargos = await this.areas.nombresDeCargos(u.empresaId);
    if (cargos.length > 0) {
      const listas = wb.addWorksheet('Listas');
      listas.state = 'hidden';
      cargos.forEach((c, i) => {
        listas.getCell(i + 1, 1).value = c;
      });
    }
    for (let fila = 2; fila <= ultima; fila++) {
      if (cargos.length > 0) {
        ws.getCell(fila, 4).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`Listas!$A$1:$A$${cargos.length}`],
          showErrorMessage: false,
        };
      }
    }

    const guia = wb.addWorksheet('Instrucciones');
    guia.getColumn(1).width = 100;
    [
      'Como llenar la hoja "Personal"',
      '',
      'ID y Sucursal identifican a cada persona: no los cambies. Nombre es solo de referencia.',
      'Fecha de ingreso: dia/mes/anio (por ejemplo 15/03/2022). Es la base del saldo de vacaciones.',
      'Cargo es opcional. Una celda vacia no borra lo que ya esta cargado.',
      'Con el ERP conectado, el cargo y la fecha de ingreso que vinieron del ERP no se cambian desde aca.',
      '',
      'Al importar, el sistema muestra primero que va a cambiar y recien aplica cuando confirmas.',
    ].forEach((t, i) => {
      const c = guia.getCell(i + 1, 1);
      c.value = t;
      if (i === 0) c.font = { bold: true, size: 13 };
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /**
   * Lee la plantilla y devuelve que cambiaria fila por fila; con `confirmar`
   * aplica los cambios. Una celda vacia nunca borra un dato existente.
   */
  async importar(u: UsuarioSesion, base64: string, confirmar: boolean) {
    this.exigirGestor(u);
    let wb: ExcelJS.Workbook;
    try {
      wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(base64, 'base64') as unknown as ArrayBuffer);
    } catch {
      throw new BadRequestException('No se pudo leer el archivo: tiene que ser la plantilla .xlsx');
    }
    const ws = wb.getWorksheet('Personal') ?? wb.worksheets[0];
    if (!ws) throw new BadRequestException('El archivo no tiene ninguna hoja');

    // Cabecera: se buscan las columnas por nombre, por si RRHH las reordeno.
    const cabecera = new Map<string, number>();
    ws.getRow(1).eachCell((cell, col) => {
      cabecera.set(normalizar(String(cell.text ?? cell.value ?? '')), col);
    });
    const col = (nombre: (typeof COLUMNAS_PLANTILLA)[number]) => cabecera.get(normalizar(nombre));
    if (!col('ID') || !col('Sucursal')) {
      throw new BadRequestException('Faltan las columnas ID y Sucursal: usa la plantilla descargada');
    }

    const empleados = await this.prisma.client.empleado.findMany({
      where: { empresaId: u.empresaId },
      select: {
        id: true,
        pin: true,
        nombre: true,
        sucursal: { select: { codigo: true } },
        ficha: { select: { cargo: true, fechaIngreso: true } },
        erpVinculo: { select: { erpEmpleado: true, camposErp: true } },
      },
    });
    // Con la integracion prendida, lo que vino del ERP no se pisa desde el Excel (ADR-047).
    const conErp = await erpActivo(this.prisma, u.empresaId);
    const delErp = (e: (typeof empleados)[number], campo: string) =>
      conErp && !!e.erpVinculo?.erpEmpleado && e.erpVinculo.camposErp.includes(campo);
    const porClave = new Map(empleados.map((e) => [`${e.sucursal.codigo}|${e.pin}`.toUpperCase(), e]));
    const porNombre = new Map(empleados.map((e) => [normalizar(e.nombre), e]));

    const filas: FilaImportada[] = [];
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const leer = (nombre: (typeof COLUMNAS_PLANTILLA)[number]) => {
        const c = col(nombre);
        return c ? row.getCell(c) : null;
      };
      const id = texto(leer('ID'));
      const sucursal = texto(leer('Sucursal'));
      const nombre = texto(leer('Nombre'));
      if (!id && !nombre) return; // fila vacia
      const fila: FilaImportada = {
        fila: n,
        id,
        sucursal,
        nombre,
        empleadoId: null,
        cambios: {},
        error: null,
      };
      const emp =
        porClave.get(`${sucursal}|${id}`.toUpperCase()) ??
        (nombre ? porNombre.get(normalizar(nombre)) : undefined);
      if (!emp) {
        fila.error = 'No se encontro a esta persona (revisa ID y Sucursal)';
        filas.push(fila);
        return;
      }
      fila.empleadoId = emp.id;
      fila.nombre = emp.nombre;
      const ficha = emp.ficha;

      const cargo = texto(leer('Cargo'));
      if (cargo && cargo !== (ficha?.cargo ?? '') && !delErp(emp, 'cargo')) {
        fila.cambios['cargo'] = { antes: ficha?.cargo ?? null, despues: cargo };
      }
      const celdaIngreso = leer('Fecha de ingreso');
      if (celdaIngreso && texto(celdaIngreso) && !delErp(emp, 'fechaIngreso')) {
        const f = fechaDeCelda(celdaIngreso);
        if (!f) fila.error = `Fecha de ingreso invalida: "${texto(celdaIngreso)}" (usa dia/mes/anio)`;
        else if (f !== (ficha?.fechaIngreso ? iso(ficha.fechaIngreso) : null)) {
          fila.cambios['fechaIngreso'] = {
            antes: ficha?.fechaIngreso ? iso(ficha.fechaIngreso) : null,
            despues: f,
          };
        }
      }
      filas.push(fila);
    });

    const aplicables = filas.filter((f) => f.empleadoId && !f.error && Object.keys(f.cambios).length > 0);
    const resumen = {
      total: filas.length,
      conCambios: aplicables.length,
      sinCambios: filas.filter((f) => f.empleadoId && !f.error && Object.keys(f.cambios).length === 0).length,
      noEncontrados: filas.filter((f) => !f.empleadoId).length,
      conError: filas.filter((f) => f.empleadoId && f.error).length,
    };

    if (confirmar && aplicables.length > 0) {
      await this.prisma.client.$transaction(async (tx) => {
        for (const f of aplicables) {
          const c = f.cambios;
          const datos: Prisma.EmpleadoFichaUncheckedUpdateInput = { actualizadoPorId: u.id };
          if (c['cargo']) datos.cargo = String(c['cargo'].despues);
          if (c['fechaIngreso']) datos.fechaIngreso = new Date(`${c['fechaIngreso'].despues}T00:00:00Z`);
          await tx.empleadoFicha.upsert({
            where: { empleadoId: f.empleadoId! },
            create: { ...(datos as Prisma.EmpleadoFichaUncheckedCreateInput), empleadoId: f.empleadoId! },
            update: datos,
          });
        }
      });
      await this.auditar(u, 'ficha.importar', 'empleado_ficha', 'lote', {
        ...resumen,
        empleados: aplicables.map((f) => ({ id: f.empleadoId, cambios: Object.keys(f.cambios) })),
      });
    }
    return { aplicado: confirmar, resumen, filas };
  }

  // ---------- privados ----------

  // ---------- vacaciones colectivas (ADR-060) ----------

  /**
   * Quienes entran en una vacacion colectiva y cuantos dias le descuenta a
   * cada uno (con su horario). Quedan afuera los que ya tienen un permiso esos
   * dias y los que entraron despues.
   */
  async previaColectiva(u: UsuarioSesion, input: ColectivaInput) {
    this.exigirGestor(u);
    // Una sola fuente (2026-11-18): con el ERP, las colectivas se configuran alla y las aprueba Gerencia General.
    if (await colectivasDesdeErp(this.prisma, u.empresaId))
      throw new BadRequestException('Las vacaciones colectivas se configuran en el ERP y las aprueba Gerencia General; la app las registra sola');
    if (input.desde > input.hasta) throw new BadRequestException('El rango de fechas es invalido');
    const db = this.prisma.client;
    const desde = new Date(`${input.desde}T00:00:00Z`);
    const hasta = new Date(`${input.hasta}T00:00:00Z`);
    const empleados = await db.empleado.findMany({
      where: { empresaId: u.empresaId, activo: true, ...(input.sucursalIds.length ? { sucursalId: { in: input.sucursalIds } } : {}) },
      select: {
        id: true,
        pin: true,
        nombre: true,
        sucursal: { select: { codigo: true } },
        area: { select: { nombre: true } },
        ficha: { select: { fechaIngreso: true } },
        permisos: {
          where: { estado: { in: ['solicitado', 'aprobado_jefe', 'aprobado'] }, fechaDesde: { lte: hasta }, fechaHasta: { gte: desde } },
          select: { id: true, tipo: true },
        },
      },
      orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
    });
    const cfg = await this.config(u.empresaId);
    const habiles = await this.reportes.diasHabilesLote(
      u.empresaId,
      empleados.map((e) => ({ empleadoId: e.id, desde: input.desde, hasta: input.hasta })),
      cfg.diasHabiles,
    );
    const personas = empleados.map((e, i) => {
      const ingreso = e.ficha?.fechaIngreso ? iso(e.ficha.fechaIngreso) : null;
      const dias = input.medioDia && (habiles[i] ?? 0) <= 1 ? Math.min(0.5, habiles[i] ?? 0) : (habiles[i] ?? 0);
      let fuera: string | null = null;
      if (e.permisos.length) fuera = 'Ya tiene un permiso esos días';
      else if (ingreso && ingreso > input.hasta) fuera = 'Entró después';
      else if (!dias) fuera = 'No trabaja esos días';
      return {
        empleadoId: e.id,
        nombre: e.nombre,
        pin: e.pin,
        sucursal: e.sucursal.codigo,
        area: e.area?.nombre ?? null,
        dias,
        fuera,
      };
    });
    return {
      personas,
      entran: personas.filter((p) => !p.fuera).length,
      quedanFuera: personas.filter((p) => p.fuera).length,
    };
  }

  /** Crea la vacacion colectiva: un permiso de vacacion aprobado por persona que entra. */
  async crearColectiva(u: UsuarioSesion, input: ColectivaInput) {
    const previa = await this.previaColectiva(u, input);
    const entran = previa.personas.filter((p) => !p.fuera);
    if (!entran.length) throw new BadRequestException('Nadie entra en esta vacación colectiva');
    const db = this.prisma.client;
    const ahora = new Date();
    const mitad = input.medioDia && input.desde === input.hasta ? (input.mitad ?? null) : null;
    const colectiva = await db.$transaction(async (tx) => {
      const c = await tx.vacacionColectiva.create({
        data: {
          empresaId: u.empresaId,
          fechaDesde: new Date(`${input.desde}T00:00:00Z`),
          fechaHasta: new Date(`${input.hasta}T00:00:00Z`),
          medioDia: input.medioDia,
          mitad,
          motivo: input.motivo.trim(),
          comunicado: input.comunicado.trim(),
          sucursalIds: input.sucursalIds,
          creadoPorId: u.id,
        },
      });
      await tx.permiso.createMany({
        data: entran.map((p) => ({
          empresaId: u.empresaId,
          empleadoId: p.empleadoId,
          tipo: 'vacacion' as const,
          fechaDesde: c.fechaDesde,
          fechaHasta: c.fechaHasta,
          medioDia: input.medioDia,
          mitad,
          motivo: `Vacación colectiva: ${c.motivo}`,
          estado: 'aprobado' as const,
          solicitadoPorId: u.id,
          aprobadoRrhhPorId: u.id,
          aprobadoRrhhEn: ahora,
          documento: 'colectiva',
          documentoDetalle: c.comunicado,
          colectivaId: c.id,
        })),
      });
      return c;
    });
    await this.auditar(u, 'vacaciones.colectiva', 'vacacion_colectiva', String(colectiva.id), {
      desde: input.desde,
      hasta: input.hasta,
      medioDia: input.medioDia,
      mitad,
      motivo: input.motivo,
      comunicado: input.comunicado,
      sucursalIds: input.sucursalIds,
      personas: entran.length,
      fuera: previa.personas.filter((p) => p.fuera).map((p) => ({ empleadoId: p.empleadoId, motivo: p.fuera })),
    });
    return { id: colectiva.id, personas: entran.length, quedanFuera: previa.quedanFuera };
  }

  async colectivas(u: UsuarioSesion) {
    this.exigirGestor(u);
    const db = this.prisma.client;
    const hoy = await this.hoy(u.empresaId);
    const [lista, sucursales, feriados] = await Promise.all([
      db.vacacionColectiva.findMany({
        where: { empresaId: u.empresaId },
        include: { _count: { select: { permisos: { where: { estado: 'aprobado' } } } } },
        orderBy: { fechaDesde: 'desc' },
        take: 100,
      }),
      db.sucursal.findMany({ where: { empresaId: u.empresaId }, select: { id: true, codigo: true } }),
      // Para marcarlos en el calendario: del anio pasado al que viene.
      feriadosDeLaEmpresa(this.prisma, u.empresaId, {
        desde: new Date(`${Number(hoy.slice(0, 4)) - 1}-01-01T00:00:00Z`),
        hasta: new Date(`${Number(hoy.slice(0, 4)) + 1}-12-31T00:00:00Z`),
      }),
    ]);
    const codigo = new Map(sucursales.map((x) => [x.id, x.codigo]));
    const registradas = lista.map((c) => ({
      id: c.id,
      desde: iso(c.fechaDesde),
      hasta: iso(c.fechaHasta),
      medioDia: c.medioDia,
      mitad: c.mitad,
      motivo: c.motivo,
      comunicado: c.comunicado,
      alcance: c.sucursalIds.length ? c.sucursalIds.map((id) => codigo.get(id) ?? `#${id}`) : null,
      personas: c._count.permisos,
      creado: c.creado,
      anulada: c.anulada,
      erpId: c.erpId,
    }));
    return {
      registradas,
      feriados: feriados.map((f) => ({ fecha: iso(f.fecha), nombre: f.nombre })),
      // Con el ERP no se crean colectivas aca (2026-11-18): la pantalla lo dice y esconde el formulario.
      desdeErp: await colectivasDesdeErp(this.prisma, u.empresaId),
    };
  }

  /** Anula la vacacion colectiva: sus permisos pasan a cancelados (y salen del saldo y del ERP). */
  async anularColectiva(u: UsuarioSesion, id: number) {
    this.exigirGestor(u);
    const db = this.prisma.client;
    const c = await db.vacacionColectiva.findFirst({ where: { id, empresaId: u.empresaId } });
    if (!c) throw new NotFoundException('La vacación colectiva no existe');
    if (c.anulada) throw new BadRequestException('Ya está anulada');
    if (c.erpId) throw new BadRequestException(`Vino del ERP (${c.erpId}): se anula allá y la app la anula sola`);
    const r = await db.$transaction(async (tx) => {
      const p = await tx.permiso.updateMany({ where: { colectivaId: id, estado: 'aprobado' }, data: { estado: 'cancelado' } });
      await tx.vacacionColectiva.update({ where: { id }, data: { anulada: new Date(), anuladaPorId: u.id } });
      return p.count;
    });
    await this.auditar(u, 'vacaciones.colectiva_anular', 'vacacion_colectiva', String(id), { permisos: r });
    return { anulados: r };
  }

  private esGestor(u: UsuarioSesion): boolean {
    return tiene(u, 'vacaciones.gestionar');
  }

  /** Quien ve las vacaciones de esa persona: RR.HH., o la propia persona con `vacaciones.ver` (ADR-110). */
  private veVacaciones(u: UsuarioSesion, empleadoId: number): boolean {
    return this.esGestor(u) || (u.empleadoId === empleadoId && tiene(u, 'vacaciones.ver'));
  }

  /** Quien ve el saldo de esa persona: RR.HH., o la propia persona con `vacaciones.saldo` (ADR-076). */
  private veSaldo(u: UsuarioSesion, empleadoId: number): boolean {
    return this.esGestor(u) || (u.empleadoId === empleadoId && tiene(u, 'vacaciones.ver') && tiene(u, 'vacaciones.saldo'));
  }

  /** Quien ve Total dias, lo prestado y el saldo de esa persona, sin duodecimas ni libro (ADR-106). */
  private veActivos(u: UsuarioSesion, empleadoId: number): boolean {
    return (
      this.veSaldo(u, empleadoId) || (u.empleadoId === empleadoId && tiene(u, 'vacaciones.ver') && tiene(u, 'vacaciones.activos'))
    );
  }

  private exigirGestor(u: UsuarioSesion): void {
    if (!this.esGestor(u)) throw new ForbiddenException('Solo RR.HH.');
  }

  /** Fecha de hoy en la zona horaria de la empresa. */
  private async hoy(empresaId: number): Promise<string> {
    const empresa = await this.prisma.client.empresa.findUnique({
      where: { id: empresaId },
      select: { timezone: true },
    });
    return new Date().toLocaleDateString('en-CA', { timeZone: empresa?.timezone ?? 'America/La_Paz' });
  }

  private auditar(u: UsuarioSesion, accion: string, entidad: string, entidadId: string, detalle: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad,
        entidadId,
        despues: JSON.parse(JSON.stringify(detalle)),
      },
    });
  }
}

// ---------- helpers ----------

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function corta(isoFecha: string): string {
  return `${isoFecha.slice(8, 10)}/${isoFecha.slice(5, 7)}`;
}

function redondear(n: number): number {
  return Math.round(n * 10) / 10;
}

function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function texto(cell: ExcelJS.Cell | null): string {
  if (!cell) return '';
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '');
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((r) => r.text).join('');
  return String(v).trim();
}

/** Excel guarda la fecha como Date o como serial; la gente la escribe como dd/mm/aaaa. */
function fechaDeCelda(cell: ExcelJS.Cell): string | null {
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const t = texto(cell);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return t;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const [, d, mes, a] = m;
    const f = `${a}-${mes!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
    return Number.isNaN(Date.parse(`${f}T00:00:00Z`)) ? null : f;
  }
  return null;
}



/** Los numeros de la previa que solo ve quien puede ver su saldo (ADR-076). */
type NumerosDelSaldo = 'saldoActual' | 'enTramite' | 'saldoDespues';

/**
 * Lo propio sin permiso para ver el saldo completo (ADR-076): las vacaciones
 * gozadas (cada una con sus fechas y su documento), la fecha de ingreso y la
 * gestion en curso, sin duodecimas, ni libro, ni los ajustes que lo mueven. Con
 * `vacaciones.activos` tambien Total dias, lo prestado, el saldo y cuantos dias
 * se activan al cumplir la gestion (ADR-106).
 */
function sinSaldo(d: Awaited<ReturnType<VacacionesService['detalleDe']>>, conActivos: boolean) {
  const { fechaIngreso, antiguedad, tomados, tomadosPrevios, totalDias, adelanto, saldo } = d.resumen;
  const gestion = (g: NonNullable<typeof d.resumen.enCurso>) => ({ numero: g.numero, desde: g.desde, hasta: g.hasta, ultimoDia: g.ultimoDia });
  return {
    saldoVisible: false as const,
    empleado: d.empleado,
    config: d.config,
    resumen: {
      fechaIngreso,
      antiguedad,
      tomados,
      tomadosPrevios,
      ...(conActivos ? { totalDias, adelanto, saldo } : {}),
      gestiones: d.resumen.gestiones.map(gestion),
      enCurso: d.resumen.enCurso
        ? { ...gestion(d.resumen.enCurso), ...(conActivos ? { ganados: d.resumen.enCurso.ganados } : {}) }
        : null,
    },
    consumos: d.consumos,
    ajustes: d.ajustes.filter((a) => a.tipo === 'tomada_previa'),
  };
}
