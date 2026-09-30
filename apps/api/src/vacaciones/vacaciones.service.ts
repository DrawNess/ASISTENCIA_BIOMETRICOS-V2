import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import type { Genero, Prisma, TipoPermiso, VacacionAjusteTipo } from '@asistencia/db';
import {
  ESCALA_BOLIVIA,
  calcularSaldoVacaciones,
  previaSolicitud,
  type AjusteVacacion,
  type ConsumoVacacion,
  type EscalaTramo,
  type PreviaSolicitud,
  type ResumenVacaciones,
} from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService } from '../reportes/reportes.service';
import { AreasService } from '../config/areas.service';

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
}

export const CONFIG_DEFAULT: ConfigVacaciones = {
  diasHabiles: 'horario',
  permitirAdelanto: true,
  alertaGestiones: 2,
  cruceAlCumplir: true,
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
}

export interface PreviaInput {
  empleadoId?: number;
  tipo: TipoPermiso;
  desde: string;
  hasta: string;
  medioDia: boolean;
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

const COLUMNAS_PLANTILLA = [
  'ID',
  'Sucursal',
  'Nombre',
  'CI',
  'Cargo',
  'Fecha de ingreso',
  'Genero',
  'Salario basico',
] as const;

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
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: 'vacaciones' } },
    });
    const guardado = (fila?.valor ?? {}) as Partial<ConfigVacaciones>;
    return { ...CONFIG_DEFAULT, ...guardado };
  }

  async guardarConfig(u: UsuarioSesion, cfg: ConfigVacaciones): Promise<ConfigVacaciones> {
    if (!tiene(u, 'vacaciones.reglas')) throw new ForbiddenException('No podes cambiar las reglas');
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
            estado: 'aprobado',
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
        diasPendientes: redondear(filas.reduce((s, x) => s + Math.max(0, x.saldo), 0)),
        conAcumulacion: filas.filter((x) => x.alertas.includes('acumulacion')).length,
        deVacacionHoy: filas.filter((x) => x.deVacacionHoy).length,
        sinFechaIngreso: filas.filter((x) => x.alertas.includes('sin_fecha_ingreso')).length,
      },
      filas,
    };
  }

  /** Lo que ve el trabajador de si mismo. */
  async mias(u: UsuarioSesion) {
    if (!u.empleadoId) return { vinculado: false as const };
    return { vinculado: true as const, ...(await this.detalle(u, u.empleadoId)) };
  }

  /** Detalle de una persona: gestiones, cada permiso que desconto y cada ajuste. */
  async detalle(u: UsuarioSesion, empleadoId: number) {
    if (!this.esGestor(u) && u.empleadoId !== empleadoId) {
      throw new ForbiddenException('Solo podes ver tus propias vacaciones');
    }
    return this.detalleDe(u.empresaId, empleadoId);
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
        },
        orderBy: { fechaDesde: 'desc' },
      }),
      db.vacacionAjuste.findMany({
        where: { empresaId: empresaId, empleadoId },
        include: { usuario: { select: { nombreCompleto: true, email: true } } },
        orderBy: { creado: 'desc' },
      }),
    ]);
    const habiles = await this.reportes.diasHabilesLote(
      empresaId,
      permisos.map((p) => ({ empleadoId, desde: iso(p.fechaDesde), hasta: iso(p.fechaHasta) })),
      cfg.diasHabiles,
    );
    const resumen = resumenes.get(empleadoId)!;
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
      consumos: permisos.map((p, i) => ({
        id: p.id,
        tipo: p.tipo,
        desde: iso(p.fechaDesde),
        hasta: iso(p.fechaHasta),
        medioDia: p.medioDia,
        motivo: p.motivo,
        aprobadoEn: p.aprobadoRrhhEn,
        diasHabiles: habiles[i] ?? 0,
        dias: p.medioDia && (habiles[i] ?? 0) <= 1 ? 0.5 : (habiles[i] ?? 0),
      })),
      ajustes: ajustes.map((a) => ({
        id: a.id,
        gestion: a.gestion,
        dias: Number(a.dias),
        tipo: a.tipo,
        motivo: a.motivo,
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
   * y para frenar al crear. Solo aplica a los tipos que descuentan.
   */
  async previa(u: UsuarioSesion, input: PreviaInput): Promise<
    | { aplica: false }
    | ({ aplica: true; diasHabiles: number; solapamientos: string[] } & PreviaSolicitud)
  > {
    if (!TIPOS_QUE_DESCUENTAN.includes(input.tipo)) return { aplica: false };
    const empleadoId = this.esGestor(u) && input.empleadoId ? input.empleadoId : u.empleadoId;
    if (!empleadoId) throw new BadRequestException('Tu cuenta no esta vinculada a un empleado');
    if (input.desde > input.hasta) throw new BadRequestException('El rango de fechas es invalido');

    const [cfg, resumenes, [diasHabiles]] = await Promise.all([
      this.config(u.empresaId),
      this.resumenes(u.empresaId, [empleadoId]),
      this.reportes.diasHabilesLote(
        u.empresaId,
        [{ empleadoId, desde: input.desde, hasta: input.hasta }],
        (await this.config(u.empresaId)).diasHabiles,
      ),
    ]);
    const previa = previaSolicitud(
      resumenes.get(empleadoId)!,
      { desde: input.desde, medioDia: input.medioDia, diasHabiles: diasHabiles ?? 0 },
      {
        permitirAdelanto: cfg.permitirAdelanto,
        reglas: { escala: this.escala(cfg), alertaGestiones: cfg.alertaGestiones },
      },
    );
    return {
      aplica: true,
      diasHabiles: diasHabiles ?? 0,
      solapamientos: await this.solapamientosEnArea(u.empresaId, empleadoId, input.desde, input.hasta),
      ...previa,
    };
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

  // ---------- brecha salarial ----------

  /** Salario promedio por genero, agrupado por cargo o por area, con la brecha. */
  async brecha(u: UsuarioSesion, por: 'cargo' | 'area', sucursalId?: number) {
    this.exigirGestor(u);
    const empleados = await this.prisma.client.empleado.findMany({
      where: {
        empresaId: u.empresaId,
        activo: true,
        ...(sucursalId ? { sucursalId } : {}),
      },
      select: {
        id: true,
        area: { select: { nombre: true } },
        ficha: { select: { cargo: true, genero: true, salarioBasico: true } },
      },
    });
    interface Acum {
      grupo: string;
      mujeres: number[];
      hombres: number[];
      otros: number;
    }
    const grupos = new Map<string, Acum>();
    let sinDatos = 0;
    const todos: Acum = { grupo: 'Total', mujeres: [], hombres: [], otros: 0 };
    for (const e of empleados) {
      const genero = e.ficha?.genero ?? null;
      const salario = e.ficha?.salarioBasico ? Number(e.ficha.salarioBasico) : null;
      if (!genero || salario === null) {
        sinDatos++;
        continue;
      }
      const clave =
        por === 'cargo' ? e.ficha?.cargo?.trim() || 'Sin cargo' : e.area?.nombre ?? 'Sin area';
      const g = grupos.get(clave) ?? { grupo: clave, mujeres: [], hombres: [], otros: 0 };
      for (const acum of [g, todos]) {
        if (genero === 'femenino') acum.mujeres.push(salario);
        else if (genero === 'masculino') acum.hombres.push(salario);
        else acum.otros++;
      }
      grupos.set(clave, g);
    }
    const fila = (a: Acum) => {
      const pm = promedio(a.mujeres);
      const ph = promedio(a.hombres);
      return {
        grupo: a.grupo,
        mujeres: { personas: a.mujeres.length, promedio: pm },
        hombres: { personas: a.hombres.length, promedio: ph },
        otros: a.otros,
        /** Positivo: los hombres ganan mas. Null si falta un lado. */
        brechaPct: pm !== null && ph !== null && ph > 0 ? redondear(((ph - pm) / ph) * 100) : null,
      };
    };
    return {
      por,
      sinDatos,
      total: fila(todos),
      filas: [...grupos.values()].map(fila).sort((a, b) => a.grupo.localeCompare(b.grupo)),
    };
  }

  // ---------- importacion desde Excel ----------

  /** Plantilla con toda la gente activa ya listada: RRHH solo completa. */
  async plantilla(u: UsuarioSesion): Promise<Buffer> {
    this.exigirGestor(u);
    const empleados = await this.prisma.client.empleado.findMany({
      where: { empresaId: u.empresaId, activo: true },
      select: {
        pin: true,
        nombre: true,
        sucursal: { select: { codigo: true } },
        ficha: { select: { ci: true, cargo: true, fechaIngreso: true, genero: true, salarioBasico: true } },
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
      { header: COLUMNAS_PLANTILLA[3], key: 'ci', width: 16 },
      { header: COLUMNAS_PLANTILLA[4], key: 'cargo', width: 24 },
      { header: COLUMNAS_PLANTILLA[5], key: 'ingreso', width: 18 },
      { header: COLUMNAS_PLANTILLA[6], key: 'genero', width: 10 },
      { header: COLUMNAS_PLANTILLA[7], key: 'salario', width: 16 },
    ];
    ws.getRow(1).font = { bold: true, color: { argb: 'FF00123C' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF6FF' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    for (const e of empleados) {
      const row = ws.addRow({
        id: e.pin,
        sucursal: e.sucursal.codigo,
        nombre: e.nombre,
        ci: e.ficha?.ci ?? '',
        cargo: e.ficha?.cargo ?? '',
        ingreso: e.ficha?.fechaIngreso ? e.ficha.fechaIngreso : null,
        genero: e.ficha?.genero ? generoCorto(e.ficha.genero) : '',
        salario: e.ficha?.salarioBasico ? Number(e.ficha.salarioBasico) : null,
      });
      row.getCell('ingreso').numFmt = 'dd/mm/yyyy';
      row.getCell('salario').numFmt = '#,##0.00';
    }
    // Listas desplegables en la hoja: genero y el catalogo de cargos de la
    // empresa. Se ponen celda por celda (exceljs tipa la validacion ahi).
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
      ws.getCell(fila, 7).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"F,M,O"'],
        showErrorMessage: true,
        errorTitle: 'Genero',
        error: 'Usa F, M u O',
      };
      if (cargos.length > 0) {
        ws.getCell(fila, 5).dataValidation = {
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
      'Genero: F (femenino), M (masculino) u O (otro). Se usa solo para el reporte de brecha salarial.',
      'Salario basico: sueldo mensual en bolivianos, solo numeros (por ejemplo 4500).',
      'CI y Cargo son opcionales. Una celda vacia no borra lo que ya esta cargado.',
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
        ficha: { select: { ci: true, cargo: true, fechaIngreso: true, genero: true, salarioBasico: true } },
      },
    });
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

      const ci = texto(leer('CI'));
      if (ci && ci !== (ficha?.ci ?? '')) fila.cambios['ci'] = { antes: ficha?.ci ?? null, despues: ci };
      const cargo = texto(leer('Cargo'));
      if (cargo && cargo !== (ficha?.cargo ?? '')) {
        fila.cambios['cargo'] = { antes: ficha?.cargo ?? null, despues: cargo };
      }
      const celdaIngreso = leer('Fecha de ingreso');
      if (celdaIngreso && texto(celdaIngreso)) {
        const f = fechaDeCelda(celdaIngreso);
        if (!f) fila.error = `Fecha de ingreso invalida: "${texto(celdaIngreso)}" (usa dia/mes/anio)`;
        else if (f !== (ficha?.fechaIngreso ? iso(ficha.fechaIngreso) : null)) {
          fila.cambios['fechaIngreso'] = {
            antes: ficha?.fechaIngreso ? iso(ficha.fechaIngreso) : null,
            despues: f,
          };
        }
      }
      const g = texto(leer('Genero'));
      if (g) {
        const genero = generoDe(g);
        if (!genero) fila.error = fila.error ?? `Genero invalido: "${g}" (F, M u O)`;
        else if (genero !== (ficha?.genero ?? null)) {
          fila.cambios['genero'] = { antes: ficha?.genero ?? null, despues: genero };
        }
      }
      const s = texto(leer('Salario basico'));
      if (s) {
        const salario = Number(s.replace(/[^\d.,-]/g, '').replace(',', '.'));
        if (!Number.isFinite(salario) || salario < 0) {
          fila.error = fila.error ?? `Salario invalido: "${s}"`;
        } else {
          const antes = ficha?.salarioBasico ? Number(ficha.salarioBasico) : null;
          if (antes !== salario) fila.cambios['salarioBasico'] = { antes, despues: salario };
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
          if (c['ci']) datos.ci = String(c['ci'].despues);
          if (c['cargo']) datos.cargo = String(c['cargo'].despues);
          if (c['fechaIngreso']) datos.fechaIngreso = new Date(`${c['fechaIngreso'].despues}T00:00:00Z`);
          if (c['genero']) datos.genero = c['genero'].despues as Genero;
          if (c['salarioBasico']) datos.salarioBasico = Number(c['salarioBasico'].despues);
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

  private esGestor(u: UsuarioSesion): boolean {
    return tiene(u, 'vacaciones.gestionar');
  }

  private exigirGestor(u: UsuarioSesion): void {
    if (!this.esGestor(u)) throw new ForbiddenException('Solo RRHH');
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

function promedio(lista: number[]): number | null {
  return lista.length ? Math.round(lista.reduce((s, x) => s + x, 0) / lista.length) : null;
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

function generoDe(s: string): Genero | null {
  const t = normalizar(s);
  if (['f', 'femenino', 'mujer', 'female'].includes(t)) return 'femenino';
  if (['m', 'masculino', 'hombre', 'male'].includes(t)) return 'masculino';
  if (['o', 'otro', 'x', 'other'].includes(t)) return 'otro';
  return null;
}

function generoCorto(g: Genero): string {
  return g === 'femenino' ? 'F' : g === 'masculino' ? 'M' : 'O';
}
