import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { horaParaErp } from '@asistencia/domain';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente } from './erpnext.cliente';
import { ErpMarcasService } from './erp-marcas.service';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpPermisosService } from './erp-permisos.service';
import { ErpVacacionesService } from './erp-vacaciones.service';

/** Donde queda el ultimo control, para la pantalla. */
export const CLAVE_CONTROL_ERP = 'integracion.erpnext.control';
/** Dias que se comparan uno por uno (el total se compara siempre entero). */
const VENTANA_DIAS = 14;
/** Desde esta hora (de la empresa) corre el control de cada noche. */
const HORA_CONTROL = 3;
const CADA_MS = 30 * 60_000;

export type EstadoArea = 'ok' | 'diferencias' | 'apagada' | 'error';

export interface AreaControl {
  clave: 'marcas' | 'dias' | 'permisos' | 'saldos' | 'contacto' | 'adelantos';
  titulo: string;
  estado: EstadoArea;
  /** Que se comparo y que no coincide, en palabras. */
  detalle: string[];
}

export interface DiaControl {
  fecha: string;
  marcasApp: number;
  marcasErp: number | null;
  diasApp: number;
  diasErp: number | null;
}

export interface ResultadoControl {
  cuando: string;
  /** 'noche' (el de cada noche) o 'manual' ("Revisar ahora"). */
  origen: 'noche' | 'manual';
  ok: boolean;
  diferencias: number;
  areas: AreaControl[];
  desde: string;
  hasta: string;
  dias: DiaControl[];
}

const n = (x: number) => x.toLocaleString('es-BO');
/** "1 marca" / "3 marcas". */
const cant = (x: number, uno: string, varios: string) => `${n(x)} ${x === 1 ? uno : varios}`;
/** "Falta 1 dia en el ERP: la app lo mando..." / "Faltan 3 dias...: la app los mando...". */
const faltan = (x: number, uno: string, varios: string, femenino: boolean, anulables = false) =>
  `${x === 1 ? 'Falta' : 'Faltan'} ${cant(x, uno, varios)} en el ERP: la app ${x === 1 ? (femenino ? 'la' : 'lo') : femenino ? 'las' : 'los'} mandó y allá ya no ${x === 1 ? 'está' : 'están'}${anulables ? ` (o se ${x === 1 ? 'anuló' : 'anularon'})` : ''}`;

/**
 * Control de la integracion (fase 6): que el ERP tenga lo mismo que la app.
 * Mira lo que esta de verdad en el ERP (lo que creo el usuario de
 * integracion), no solo lo que la app anoto que mando:
 * - marcas: total y dia por dia de los ultimos 14 dias;
 * - dias calculados: total, dia por dia, y los que faltan mandar;
 * - permisos: licencias en el ERP contra las mandadas;
 * - saldos de vacaciones: "Comparar saldos";
 * - lo que quedo con error o en espera en cada envio.
 * Corre cada noche desde las 3 (hora de la empresa) y con "Revisar ahora".
 * Solo lee: no corrige nada. Si algo no coincide, avisa a los admin.
 */
@Injectable()
export class ErpControlService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;
  private usuarioErp: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly marcas: ErpMarcasService,
    private readonly asistencia: ErpAsistenciaService,
    private readonly permisos: ErpPermisosService,
    private readonly vacaciones: ErpVacacionesService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.deNoche(), 5 * 60_000);
    this.temporizador = setInterval(() => void this.deNoche(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Una vez por dia, desde las 3: si todavia no corrio hoy, corre y avisa si algo no coincide. */
  private async deNoche(): Promise<void> {
    if (this.enCurso) return;
    const ajustes = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
    for (const { empresaId } of ajustes) {
      try {
        if (!(await leerAjusteErp(this.prisma, empresaId)).activa) continue;
        const ahora = await this.ahoraEnEmpresa(empresaId);
        if (Number(ahora.slice(11, 13)) < HORA_CONTROL) continue;
        const ultimo = await this.ultimo(empresaId);
        const ultimoNocturno = ultimo?.origen === 'noche' ? horaParaErp(new Date(ultimo.cuando), await this.zona(empresaId)) : null;
        if (ultimoNocturno?.slice(0, 10) === ahora.slice(0, 10)) continue;
        const r = await this.revisar(empresaId, 'noche');
        if (!r.ok) await this.avisar(empresaId, r);
      } catch (e) {
        this.log.warn(`Control del ERP: ${(e as Error).message}`);
      }
    }
  }

  async ultimo(empresaId: number): Promise<ResultadoControl | null> {
    const fila = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_CONTROL_ERP } } });
    return (fila?.valor ?? null) as ResultadoControl | null;
  }

  /** Corre el control ahora y lo guarda. */
  async revisar(empresaId: number, origen: 'noche' | 'manual'): Promise<ResultadoControl> {
    if (this.enCurso) throw new Error('El control ya esta corriendo');
    this.enCurso = true;
    try {
      const a = await leerAjusteErp(this.prisma, empresaId);
      const hoy = (await this.ahoraEnEmpresa(empresaId)).slice(0, 10);
      const desde = sumarDias(hoy, -(VENTANA_DIAS - 1));
      const dias = new Map<string, DiaControl>();
      for (let f = desde; f <= hoy; f = sumarDias(f, 1)) dias.set(f, { fecha: f, marcasApp: 0, marcasErp: null, diasApp: 0, diasErp: null });

      let areas: AreaControl[];
      try {
        this.usuarioErp ??= await this.erp.usuarioConectado();
        areas = [
          a.marcas ? await this.controlMarcas(empresaId, desde, dias) : apagada('marcas', 'Marcas'),
          a.asistencia ? await this.controlDias(empresaId, desde, dias) : apagada('dias', 'Días calculados'),
          a.permisos ? await this.controlPermisos(empresaId) : apagada('permisos', 'Permisos'),
          a.vacaciones ? await this.controlSaldos(empresaId, hoy) : apagada('saldos', 'Saldos de vacaciones'),
          await this.controlContacto(empresaId),
          a.adelantos ? await this.controlAdelantos(empresaId) : apagada('adelantos', 'Adelantos'),
        ];
      } catch (e) {
        areas = [{ clave: 'marcas', titulo: 'El ERP', estado: 'error', detalle: [`No se pudo leer el ERP: ${(e as Error).message}`] }];
      }
      const conProblemas = areas.filter((x) => x.estado === 'diferencias' || x.estado === 'error');
      const r: ResultadoControl = {
        cuando: new Date().toISOString(),
        origen,
        ok: conProblemas.length === 0,
        diferencias: conProblemas.reduce((s, x) => s + x.detalle.length, 0),
        areas,
        desde,
        hasta: hoy,
        dias: [...dias.values()].reverse(),
      };
      const valor = JSON.parse(JSON.stringify(r)) as Prisma.InputJsonObject;
      await this.prisma.client.ajuste.upsert({
        where: { empresaId_clave: { empresaId, clave: CLAVE_CONTROL_ERP } },
        create: { empresaId, clave: CLAVE_CONTROL_ERP, valor },
        update: { valor },
      });
      this.log.log(`Control del ERP (${origen}): ${r.ok ? 'todo coincide' : cant(r.diferencias, 'diferencia', 'diferencias')}`);
      return r;
    } finally {
      this.enCurso = false;
    }
  }

  private async controlMarcas(empresaId: number, desde: string, dias: Map<string, DiaControl>): Promise<AreaControl> {
    const detalle: string[] = [];
    const r = await this.marcas.resumen(empresaId);
    const enErp = await this.cuenta('Employee Checkin', []);
    if (enErp < r.enviadas) detalle.push(faltan(r.enviadas - enErp, 'marca', 'marcas', true));
    if (enErp > r.enviadas) detalle.push(`El ERP tiene ${cant(enErp - r.enviadas, 'marca', 'marcas')} de la integración que la app no tiene anotadas`);
    if (r.porMandar) detalle.push(`${cant(r.porMandar, 'marca', 'marcas')} todavía sin mandar`);
    if (r.porBorrar) detalle.push(`${cant(r.porBorrar, 'marca', 'marcas')} por sacar del ERP (se borraron o cambiaron de persona en la app)`);
    if (r.errores) detalle.push(`${cant(r.errores, 'marca', 'marcas')} con error`);
    if (r.trabajador.pausaHasta) detalle.push('El envío de marcas está en pausa: el ERP no respondía');

    // Dia por dia: las marcas de fichas vinculadas contra los registros del ERP.
    const app = await this.prisma.client.$queryRaw<Array<{ fecha: Date; n: bigint }>>(Prisma.sql`
      SELECT m.punch_local::date AS fecha, count(*) AS n
      FROM marcacion m JOIN erp_vinculo v ON v.empleado_id = m.empleado_id AND v.erp_empleado IS NOT NULL
      WHERE m.empresa_id = ${empresaId} AND m.punch_local >= ${new Date(`${desde}T00:00:00Z`)}
      GROUP BY 1`);
    for (const x of app) {
      const d = dias.get(x.fecha.toISOString().slice(0, 10));
      if (d) d.marcasApp = Number(x.n);
    }
    const erp = await this.erp.lista<{ time: string }>('Employee Checkin', ['time'], [...this.mias(), ['time', '>=', `${desde} 00:00:00`]]);
    for (const d of dias.values()) d.marcasErp = 0;
    for (const x of erp) {
      const d = dias.get(x.time.slice(0, 10));
      if (d) d.marcasErp = (d.marcasErp ?? 0) + 1;
    }
    const distintos = [...dias.values()].filter((d) => d.marcasApp !== d.marcasErp);
    if (distintos.length) {
      detalle.push(`${distintos.length} ${distintos.length === 1 ? 'día' : 'días'} con distinta cantidad de marcas: ${distintos.map((d) => d.fecha.slice(5)).join(', ')}`);
    }
    return { clave: 'marcas', titulo: 'Marcas', estado: detalle.length ? 'diferencias' : 'ok', detalle: detalle.length ? detalle : [`${cant(r.enviadas, 'marca', 'marcas')} en los dos`] };
  }

  private async controlDias(empresaId: number, desde: string, dias: Map<string, DiaControl>): Promise<AreaControl> {
    const detalle: string[] = [];
    const r = await this.asistencia.resumen(empresaId, true);
    // Las asistencias que crea una licencia ("On Leave") no son de la fase 3: no cuentan.
    const filtroDias = [['docstatus', '=', 1], ['leave_application', 'is', 'not set']];
    const enErp = await this.cuenta('Attendance', filtroDias);
    if (enErp < r.enErp) detalle.push(faltan(r.enErp - enErp, 'día', 'días', false, true));
    if (enErp > r.enErp) detalle.push(`El ERP tiene ${cant(enErp - r.enErp, 'día', 'días')} de la integración que la app no tiene anotados`);
    const pendientes = (r.plan?.porMandar ?? 0) + (r.plan?.porCambiar ?? 0);
    if (pendientes) detalle.push(`${cant(pendientes, 'día calculado', 'días calculados')} todavía sin mandar o por actualizar (hasta el ${r.plan?.hasta})`);
    if (r.plan?.porAnular) detalle.push(`${cant(r.plan.porAnular, 'día', 'días')} por anular en el ERP`);
    if (r.errores) detalle.push(`${cant(r.errores, 'día', 'días')} con error`);
    if (r.trabajador.pausaHasta) detalle.push('El envío de días está en pausa: el ERP no respondía');

    const app = await this.prisma.client.$queryRaw<Array<{ fecha: Date; n: bigint }>>(Prisma.sql`
      SELECT fecha, count(*) AS n FROM erp_asistencia
      WHERE empresa_id = ${empresaId} AND estado = 'enviada' AND fecha >= ${new Date(`${desde}T00:00:00Z`)}
      GROUP BY 1`);
    for (const x of app) {
      const d = dias.get(x.fecha.toISOString().slice(0, 10));
      if (d) d.diasApp = Number(x.n);
    }
    const erp = await this.erp.lista<{ attendance_date: string }>('Attendance', ['attendance_date'], [
      ...this.mias(),
      ...filtroDias,
      ['attendance_date', '>=', desde],
    ]);
    for (const d of dias.values()) d.diasErp = 0;
    for (const x of erp) {
      const d = dias.get(x.attendance_date);
      if (d) d.diasErp = (d.diasErp ?? 0) + 1;
    }
    const distintos = [...dias.values()].filter((d) => d.diasApp !== d.diasErp);
    if (distintos.length) {
      detalle.push(`${distintos.length} ${distintos.length === 1 ? 'día' : 'días'} con distinta cantidad de asistencias: ${distintos.map((d) => d.fecha.slice(5)).join(', ')}`);
    }
    return { clave: 'dias', titulo: 'Días calculados', estado: detalle.length ? 'diferencias' : 'ok', detalle: detalle.length ? detalle : [`${cant(r.enErp, 'día', 'días')} en los dos, hasta el ${r.plan?.hasta ?? '—'}`] };
  }

  private async controlPermisos(empresaId: number): Promise<AreaControl> {
    const detalle: string[] = [];
    const r = await this.permisos.resumen(empresaId);
    const enErp = await this.cuenta('Leave Application', [['docstatus', '=', 1]]);
    if (enErp < r.enErp) detalle.push(faltan(r.enErp - enErp, 'licencia', 'licencias', true, true));
    if (enErp > r.enErp) detalle.push(`El ERP tiene ${cant(enErp - r.enErp, 'licencia', 'licencias')} de la integración que la app no tiene anotadas`);
    const pendientes = r.plan.porMandar + r.plan.porCambiar;
    if (pendientes) detalle.push(`${cant(pendientes, 'permiso aprobado', 'permisos aprobados')} todavía sin mandar o por actualizar`);
    if (r.plan.porAnular) detalle.push(`${cant(r.plan.porAnular, 'licencia', 'licencias')} por anular`);
    if (r.errores) detalle.push(`${cant(r.errores, 'permiso', 'permisos')} con error`);
    return {
      clave: 'permisos',
      titulo: 'Permisos',
      estado: detalle.length ? 'diferencias' : 'ok',
      detalle: detalle.length ? detalle : [`${cant(r.enErp, 'licencia', 'licencias')} en los dos${r.omitidos ? `, y ${cant(r.omitidos, 'permiso que no va', 'permisos que no van')} (días libres)` : ''}`],
    };
  }

  private async controlSaldos(empresaId: number, hoy: string): Promise<AreaControl> {
    const detalle: string[] = [];
    const r = await this.vacaciones.resumen(empresaId);
    const c = await this.vacaciones.comparar(empresaId, hoy);
    if (c.distintas) {
      const ejemplos = c.detalle.filter((x) => x.diferencia !== 0).slice(0, 5).map((x) => x.nombre);
      detalle.push(`${n(c.distintas)} ${c.distintas === 1 ? 'persona' : 'personas'} con distinto saldo en la app y en el ERP: ${ejemplos.join(', ')}${c.distintas > 5 ? '…' : ''}`);
    }
    const pendientes = r.plan.porMandar + r.plan.porCambiar + r.plan.porAnular;
    if (pendientes) detalle.push(`${cant(pendientes, 'asignación', 'asignaciones')} por mandar, actualizar o anular`);
    if (r.revisar) detalle.push(`${n(r.revisar)} ${r.revisar === 1 ? 'persona' : 'personas'} para revisar (sin fecha de ingreso, fechas distintas o ajustes que restan de más)`);
    if (r.errores) detalle.push(`${n(r.errores)} con error`);
    return { clave: 'saldos', titulo: 'Saldos de vacaciones', estado: detalle.length ? 'diferencias' : 'ok', detalle: detalle.length ? detalle : [`${cant(c.iguales, 'persona', 'personas')} con el mismo saldo`] };
  }

  private async controlContacto(empresaId: number): Promise<AreaControl> {
    const porEstado = await this.prisma.client.erpEnvio.groupBy({ by: ['estado'], where: { empresaId, tipo: 'contacto' }, _count: { _all: true } });
    const cuenta = (e: string) => porEstado.find((x) => x.estado === e)?._count._all ?? 0;
    const detalle: string[] = [];
    if (cuenta('error')) detalle.push(`${cant(cuenta('error'), 'contacto', 'contactos')} que el ERP no aceptó (sección 6)`);
    if (cuenta('pendiente')) detalle.push(`${cant(cuenta('pendiente'), 'contacto', 'contactos')} esperando para ir al ERP`);
    return { clave: 'contacto', titulo: 'Contacto', estado: detalle.length ? 'diferencias' : 'ok', detalle: detalle.length ? detalle : ['Nada pendiente'] };
  }

  /** Los adelantos aprobados (ADR-059): los confirmados en el ERP contra los que la app anoto, y la cola. */
  private async controlAdelantos(empresaId: number): Promise<AreaControl> {
    const [porEstado, app, erp] = await Promise.all([
      this.prisma.client.erpEnvio.groupBy({ by: ['estado'], where: { empresaId, tipo: 'adelanto' }, _count: { _all: true } }),
      this.prisma.client.adelanto.count({ where: { empresaId, erpAdelanto: { not: null }, estado: { not: 'anulado' } } }),
      this.cuenta('Employee Advance', [['docstatus', '=', 1]]),
    ]);
    const cuenta = (e: string) => porEstado.find((x) => x.estado === e)?._count._all ?? 0;
    const detalle: string[] = [];
    if (erp < app) detalle.push(faltan(app - erp, 'adelanto', 'adelantos', false, true));
    if (erp > app) detalle.push(`En el ERP hay ${cant(erp - app, 'adelanto', 'adelantos')} de la app que la app no tiene anotados`);
    if (cuenta('error')) detalle.push(`${cant(cuenta('error'), 'adelanto', 'adelantos')} que el ERP no aceptó (sección 5, Anticipos y préstamos)`);
    if (cuenta('pendiente')) detalle.push(`${cant(cuenta('pendiente'), 'adelanto', 'adelantos')} esperando para ir al ERP`);
    return {
      clave: 'adelantos',
      titulo: 'Adelantos',
      estado: detalle.length ? 'diferencias' : 'ok',
      detalle: detalle.length ? detalle : [`${cant(app, 'adelanto', 'adelantos')} en los dos`],
    };
  }

  /** Lo que creo el usuario de integracion: lo demas del ERP no es de la app. */
  private mias(): unknown[][] {
    return [['owner', '=', this.usuarioErp]];
  }

  private async cuenta(doctype: string, filtros: unknown[][]): Promise<number> {
    return this.erp.cuenta(doctype, [...this.mias(), ...filtros]);
  }

  /** Un aviso en la campana de los admin, con lo que no coincide. */
  private async avisar(empresaId: number, r: ResultadoControl): Promise<void> {
    const admins = await this.prisma.client.usuario.findMany({ where: { empresaId, rol: 'admin', activo: true }, select: { id: true } });
    const areas = r.areas.filter((x) => x.estado === 'diferencias' || x.estado === 'error').map((x) => x.titulo.toLowerCase());
    await this.prisma.client.notificacionOutbox.createMany({
      data: admins.map((x) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: x.id,
        destinatario: String(x.id),
        plantilla: 'erp_control',
        payload: { diferencias: r.diferencias, areas },
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async zona(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return e?.timezone ?? 'America/La_Paz';
  }

  /** 'YYYY-MM-DD HH:MM:SS' en la zona de la empresa. */
  private async ahoraEnEmpresa(empresaId: number): Promise<string> {
    return horaParaErp(new Date(), await this.zona(empresaId));
  }
}

function apagada(clave: AreaControl['clave'], titulo: string): AreaControl {
  return { clave, titulo, estado: 'apagada', detalle: ['Apagado: no se manda, no se compara'] };
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
