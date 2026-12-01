import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  horaParaErp,
  minutosDeHora,
  cuotaDelMes,
  mesTexto,
  montoPorDias,
  planillaDesdeErp,
  propuestaSanciones,
  reglasSancionDeErp,
  sancionesDelMes,
  alertaOmisiones,
  alertaReincidencia,
  escalaDeErp,
  llegaAlUltimoTramo,
  ESCALA_OMISIONES,
  ESCALA_REINCIDENCIA,
  REGLAS_SANCION,
  type DiaParaOmision,
  type EscalonReincidencia,
  type DiaParaSancion,
  type ReglasSancion,
  type SancionMes,
  DIAS_MES_COMERCIAL,
  diasSinGoceMes30,
  horasSinGoceMes,
} from '@asistencia/domain';
import type { DescuentoMes } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService } from '../reportes/reportes.service';
import { config } from '../config';
import { erpActivo, leerAjusteErp } from '../integraciones/ajuste-erp';
import { ajustesVigentes } from '../integraciones/ajustes-copia';
import { HorasExtraService } from '../horas-extra/horas-extra.service';
import { ErpnextCliente, ErrorDelErp, type ValorDiaErp } from '../integraciones/erpnext.cliente';
import { ErpAdelantosService } from '../integraciones/erp-adelantos.service';

/**
 * Los conceptos de descuento de la planilla del ERP (Componente Salarial, de
 * tipo deduccion). Los crea contabilidad con estos nombres; el de adelantos y
 * el de prestamos tienen que tener la cuenta de anticipos, asi la planilla
 * cancela el anticipo.
 */
export const COMPONENTES_DESCUENTO = {
  atrasos: 'Descuento por atrasos',
  inasistencias: 'Descuento por inasistencias',
  adelanto: 'Adelanto de sueldo',
  prestamo: 'Cuota de préstamo',
} as const;

type Sancion = 'atrasos' | 'inasistencias';

/** Un ERP sin la parte de horas extra de gemmatex_inventory (contrato E6). */
const SIN_HORAS_EN_ERP = 'Este ERP todavía no recibe horas extra: le falta esa parte de gemmatex_inventory. Los descuentos sí se mandaron';

/** Un ERP sin la parte de horas sin goce de gemmatex_inventory (contrato E7, ADR-096). */
const SIN_HORAS_SIN_GOCE_EN_ERP = 'Este ERP todavía no recibe horas sin goce: le falta esa parte de gemmatex_inventory. Los descuentos sí se mandaron';

/** Un anticipo o prestamo que no se esta cobrando en un mes (ADR-064). */
export interface AvisoCobro {
  tipo: 'sin_mandar' | 'fuera';
  mes: string;
  empleadoId: number;
  nombre: string;
  adelantoId: number;
  cuotas: number;
  numero: number;
  /** La cuota (o el anticipo) de ese mes. */
  monto: number;
  /** La boleta del mes en el ERP, si ya se armo. */
  boleta: string | null;
  /** El Salario Adicional que quedo fuera de la boleta (null si no se mando). */
  documento: string | null;
}

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface AjusteDescuento {
  /** Dias de sancion por atrasos que quedan (null = los que calcula la app). */
  diasAtrasos?: number | null;
  diasInasistencias?: number | null;
  motivo: string;
}

/**
 * Descuentos del mes (ADR-061): las sanciones del articulo 45 (atrasos e
 * inasistencias, con el motor de asistencia) y los adelantos pagados por
 * descontar. RRHH los revisa, los ajusta y los manda a la planilla del ERP
 * como Salario Adicional (Additional Salary) del mes. El monto (dias x haber
 * basico / 30, sin antiguedad, ADR-111) se calcula con el basico de la boleta del
 * ERP al momento de mandar (ADR-068) y no se guarda; un ERP sin ese dato usa el de la ficha.
 * Los permisos sin goce de dias no van aca: el ERP los descuenta solo, por la
 * licencia sin goce que ya manda la app (ADR-051). Los de horas si (ADR-096):
 * el ERP no tiene licencias por horas, y van con "Mandar" (contrato E7).
 */
@Injectable()
export class DescuentosService {
  private readonly log = new Logger('Descuentos');

  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
    private readonly erp: ErpnextCliente,
    private readonly adelantosErp: ErpAdelantosService,
    private readonly horasExtra: HorasExtraService,
  ) {}

  private exigir(u: UsuarioSesion): void {
    if (!tiene(u, 'descuentos.gestionar')) throw new ForbiddenException('Los descuentos del mes los maneja RR.HH.');
  }

  /** El periodo del mes que ya paso: del 1 al ultimo dia, o hasta ayer si es el mes en curso. */
  private async periodo(empresaId: number, mes: string) {
    if (!MES.test(mes)) throw new BadRequestException('El mes va como AAAA-MM');
    const empresa = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    const hoy = horaParaErp(new Date(), empresa?.timezone ?? 'America/La_Paz').slice(0, 10);
    const [a, m] = mes.split('-').map(Number) as [number, number];
    const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    const ayer = new Date(Date.parse(`${hoy}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const desde = `${mes}-01`;
    const hasta = ultimo < ayer ? ultimo : ayer;
    if (hasta < desde) throw new BadRequestException('Ese mes todavía no empezó');
    return { desde, hasta, ultimo, completo: hasta === ultimo };
  }

  /** Las sanciones de cada persona del mes, los adelantos por descontar y lo ya mandado. */
  async mes(u: UsuarioSesion, mes: string) {
    this.exigir(u);
    const datos = await this.calcular(u.empresaId, mes, tiene(u, 'sueldos.ver'));
    // Lo que no se esta cobrando (ADR-064): pagados sin mandar y cuotas que quedaron fuera de su boleta.
    const avisos = datos.conErp ? await this.avisos(u.empresaId, datos) : [];
    await this.registrarFuera(u.empresaId, avisos);
    return { ...datos, avisos };
  }

  /** El mes de toda la empresa, sin sesion: lo usan la pantalla, "Mandar" y el control de cobros de cada dia. */
  async calcular(empresaId: number, mes: string, conMontos: boolean) {
    const { desde, hasta, ultimo, completo } = await this.periodo(empresaId, mes);
    const conErp = await erpActivo(this.prisma, empresaId);
    if (conErp) await this.adelantosErp.refrescar(empresaId);
    // Las reglas de descuento que rigen el mes (ADR-116): las del ERP al ultimo dia del mes, o las del
    // reglamento que trae la app. La escala es por minutos del mes, asi que rige una sola por mes.
    const reglasErp = (await ajustesVigentes(this.prisma, empresaId))?.reglas(ultimo) ?? null;
    const reglas: Partial<ReglasSancion> = reglasErp ? reglasSancionDeErp(reglasErp) : {};
    // Omision de marca y reincidencia (2026-11-18): como alerta, con las escalas del ERP o las del reglamento.
    const escalaOmisiones = escalaDeErp(reglasErp?.sinAplicar['omission_scale']) ?? ESCALA_OMISIONES;
    const escalaReincidencia = escalaDeErp(reglasErp?.sinAplicar['late_repeat']) ?? ESCALA_REINCIDENCIA;
    const escalaAtrasos = reglas.escalaAtrasos ?? REGLAS_SANCION.escalaAtrasos;
    const [reporte, fichas, vinculos, filas, sinGoce, horasSinGoce, adelantosMandados, horasConGoce] = await Promise.all([
      this.reportes.construir(empresaId, desde, hasta),
      this.prisma.client.empleadoFicha.findMany({ where: { empleado: { empresaId: empresaId } }, select: { empleadoId: true, fechaIngreso: true, cargo: true } }),
      this.prisma.client.erpVinculo.findMany({ where: { empresaId: empresaId, erpEmpleado: { not: null } }, select: { empleadoId: true, erpEmpleado: true } }),
      this.prisma.client.descuentoMes.findMany({ where: { empresaId: empresaId, mes } }),
      this.prisma.client.permiso.findMany({
        where: {
          empresaId: empresaId,
          estado: 'aprobado',
          tipo: 'permiso_sin_goce',
          horaDesde: null,
          fechaDesde: { lte: new Date(`${ultimo}T00:00:00Z`) },
          fechaHasta: { gte: new Date(`${desde}T00:00:00Z`) },
        },
        select: { empleadoId: true, fechaDesde: true, fechaHasta: true, medioDia: true },
      }),
      // Los sin goce por horas del mes (ADR-096): son de un solo dia.
      this.prisma.client.permiso.findMany({
        where: {
          empresaId: empresaId,
          estado: 'aprobado',
          tipo: 'permiso_sin_goce',
          horaDesde: { not: null },
          fechaDesde: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${ultimo}T00:00:00Z`) },
        },
        select: { id: true, empleadoId: true, fechaDesde: true, horaDesde: true, horaHasta: true, minutos: true, motivo: true },
        orderBy: [{ fechaDesde: 'asc' }, { id: 'asc' }],
      }),
      // Lo ya mandado a la planilla, de este mes o de otros: un adelanto va una vez; un prestamo, una cuota por mes.
      this.prisma.client.descuentoMes.findMany({
        where: { empresaId: empresaId, concepto: 'adelanto', estado: 'enviado' },
        select: { adelantoId: true, mes: true, erpDocumento: true, enviado: true },
      }),
      // Los permisos por horas CON goce del mes: no descuentan, pero el ERP los registra (E7 con `paid`, 2026-11-17).
      this.prisma.client.permiso.findMany({
        where: {
          empresaId: empresaId,
          estado: 'aprobado',
          tipo: { notIn: ['permiso_sin_goce', 'permiso'] },
          horaDesde: { not: null },
          fechaDesde: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${ultimo}T00:00:00Z`) },
        },
        select: { id: true, empleadoId: true, tipo: true, fechaDesde: true, horaDesde: true, horaHasta: true, minutos: true, motivo: true },
        orderBy: [{ fechaDesde: 'asc' }, { id: 'asc' }],
      }),
    ]);
    // Los pagados por descontar, y los que ya se mandaron este mes (para seguir viendolos ya descontados).
    const adelantos = await this.prisma.client.adelanto.findMany({
      where: {
        empresaId: empresaId,
        erpAdelanto: { not: null },
        OR: [{ estado: 'pagado' }, { id: { in: filas.filter((f) => f.concepto === 'adelanto' && f.estado === 'enviado').map((f) => f.adelantoId!) } }],
      },
      select: { id: true, empleadoId: true, monto: true, cuotas: true, devuelto: true, erpAdelanto: true, pagadoEn: true },
    });
    // Un adelanto pagado despues de este mes no entra en su planilla.
    const finDelMes = Date.parse(`${ultimo}T23:59:59Z`);
    const enElMes = adelantos.filter((a) => !a.pagadoEn || a.pagadoEn.getTime() <= finDelMes || filas.some((f) => f.adelantoId === a.id));
    // Las horas extra aprobadas del mes, y las que todavia esperan a RRHH (ADR-070).
    const [horasAprobadas, horasPendientes] = await Promise.all([
      this.horasExtra.aprobadasDelMes(empresaId, mes),
      this.prisma.client.horaExtra.groupBy({
        by: ['empleadoId'],
        where: { empresaId, estado: 'solicitada', fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${ultimo}T00:00:00Z`) } },
        _count: { _all: true },
      }),
    ]);
    const horasPendientesDe = new Map(horasPendientes.map((x) => [x.empleadoId, x._count._all]));
    // La boleta del mes de cada persona en el ERP: confirmada, ya no se le suma nada.
    const boletaDe = new Map<
      string,
      { nombre: string; confirmada: boolean; diasPagados: number | null; diasSinGoce: number | null; horasSinGoce: number | null }
    >();
    // Las suspensiones del ERP (su modulo de disciplina): dias sin goce que no son falta (ADR-068).
    const suspensionesDe = new Map<string, Array<{ desde: string; hasta: string }>>();
    // Lo que no se pudo leer del ERP: sin eso no se manda nada (ADR-068).
    const sinLeer: string[] = [];
    if (conErp) {
      try {
        for (const b of await this.erp.boletasDelMes(vinculos.map((v) => v.erpEmpleado!), desde, ultimo)) {
          if (!boletaDe.has(b.employee) || b.docstatus === 1)
            boletaDe.set(b.employee, {
              nombre: b.name,
              confirmada: b.docstatus === 1,
              diasPagados: b.custom_gx_days_paid ?? null,
              diasSinGoce: b.custom_gx_unpaid_days ?? null,
              horasSinGoce: b.custom_gx_unpaid_hours ?? null,
            });
        }
      } catch (e) {
        this.log.warn(`No se pudieron leer las boletas de ${mes}: ${(e as Error).message}`);
        sinLeer.push('las boletas del mes');
      }
      try {
        for (const x of await this.erp.suspensiones(desde, ultimo)) {
          const lista = suspensionesDe.get(x.employee) ?? [];
          lista.push({ desde: x.from_date < desde ? desde : x.from_date, hasta: x.to_date > ultimo ? ultimo : x.to_date });
          suspensionesDe.set(x.employee, lista);
        }
      } catch (e) {
        // Sin ellas, un dia de suspension contaria como falta.
        this.log.warn(`No se pudieron leer las suspensiones de ${mes}: ${(e as Error).message}`);
        sinLeer.push('las suspensiones');
      }
    }
    const ingreso = new Map(fichas.map((f) => [f.empleadoId, f.fechaIngreso ? f.fechaIngreso.toISOString().slice(0, 10) : null]));
    // El cargo, para la tarjeta de cada persona en la pantalla (directorio, 2026-10-19).
    const cargoDe = new Map(fichas.map((f) => [f.empleadoId, f.cargo ?? null]));
    const erpDe = new Map(vinculos.map((v) => [v.empleadoId, v.erpEmpleado!]));
    const fila = (empleadoId: number, concepto: string, adelantoId?: number) =>
      filas.find((f) => f.empleadoId === empleadoId && f.concepto === concepto && (f.adelantoId ?? undefined) === adelantoId) ?? null;

    // Los dias en que alguien de cada sucursal marco: si nadie marco, puede ser el equipo, no la gente.
    const conMarcas = new Set<string>();
    for (const e of reporte) for (const d of e.dias) if (d.nMarcas > 0) conMarcas.add(`${e.sucursal}|${d.fecha}`);

    const personas = reporte.map((e) => {
      const desdeIngreso = ingreso.get(e.empleadoId) ?? null;
      const suspensiones = suspensionesDe.get(erpDe.get(e.empleadoId) ?? '') ?? [];
      const suspendido = (fecha: string) => suspensiones.some((x) => x.desde <= fecha && fecha <= x.hasta);
      const dias: DiaParaOmision[] = e.dias
        // El personal de confianza no tiene atrasos ni faltas esos dias (ADR-116).
        .filter((d) => (!desdeIngreso || d.fecha >= desdeIngreso) && !d.exento)
        .map((d) => {
          const entrada = d.asignaciones.find((a) => a.rol === 'entrada_jornada');
          return {
            fecha: d.fecha,
            laborable: d.laborable,
            feriado: !!d.feriadoNombre,
            // Un dia de suspension no es falta: ya es sin goce en la planilla del ERP.
            justificado: d.permiso || suspendido(d.fecha),
            // Medio dia de permiso (ADR-096): sin marcas, falto solo la otra mitad.
            medioDiaConPermiso: d.permisoParcial?.mitad != null,
            nMarcas: d.nMarcas,
            retrasoMin: d.retrasoMin,
            tardeMin: entrada?.marca ? Math.max(0, minutosDeHora(entrada.marca) - minutosDeHora(entrada.esperado)) : null,
            // La tolerancia de un dia que puso RR.HH. tambien corre el medio dia (ADR-134).
            ...(d.tolerancia ? { toleranciaDiaMin: d.tolerancia.minutos } : {}),
            sinDatosDelEquipo: !conMarcas.has(`${e.sucursal}|${d.fecha}`),
            marcasFaltantes: d.asignaciones.filter((a) => !a.marca).length,
          };
        });
      // Sin ninguna marca en el mes no se sanciona solo: puede ser alguien que no marca.
      const sinMarcas = e.dias.every((d) => d.nMarcas === 0);
      const s: SancionMes = sancionesDelMes(sinMarcas ? [] : dias, reglas);
      // `propuesta`: atrasos e inasistencias mandados para acordar en el ERP (ADR-112); el Additional Salary lo hace el ERP.
      const envioDe = (f: DescuentoMes | null) =>
        f
          ? {
              estado: f.estado,
              documento: f.erpDocumento,
              enviado: f.enviado !== null ? Number(f.enviado) : null,
              error: f.ultimoError,
              propuesta: !!f.huella?.startsWith('E8:'),
            }
          : null;
      // Con el ERP, la sancion se ajusta alla (RR.HH. › Nomina › Descuentos del mes): la app manda lo
      // calculado y un ajuste que se haya guardado aca antes no se aplica (2026-11-17).
      const ajustaElErp = conErp && erpDe.has(e.empleadoId);
      const concepto = (c: Sancion, calculados: number) => {
        const f = fila(e.empleadoId, c);
        const ajuste = !ajustaElErp && f?.diasAjuste !== null && f?.diasAjuste !== undefined ? Number(f.diasAjuste) : null;
        return {
          calculados,
          ajuste,
          final: ajuste ?? calculados,
          envio: envioDe(f),
        };
      };
      const atrasos = concepto('atrasos', s.sancionAtrasos);
      const inasistencias = concepto('inasistencias', s.sancionInasistencias);
      // Con el ERP las resuelve RR.HH. alla (omisiones con sus correcciones de marca); sin el, RR.HH.
      // elige aca si las descuenta. Por defecto no (2026-11-18).
      const alerta = (tipo: 'omisiones' | 'reincidencia', cuentan: string[], escalon: EscalonReincidencia | null) => {
        const f = fila(e.empleadoId, tipo);
        const descontada = !ajustaElErp && !!escalon && f?.diasAjuste !== null && f?.diasAjuste !== undefined;
        return { cuentan, escalon, resuelveElErp: ajustaElErp, descontada, dias: descontada ? Number(f!.diasAjuste) : 0 };
      };
      const om = sinMarcas ? { cuentan: [] as string[], escalon: null } : alertaOmisiones(dias, escalaOmisiones);
      const omisiones = alerta('omisiones', om.cuentan, om.escalon);
      const motivo = ajustaElErp ? null : (fila(e.empleadoId, 'atrasos')?.motivoAjuste ?? fila(e.empleadoId, 'inasistencias')?.motivoAjuste ?? null);
      const suyos = enElMes
        .filter((a) => a.empleadoId === e.empleadoId)
        .map((a) => {
          const f = fila(e.empleadoId, 'adelanto', a.id);
          const monto = Number(a.monto);
          // Un adelanto mandado en otro mes ya no se vuelve a mandar; un prestamo, la cuota que toca segun
          // las de los meses anteriores (ADR-062).
          const ya = a.cuotas <= 1 ? adelantosMandados.find((x) => x.adelantoId === a.id && x.mes !== mes) : undefined;
          const antes = adelantosMandados.filter((x) => x.adelantoId === a.id && x.mes < mes);
          const cuota = cuotaDelMes({
            monto,
            cuotas: a.cuotas,
            programado: antes.reduce((t, x) => t + Number(x.enviado ?? 0), 0),
            meses: antes.length,
            devuelto: Number(a.devuelto),
          });
          return {
            id: a.id,
            documentoErp: a.erpAdelanto,
            cuotas: a.cuotas,
            numero: cuota.numero,
            // Lo mandado este mes se sigue viendo con su monto aunque ya se haya descontado.
            pendiente: f?.estado === 'enviado' ? Number(f.enviado) : ya ? r1(monto - Number(a.devuelto)) : cuota.monto,
            envio: f
              ? { estado: f.estado, documento: f.erpDocumento, error: f.ultimoError, mes }
              : ya
                ? { estado: 'enviado', documento: ya.erpDocumento, error: null, mes: ya.mes }
                : null,
          };
        })
        .filter((a) => a.pendiente > 0);
      return {
        empleadoId: e.empleadoId,
        nombre: e.nombre,
        pin: e.pin,
        sucursal: e.sucursal,
        area: e.area,
        cargo: cargoDe.get(e.empleadoId) ?? null,
        fotoUrl: e.fotoUrl,
        erpEmpleado: erpDe.get(e.empleadoId) ?? null,
        sinMarcas,
        sancion: s,
        atrasos,
        inasistencias,
        omisiones,
        // La reincidencia se completa abajo: hace falta mirar los meses anteriores del año.
        reincidencia: alerta('reincidencia', llegaAlUltimoTramo(s.minutosAtraso, escalaAtrasos) ? [mes] : [], null),
        motivoAjuste: motivo,
        adelantos: suyos,
        // Horas extra (ADR-070): las aprobadas van a la planilla; las pendientes esperan a RRHH.
        horasExtra: {
          aprobadas: horasAprobadas.get(e.empleadoId)?.horasReales ?? 0,
          ponderadas: horasAprobadas.get(e.empleadoId)?.horasPonderadas ?? 0,
          dias: horasAprobadas.get(e.empleadoId)?.lineas.length ?? 0,
          pendientes: horasPendientesDe.get(e.empleadoId) ?? 0,
          envio: envioDe(fila(e.empleadoId, 'horas_extra')),
        },
        // Los dias sin goce, contados como la planilla del ERP (mes de 30, ADR-068): permisos y
        // suspensiones; y las horas sin goce, con los mismos cruces (ADR-096).
        ...sinGoceDe(
          [
            ...sinGoce
              .filter((p) => p.empleadoId === e.empleadoId)
              .map((p) => ({ desde: p.fechaDesde.toISOString().slice(0, 10), hasta: p.fechaHasta.toISOString().slice(0, 10), medioDia: p.medioDia, tipo: 'permiso' as const })),
            ...suspensiones.map((x) => ({ ...x, medioDia: false, tipo: 'suspension' as const })),
          ],
          horasSinGoce
            .filter((p) => p.empleadoId === e.empleadoId)
            .map((p) => ({
              permisoId: p.id,
              fecha: p.fechaDesde.toISOString().slice(0, 10),
              desde: p.horaDesde!,
              hasta: p.horaHasta!,
              horas: Math.round((p.minutos ?? 0) / 0.6) / 100,
              motivo: p.motivo,
            })),
          mes,
          desde,
          ultimo,
        ),
        lineasHorasConGoce: horasConGoce
          .filter((p) => p.empleadoId === e.empleadoId)
          .map(
            (p): LineaHorasConGoce => ({
              permisoId: p.id,
              tipo: p.tipo,
              fecha: p.fechaDesde.toISOString().slice(0, 10),
              desde: p.horaDesde!,
              hasta: p.horaHasta!,
              horas: Math.round((p.minutos ?? 0) / 0.6) / 100,
              motivo: p.motivo,
            }),
          ),
        horasSinGoceEnvio: envioDe(fila(e.empleadoId, 'horas_sin_goce')),
        boleta: boletaDe.get(erpDe.get(e.empleadoId) ?? '') ?? null,
      };
    });

    // Reincidencia (2026-11-18): solo quien llega este mes al ultimo tramo; se cuentan los meses
    // anteriores del año calendario («la gestion») que la app tenga calculados.
    const reinciden = personas.filter((p) => p.reincidencia.cuentan.length);
    if (reinciden.length) {
      const previos = await this.mesesConAtrasoAlto(empresaId, mes, reinciden.map((p) => p.empleadoId), reglas, escalaAtrasos);
      for (const p of reinciden) {
        const cuentan = [...(previos.get(p.empleadoId) ?? []), mes];
        const escalon = alertaReincidencia(Object.fromEntries(cuentan.map((m) => [m, Number.POSITIVE_INFINITY])), escalaAtrasos, escalaReincidencia).escalon;
        const f = fila(p.empleadoId, 'reincidencia');
        const descontada = !p.reincidencia.resuelveElErp && !!escalon && f?.diasAjuste !== null && f?.diasAjuste !== undefined;
        p.reincidencia = { ...p.reincidencia, cuentan, escalon, descontada, dias: descontada ? Number(f!.diasAjuste) : 0 };
      }
    }

    // El admin ve tambien los montos (salen del sueldo, que solo ve el admin), con el mismo valor del dia que se manda.
    let montos: Map<number, { atrasos: number; inasistencias: number; sueldo: number }> | null = null;
    if (conMontos && conErp) {
      montos = new Map();
      const conDescuento = personas.filter((p) => p.erpEmpleado && (p.atrasos.final > 0 || p.inasistencias.final > 0));
      const valores = conDescuento.length ? await this.valoresDelDia(mes).catch(() => null) : null;
      for (const p of conDescuento) {
        const base = await this.baseDelDia(p.erpEmpleado!, valores).catch(() => null);
        if (!base) continue;
        montos.set(p.empleadoId, { sueldo: base.sueldo, atrasos: base.monto(p.atrasos.final), inasistencias: base.monto(p.inasistencias.final) });
      }
    }
    return {
      mes,
      desde,
      hasta,
      ultimo,
      completo,
      conErp,
      sinLeer,
      /** Las reglas de descuento del ERP que rigen el mes (ADR-116); null = las del reglamento que trae la app. */
      reglasErp,
      componentes: COMPONENTES_DESCUENTO,
      personas: personas.map((p) => ({ ...p, montos: montos?.get(p.empleadoId) ?? null })),
    };
  }

  /** Los meses anteriores del año en que cada persona paso del ultimo tramo de atrasos; cerrados, se guardan un rato. */
  private readonly atrasosPorMes = new Map<string, { cuando: number; minutos: Map<number, number> }>();

  private async mesesConAtrasoAlto(
    empresaId: number,
    mes: string,
    empleadoIds: number[],
    reglas: Partial<ReglasSancion>,
    escalaAtrasos: ReglasSancion['escalaAtrasos'],
  ): Promise<Map<number, string[]>> {
    const [anio, numero] = mes.split('-').map(Number) as [number, number];
    const salida = new Map<number, string[]>();
    for (let m = 1; m < numero; m++) {
      const otro = `${anio}-${String(m).padStart(2, '0')}`;
      const k = `${empresaId}|${otro}`;
      const previo = this.atrasosPorMes.get(k);
      const vigente = previo && Date.now() - previo.cuando <= 30 * 60_000 ? previo : null;
      const minutos = vigente?.minutos ?? new Map<number, number>();
      const faltan = empleadoIds.filter((id) => !minutos.has(id));
      if (faltan.length) {
        const reporte = await this.reportes.construir(empresaId, `${otro}-01`, new Date(Date.UTC(anio, m, 0)).toISOString().slice(0, 10), { empleadoIds: faltan });
        for (const e of reporte) {
          const dias: DiaParaSancion[] = e.dias
            .filter((d) => !d.exento)
            .map((d) => {
              const entrada = d.asignaciones.find((a) => a.rol === 'entrada_jornada');
              return {
                fecha: d.fecha,
                laborable: d.laborable,
                feriado: !!d.feriadoNombre,
                justificado: d.permiso,
                nMarcas: d.nMarcas,
                retrasoMin: d.retrasoMin,
                tardeMin: entrada?.marca ? Math.max(0, minutosDeHora(entrada.marca) - minutosDeHora(entrada.esperado)) : null,
            // La tolerancia de un dia que puso RR.HH. tambien corre el medio dia (ADR-134).
            ...(d.tolerancia ? { toleranciaDiaMin: d.tolerancia.minutos } : {}),
              };
            });
          minutos.set(e.empleadoId, sancionesDelMes(dias, reglas).minutosAtraso);
        }
        for (const id of faltan) if (!minutos.has(id)) minutos.set(id, 0);
      }
      this.atrasosPorMes.set(k, { cuando: vigente?.cuando ?? Date.now(), minutos });
      for (const id of empleadoIds) if (llegaAlUltimoTramo(minutos.get(id) ?? 0, escalaAtrasos)) salida.set(id, [...(salida.get(id) ?? []), otro]);
    }
    return salida;
  }

  /**
   * «Descontar» o «No descontar» una alerta (omision de marca o reincidencia) de quien no esta en
   * el ERP (2026-11-18). Con el ERP lo resuelve RR.HH. alla. Descontar guarda los dias del reglamento.
   */
  async decidirAlerta(u: UsuarioSesion, mes: string, empleadoId: number, tipo: 'omisiones' | 'reincidencia', descontar: boolean) {
    this.exigir(u);
    const datos = await this.calcular(u.empresaId, mes, false);
    const p = datos.personas.find((x) => x.empleadoId === empleadoId);
    if (!p) throw new NotFoundException('Empleado no encontrado');
    const a = p[tipo];
    if (a.resuelveElErp) throw new BadRequestException('Con el ERP, RR.HH. la resuelve en el ERP (Nómina › Descuentos del mes)');
    if (!a.escalon) throw new BadRequestException('No llega a ningún tramo del reglamento');
    if (descontar && a.escalon.destitucion) throw new BadRequestException(`Es causal de destitución (${a.escalon.articulo ?? 'Art. 47'}): va por proceso interno, no como descuento`);
    const clave = `${empleadoId}:${mes}:${tipo}:`;
    if (descontar) {
      await this.prisma.client.descuentoMes.upsert({
        where: { empresaId_clave: { empresaId: u.empresaId, clave } },
        create: { empresaId: u.empresaId, empleadoId, mes, concepto: tipo, clave, diasCalculados: a.escalon.dias, diasAjuste: a.escalon.dias, motivoAjuste: a.escalon.articulo, actualizadoPorId: u.id },
        update: { diasCalculados: a.escalon.dias, diasAjuste: a.escalon.dias, motivoAjuste: a.escalon.articulo, actualizadoPorId: u.id },
      });
    } else {
      await this.prisma.client.descuentoMes.deleteMany({ where: { empresaId: u.empresaId, clave } });
    }
    await this.auditar(u, 'descuentos.alerta', String(empleadoId), { mes, tipo, descontar, dias: descontar ? a.escalon.dias : 0, cuentan: a.cuentan });
    return { ok: true };
  }

  /** RRHH cambia los dias de sancion de una persona (una ausencia en el puesto, una justificacion). */
  async ajustar(u: UsuarioSesion, mes: string, empleadoId: number, input: AjusteDescuento) {
    this.exigir(u);
    await this.periodo(u.empresaId, mes);
    const e = await this.prisma.client.empleado.findFirst({ where: { id: empleadoId, empresaId: u.empresaId }, select: { id: true } });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    // Con el ERP la sancion se ajusta alla: la app manda lo calculado (2026-11-17, decision del usuario).
    if (
      (await erpActivo(this.prisma, u.empresaId)) &&
      (await this.prisma.client.erpVinculo.count({ where: { empresaId: u.empresaId, empleadoId, erpEmpleado: { not: null } } }))
    ) {
      throw new BadRequestException(
        'Con el ERP, la sanción se ajusta en el ERP (RR.HH. › Nómina › Descuentos del mes): la app manda lo calculado',
      );
    }
    for (const c of ['atrasos', 'inasistencias'] as Sancion[]) {
      const valor = c === 'atrasos' ? input.diasAtrasos : input.diasInasistencias;
      if (valor === undefined) continue;
      const clave = `${empleadoId}:${mes}:${c}:`;
      await this.prisma.client.descuentoMes.upsert({
        where: { empresaId_clave: { empresaId: u.empresaId, clave } },
        create: { empresaId: u.empresaId, empleadoId, mes, concepto: c, clave, diasAjuste: valor, motivoAjuste: input.motivo.trim(), actualizadoPorId: u.id },
        update: { diasAjuste: valor, motivoAjuste: input.motivo.trim(), actualizadoPorId: u.id },
      });
    }
    await this.auditar(u, 'descuentos.ajustar', String(empleadoId), { mes, ...input });
    return { ok: true };
  }

  /**
   * Manda el mes a la planilla del ERP. Los atrasos y las inasistencias, a un ERP que los
   * acuerda, van como propuesta (ADR-112, `mandarPropuesta`); a uno que no, como antes: un
   * Salario Adicional por persona y
   * concepto (atrasos, inasistencias). Y uno por cada adelanto pagado sin
   * descontar, ligado al Avance del Empleado. Lo que ya se mando igual no se
   * repite; si cambiaron los dias, se anula y se manda de nuevo. Las horas
   * extra aprobadas (ADR-070) van aparte, como las horas del mes de cada
   * persona (contrato E6): el ERP las paga con su formula y cada envio
   * reemplaza el mes.
   */
  async mandar(u: UsuarioSesion, mes: string) {
    this.exigir(u);
    if (!(await erpActivo(this.prisma, u.empresaId))) throw new BadRequestException('La integración con el ERP está apagada');
    const compania = (await leerAjusteErp(this.prisma, u.empresaId)).compania || config.erp.compania;
    if (!compania) throw new BadRequestException('Falta elegir la compañía del ERP');
    const datos = await this.calcular(u.empresaId, mes, false);
    if (datos.sinLeer.length) {
      throw new BadRequestException(`No se pudo leer del ERP ${datos.sinLeer.join(' ni ')}: no se manda nada hasta poder leerlo. Prueba de nuevo en un momento.`);
    }
    const fechaPlanilla = datos.ultimo;
    const [anio, mesNumero] = mes.split('-').map(Number) as [number, number];
    // El valor del dia de cada boleta del mes (ADR-068); null con un ERP que no lo da.
    const valores = await this.valoresDelDia(mes);
    const r: ResultadoMandar = { mandados: 0, horas: 0, horasSinGoce: 0, iguales: 0, anulados: 0, errores: [] };
    // Las horas extra aprobadas del mes, por persona, con su detalle por dia (ADR-070).
    const horasDelMes = await this.horasExtra.aprobadasDelMes(u.empresaId, mes);
    // La planilla del ERP rechaza a quien pase de este tope en el mes (ADR-117): se frena aca, con el motivo.
    const topeHorasMes = await this.horasExtra.maxHorasMes(u.empresaId, fechaPlanilla);
    // Un ERP sin la parte de horas extra (o de horas sin goce): se avisa por persona y no se insiste.
    let erpSinHoras = false;
    let erpSinHorasSinGoce = false;
    // Atrasos e inasistencias (ADR-112): si el ERP los acuerda (su contrato E8), van como propuesta y el
    // Additional Salary lo hace el ERP. Solo "no tiene el metodo" vuelve a lo de antes: un error de red o
    // de permiso corta aca, porque volver al Additional Salary con un ERP que ya acuerda cobraria dos veces.
    const conAcuerdo = datos.personas.some((p) => p.erpEmpleado) && (await this.erp.mandarSanciones(anio, mesNumero, {})) !== null;
    // Un anticipo cuyo estado de cuenta no cuadra con el ERP no se descuenta hasta revisarlo (ADR-068).
    const sinCuadrar = await this.adelantosErp.sinCuadrar(datos.personas.flatMap((p) => p.adelantos.map((a) => a.id)));

    for (const p of datos.personas) {
      if (!p.erpEmpleado) continue;
      // A una boleta confirmada ya no entra nada: lo que falte va en la del mes siguiente.
      const cerrada = p.boleta?.confirmada ? p.boleta.nombre : null;
      const bloquear = (concepto: string) => {
        r.errores.push({ nombre: p.nombre, concepto, error: `La boleta de ${mes} ya está confirmada en el ERP (${cerrada}): no se le puede sumar ni quitar nada` });
      };
      let base: BaseDelDia | null = null;
      if (conAcuerdo) await this.mandarPropuesta(u, p, mes, cerrada, r, datos.reglasErp ? reglasSancionDeErp(datos.reglasErp) : {});
      else for (const c of ['atrasos', 'inasistencias'] as Sancion[]) {
        const dias = p[c].final;
        const clave = `${p.empleadoId}:${mes}:${c}:`;
        const previa = await this.prisma.client.descuentoMes.findUnique({ where: { empresaId_clave: { empresaId: u.empresaId, clave } } });
        const vigente = previa?.erpDocumento && previa.estado === 'enviado' ? previa.erpDocumento : null;
        if (vigente && Number(previa!.enviado) === dias) {
          r.iguales++;
          // Si antes no se pudo cambiar y ahora volvio a lo mandado, ya no hay nada pendiente.
          if (previa!.ultimoError) await this.guardar(u, p.empleadoId, mes, c, clave, { ultimoError: null });
          continue;
        }
        if (!dias && !vigente) continue;
        if (cerrada) {
          bloquear(c);
          continue;
        }
        if (vigente) {
          // Si no se puede anular, el anterior sigue valiendo: queda "enviado", con la nota.
          try {
            await this.erp.anular('Additional Salary', vigente, p.erpEmpleado);
            r.anulados++;
          } catch (e) {
            const error = `No se pudo cambiar ${vigente}: ${mensajeDeMandar(e as Error)}`;
            r.errores.push({ nombre: p.nombre, concepto: c, error });
            await this.guardar(u, p.empleadoId, mes, c, clave, { diasCalculados: p[c].calculados, ultimoError: error.slice(0, 500) });
            continue;
          }
        }
        try {
          let documento: string | null = null;
          if (dias > 0) {
            base ??= await this.baseDelDia(p.erpEmpleado, valores);
            if (!base.sueldo) {
              throw new ErrorDelErp(
                valores ? 'El ERP no le da valor del día este mes: no trabajó ningún día, o en el ERP le falta el haber básico, la fecha de ingreso o un dato de la planilla (como el salario mínimo del año)' : 'No tiene sueldo cargado en el ERP',
                null,
                true,
              );
            }
            documento = await this.erp.crear('Additional Salary', {
              employee: p.erpEmpleado,
              company: compania,
              salary_component: COMPONENTES_DESCUENTO[c],
              amount: base.monto(dias),
              payroll_date: fechaPlanilla,
              overwrite_salary_structure_amount: 1,
              docstatus: 1,
            });
            r.mandados++;
          }
          await this.guardar(u, p.empleadoId, mes, c, clave, {
            diasCalculados: p[c].calculados,
            enviado: dias,
            erpDocumento: documento,
            estado: documento ? 'enviado' : 'anulado',
            ultimoError: null,
            enviadoEn: new Date(),
          });
        } catch (e) {
          const error = mensajeDeMandar(e as Error);
          r.errores.push({ nombre: p.nombre, concepto: c, error });
          // El anterior (si habia) ya se anulo: no queda nada vigente en el ERP.
          await this.guardar(u, p.empleadoId, mes, c, clave, { diasCalculados: p[c].calculados, erpDocumento: null, estado: 'error', ultimoError: error.slice(0, 500) });
        }
      }
      for (const a of p.adelantos) {
        if (a.envio?.estado === 'enviado') {
          r.iguales++;
          continue;
        }
        const clave = `${p.empleadoId}:${mes}:adelanto:${a.id}`;
        const concepto = a.cuotas > 1 ? 'prestamo' : 'adelanto';
        if (cerrada) {
          bloquear(concepto);
          continue;
        }
        if (sinCuadrar.has(a.id)) {
          const error = 'Su estado de cuenta no cuadra con el ERP: revísalo en la solicitud antes de descontar';
          r.errores.push({ nombre: p.nombre, concepto, error });
          await this.guardar(u, p.empleadoId, mes, 'adelanto', clave, { adelantoId: a.id, estado: 'error', ultimoError: error });
          continue;
        }
        try {
          const documento = await this.erp.crear('Additional Salary', {
            employee: p.erpEmpleado,
            company: compania,
            salary_component: COMPONENTES_DESCUENTO[concepto],
            amount: a.pendiente,
            payroll_date: fechaPlanilla,
            overwrite_salary_structure_amount: 1,
            ref_doctype: 'Employee Advance',
            ref_docname: a.documentoErp,
            docstatus: 1,
          });
          r.mandados++;
          await this.guardar(u, p.empleadoId, mes, 'adelanto', clave, { adelantoId: a.id, enviado: a.pendiente, erpDocumento: documento, estado: 'enviado', ultimoError: null, enviadoEn: new Date() });
          // Al estado de cuenta (ADR-064): la cuota quedo programada en la planilla del mes.
          await this.adelantosErp.anotar(u.empresaId, a.id, {
            tipo: 'cuota_mandada',
            clave: `mandada:${documento}`,
            fecha: new Date(),
            monto: a.pendiente,
            mes,
            documento,
            detalle: a.cuotas > 1 ? `Cuota ${a.numero} de ${a.cuotas}: mandada a la planilla de ${mesTexto(mes)}` : `Mandada a la planilla de ${mesTexto(mes)}`,
          });
        } catch (e) {
          const error = mensajeDeMandar(e as Error);
          r.errores.push({ nombre: p.nombre, concepto, error });
          await this.guardar(u, p.empleadoId, mes, 'adelanto', clave, { adelantoId: a.id, estado: 'error', ultimoError: error.slice(0, 500) });
        }
      }
      // Horas extra aprobadas (ADR-070): el mes entero de la persona, ponderado como lo paga la boleta.
      const h = horasDelMes.get(p.empleadoId);
      const ponderadas = h?.horasPonderadas ?? 0;
      const claveHoras = `${p.empleadoId}:${mes}:horas_extra:`;
      const previaHoras = await this.prisma.client.descuentoMes.findUnique({ where: { empresaId_clave: { empresaId: u.empresaId, clave: claveHoras } } });
      const mandadas = previaHoras?.estado === 'enviado' ? Number(previaHoras.enviado) : null;
      if (mandadas !== null && mandadas === ponderadas) {
        r.iguales++;
        if (previaHoras!.ultimoError) await this.guardar(u, p.empleadoId, mes, 'horas_extra', claveHoras, { ultimoError: null });
      } else if (ponderadas > 0 || mandadas !== null) {
        // Con la boleta confirmada el ERP no las toma: se pagan en la planilla siguiente, a mano en el ERP.
        const fuera = async () => {
          const error = `La boleta de ${mesTexto(mes)} ya está confirmada en el ERP${cerrada ? ` (${cerrada})` : ''}: estas horas no entraron. Se pagan en la planilla siguiente: cárgalas a mano en el ERP (RR.HH. → Nómina, horas extra)`;
          r.errores.push({ nombre: p.nombre, concepto: 'horas extra', error });
          await this.guardar(u, p.empleadoId, mes, 'horas_extra', claveHoras, { estado: 'fuera', ultimoError: error.slice(0, 500) });
        };
        if (cerrada) await fuera();
        else if (topeHorasMes !== null && Math.max(ponderadas, h?.horasReales ?? 0) > topeHorasMes) {
          const error = `Pasa de las ${topeHorasMes} horas extra por mes que acepta la planilla del ERP (${h?.horasReales ?? 0} h reales, ${ponderadas} h como las paga la boleta): no se mandaron. Revisa lo aprobado del mes`;
          r.errores.push({ nombre: p.nombre, concepto: 'horas extra', error });
          await this.guardar(u, p.empleadoId, mes, 'horas_extra', claveHoras, { ultimoError: error.slice(0, 500) });
        } else if (erpSinHoras) r.errores.push({ nombre: p.nombre, concepto: 'horas extra', error: SIN_HORAS_EN_ERP });
        else {
          try {
            const respuesta = await this.erp.mandarHorasExtra(anio, mesNumero, {
              [p.erpEmpleado]: {
                hours: ponderadas,
                real_hours: h?.horasReales ?? 0,
                lines: (h?.lineas ?? []).map((l) => ({ date: l.fecha, hours: l.horas, kind: l.tipo, factor: l.factor, reason: l.motivo, origin: l.origen })),
              },
            });
            if (!respuesta) {
              erpSinHoras = true;
              throw new ErrorDelErp(SIN_HORAS_EN_ERP, null, true);
            }
            if (respuesta[p.erpEmpleado] === 'boleta_confirmada') await fuera();
            else {
              if (ponderadas > 0) {
                r.mandados++;
                r.horas++;
              } else r.anulados++;
              // El ERP las guardo igual; sin haber basico o fecha de ingreso, la boleta no puede calcular el monto.
              const aviso =
                respuesta[p.erpEmpleado] === 'sin_estructura'
                  ? 'En el ERP le falta el haber básico o la fecha de ingreso: la boleta no puede calcular el monto hasta cargarlos'
                  : null;
              if (aviso) r.errores.push({ nombre: p.nombre, concepto: 'horas extra', error: aviso });
              await this.guardar(u, p.empleadoId, mes, 'horas_extra', claveHoras, {
                enviado: ponderadas,
                // El registro del ERP se llama como la persona y el mes ('HR-EMP-00016-2026-10').
                erpDocumento: ponderadas > 0 ? `${p.erpEmpleado}-${mes}` : null,
                estado: ponderadas > 0 ? 'enviado' : 'anulado',
                ultimoError: aviso,
                enviadoEn: new Date(),
              });
            }
          } catch (e) {
            const error = mensajeDeMandar(e as Error);
            r.errores.push({ nombre: p.nombre, concepto: 'horas extra', error });
            await this.guardar(u, p.empleadoId, mes, 'horas_extra', claveHoras, { estado: 'error', ultimoError: error.slice(0, 500) });
          }
        }
      }
      // Permisos sin goce por horas (ADR-096, contrato E7): el mes entero de la persona, una linea
      // por permiso; la boleta cruza las horas con los dias sin goce y descuenta el basico.
      // Las con goce van en el mismo envio con `paid: true`: el ERP las registra y no las descuenta.
      const lineas = p.lineasHorasSinGoce;
      const conGoce = p.lineasHorasConGoce;
      const claveSinGoce = `${p.empleadoId}:${mes}:horas_sin_goce:`;
      const huella = JSON.stringify([
        ...lineas.map((l) => [l.permisoId, l.fecha, l.desde, l.hasta, l.horas]),
        ...conGoce.map((l) => [l.permisoId, l.fecha, l.desde, l.hasta, l.horas, 'con goce']),
      ]);
      const hayLineas = lineas.length > 0 || conGoce.length > 0;
      const previaSinGoce = await this.prisma.client.descuentoMes.findUnique({ where: { empresaId_clave: { empresaId: u.empresaId, clave: claveSinGoce } } });
      const mandadaSinGoce = previaSinGoce?.estado === 'enviado' ? (previaSinGoce.huella ?? '') : null;
      if (mandadaSinGoce !== null && mandadaSinGoce === huella) {
        r.iguales++;
        if (previaSinGoce!.ultimoError) await this.guardar(u, p.empleadoId, mes, 'horas_sin_goce', claveSinGoce, { ultimoError: null });
      } else if (hayLineas || mandadaSinGoce !== null) {
        const total = Math.round(lineas.reduce((t, l) => t + l.horas, 0) * 100) / 100;
        // Con la boleta confirmada el ERP no las toma: se descuentan a mano en la planilla siguiente.
        const fuera = async () => {
          const error = `La boleta de ${mesTexto(mes)} ya está confirmada en el ERP${cerrada ? ` (${cerrada})` : ''}: estas horas sin goce no entraron. Descuéntalas a mano en la planilla siguiente`;
          r.errores.push({ nombre: p.nombre, concepto: 'horas sin goce', error });
          await this.guardar(u, p.empleadoId, mes, 'horas_sin_goce', claveSinGoce, { estado: 'fuera', ultimoError: error.slice(0, 500) });
        };
        if (cerrada) await fuera();
        else if (erpSinHorasSinGoce) r.errores.push({ nombre: p.nombre, concepto: 'horas sin goce', error: SIN_HORAS_SIN_GOCE_EN_ERP });
        else {
          try {
            const respuesta = await this.erp.mandarHorasSinGoce(anio, mesNumero, {
              [p.erpEmpleado]: {
                hours: total,
                lines: [
                  ...lineas.map((l) => ({
                    date: l.fecha,
                    from: l.desde,
                    to: l.hasta,
                    hours: l.horas,
                    reason: l.motivo.trim().slice(0, 200),
                    permit: String(l.permisoId),
                  })),
                  ...conGoce.map((l) => ({
                    date: l.fecha,
                    from: l.desde,
                    to: l.hasta,
                    hours: l.horas,
                    reason: `${ETIQUETA_TIPO_CON_GOCE[l.tipo] ?? 'Con goce'}: ${l.motivo.trim()}`.slice(0, 200),
                    permit: String(l.permisoId),
                    paid: true,
                  })),
                ],
              },
            });
            if (!respuesta) {
              erpSinHorasSinGoce = true;
              throw new ErrorDelErp(SIN_HORAS_SIN_GOCE_EN_ERP, null, true);
            }
            if (respuesta[p.erpEmpleado] === 'boleta_confirmada') await fuera();
            else {
              if (hayLineas) {
                r.mandados++;
                r.horasSinGoce++;
              } else r.anulados++;
              const aviso =
                respuesta[p.erpEmpleado] === 'sin_estructura'
                  ? 'En el ERP le falta el haber básico o la fecha de ingreso: la boleta no puede descontar las horas hasta cargarlos'
                  : null;
              if (aviso) r.errores.push({ nombre: p.nombre, concepto: 'horas sin goce', error: aviso });
              await this.guardar(u, p.empleadoId, mes, 'horas_sin_goce', claveSinGoce, {
                enviado: total,
                huella,
                estado: hayLineas ? 'enviado' : 'anulado',
                ultimoError: aviso,
                enviadoEn: new Date(),
              });
            }
          } catch (e) {
            const error = mensajeDeMandar(e as Error);
            r.errores.push({ nombre: p.nombre, concepto: 'horas sin goce', error });
            await this.guardar(u, p.empleadoId, mes, 'horas_sin_goce', claveSinGoce, { estado: 'error', ultimoError: error.slice(0, 500) });
          }
        }
      }
    }
    await this.auditar(u, 'descuentos.mandar', mes, {
      mandados: r.mandados,
      horas: r.horas,
      horasSinGoce: r.horasSinGoce,
      iguales: r.iguales,
      anulados: r.anulados,
      errores: r.errores.length,
    });
    this.log.log(
      `Descuentos de ${mes}: ${r.mandados} al ERP (${r.horas} de horas extra, ${r.horasSinGoce} de horas sin goce), ${r.iguales} iguales, ${r.anulados} anulados, ${r.errores.length} con error`,
    );
    return r;
  }

  /**
   * Los atrasos y las inasistencias de una persona como propuesta (ADR-112): RR.HH. los acuerda
   * en el ERP (Nomina -> Descuentos del mes) y el ERP hace el Additional Salary. Cada envio
   * reemplaza el mes; lo igual no se repite. Lo que la app mando antes como Additional Salary
   * (DEATR/DEINA) se anula primero: el ERP no lo toca y se cobraria dos veces. Con la boleta
   * confirmada no se toca nada.
   */
  private async mandarPropuesta(
    u: UsuarioSesion,
    p: Awaited<ReturnType<DescuentosService['calcular']>>['personas'][number],
    mes: string,
    cerrada: string | null,
    r: ResultadoMandar,
    reglas: Partial<ReglasSancion> = {},
  ): Promise<void> {
    const erpEmpleado = p.erpEmpleado!;
    const [anio, mesNumero] = mes.split('-').map(Number) as [number, number];
    const propuesta = propuestaSanciones(p.sancion, { atrasos: p.atrasos.final, inasistencias: p.inasistencias.final }, p.motivoAjuste, reglas);
    const huella = `E8:${JSON.stringify(propuesta)}`;
    const conceptos = ['atrasos', 'inasistencias'] as Sancion[];
    const clave = (c: Sancion) => `${p.empleadoId}:${mes}:${c}:`;
    const previas = await this.prisma.client.descuentoMes.findMany({
      where: { empresaId: u.empresaId, clave: { in: conceptos.map(clave) } },
    });
    const viejos = previas.filter((f) => f.estado === 'enviado' && f.erpDocumento);
    const yaPropuesto = previas.some((f) => f.huella?.startsWith('E8:'));
    const concepto = 'atrasos e inasistencias';
    if (!viejos.length && previas.length === conceptos.length && previas.every((f) => f.huella === huella && f.estado !== 'error')) {
      r.iguales++;
      for (const f of previas) if (f.ultimoError) await this.guardar(u, p.empleadoId, mes, f.concepto, f.clave, { ultimoError: null });
      return;
    }
    if (!viejos.length && !yaPropuesto && propuesta.late_days === 0 && propuesta.absence_days === 0) return;
    const guardarAmbos = async (datos: Parameters<DescuentosService['guardar']>[5] | ((c: Sancion) => Parameters<DescuentosService['guardar']>[5])) => {
      for (const c of conceptos) await this.guardar(u, p.empleadoId, mes, c, clave(c), typeof datos === 'function' ? datos(c) : datos);
    };
    // Un mes con la boleta confirmada queda cerrado: sus atrasos e inasistencias no se cobran
    // (decision del usuario del 2026-11-18). Se anotan asi para que no queden pendientes.
    if (cerrada) {
      const error = `La boleta de ${mesTexto(mes)} ya está confirmada en el ERP (${cerrada}): estos atrasos e inasistencias no se cobran`;
      r.errores.push({ nombre: p.nombre, concepto, error });
      await guardarAmbos((c) => ({ diasCalculados: p[c].calculados, estado: 'fuera', ultimoError: error.slice(0, 500) }));
      return;
    }
    // Primero lo de antes: si no se puede anular, no se manda la propuesta (serian dos cobros).
    for (const f of viejos) {
      try {
        await this.erp.anular('Additional Salary', f.erpDocumento!, erpEmpleado);
        r.anulados++;
        await this.guardar(u, p.empleadoId, mes, f.concepto, f.clave, { erpDocumento: null, estado: 'anulado' });
      } catch (e) {
        const error = `No se pudo anular ${f.erpDocumento}, mandado antes de los acuerdos: ${mensajeDeMandar(e as Error)}`;
        r.errores.push({ nombre: p.nombre, concepto, error });
        await this.guardar(u, p.empleadoId, mes, f.concepto, f.clave, { ultimoError: error.slice(0, 500) });
        return;
      }
    }
    try {
      const respuesta = await this.erp.mandarSanciones(anio, mesNumero, { [erpEmpleado]: propuesta });
      if (!respuesta) throw new ErrorDelErp('El ERP dejó de recibir los descuentos para acordar: no se mandó', null, true);
      if (respuesta[erpEmpleado] === 'boleta_confirmada') {
        const error = `La boleta de ${mesTexto(mes)} ya está confirmada en el ERP: estos atrasos e inasistencias no se cobran`;
        r.errores.push({ nombre: p.nombre, concepto, error });
        await guardarAmbos({ estado: 'fuera', ultimoError: error.slice(0, 500) });
        return;
      }
      // El ERP lo guardo igual; sin haber basico o fecha de ingreso, la boleta no puede calcular el monto.
      const aviso =
        respuesta[erpEmpleado] === 'sin_estructura' ? 'En el ERP le falta el haber básico o la fecha de ingreso: la boleta no puede calcular el monto hasta cargarlos' : null;
      if (aviso) r.errores.push({ nombre: p.nombre, concepto, error: aviso });
      const dias = (c: Sancion) => p[c].final;
      for (const c of conceptos) if (dias(c) > 0) r.mandados++;
      if (!dias('atrasos') && !dias('inasistencias')) r.anulados++;
      await guardarAmbos((c) => ({
        diasCalculados: p[c].calculados,
        enviado: dias(c),
        huella,
        erpDocumento: null,
        estado: dias(c) > 0 ? 'enviado' : 'anulado',
        ultimoError: aviso,
        enviadoEn: new Date(),
      }));
    } catch (e) {
      const error = mensajeDeMandar(e as Error);
      r.errores.push({ nombre: p.nombre, concepto, error });
      await guardarAmbos((c) => ({ diasCalculados: p[c].calculados, estado: 'error', ultimoError: error.slice(0, 500) }));
    }
  }

  /**
   * Lo que no se esta cobrando en un mes (ADR-064):
   * - 'sin_mandar': un anticipo o prestamo pagado cuya cuota del mes no se mando, y la boleta todavia no se confirmo;
   * - 'fuera': la boleta del mes ya se confirmo sin la cuota (no se mando, o se mando y no entro).
   * Lo que no se mando pasa solo al mes siguiente; lo mandado que quedo fuera hay que anularlo en el ERP.
   */
  async avisos(empresaId: number, datos: Awaited<ReturnType<DescuentosService['calcular']>>): Promise<AvisoCobro[]> {
    const avisos: AvisoCobro[] = [];
    const mandadosConBoleta: Array<{ aviso: AvisoCobro; documento: string }> = [];
    for (const p of datos.personas) {
      if (!p.erpEmpleado) continue;
      for (const a of p.adelantos) {
        const base: AvisoCobro = {
          tipo: 'sin_mandar',
          mes: datos.mes,
          empleadoId: p.empleadoId,
          nombre: p.nombre,
          adelantoId: a.id,
          cuotas: a.cuotas,
          numero: a.numero,
          monto: a.pendiente,
          boleta: p.boleta?.nombre ?? null,
          documento: null,
        };
        const mandado = a.envio?.estado === 'enviado';
        // Un anticipo de una cuota mandado en otro mes ya se esta cobrando alla.
        if (mandado && a.envio?.mes !== datos.mes) continue;
        if (mandado) {
          if (p.boleta?.confirmada && a.envio?.documento) mandadosConBoleta.push({ aviso: { ...base, tipo: 'fuera' }, documento: a.envio.documento });
        } else avisos.push(p.boleta?.confirmada ? { ...base, tipo: 'fuera' } : base);
      }
    }
    if (mandadosConBoleta.length) {
      try {
        const enBoleta = await this.erp.adicionalesEnBoleta(mandadosConBoleta.map((m) => m.documento));
        for (const m of mandadosConBoleta) if (!enBoleta.has(m.documento)) avisos.push({ ...m.aviso, documento: m.documento });
      } catch (e) {
        this.log.warn(`No se pudo revisar las boletas de ${datos.mes}: ${(e as Error).message}`);
      }
    }
    return avisos;
  }

  /**
   * Lo mandado que quedo fuera de una boleta confirmada deja de contar como
   * cobrado (asi la cuota vuelve al mes siguiente) y queda en el estado de cuenta.
   */
  async registrarFuera(empresaId: number, avisos: AvisoCobro[]): Promise<void> {
    for (const a of avisos.filter((x) => x.tipo === 'fuera' && x.documento)) {
      await this.prisma.client.descuentoMes.updateMany({
        where: { empresaId, concepto: 'adelanto', adelantoId: a.adelantoId, mes: a.mes, erpDocumento: a.documento, estado: 'enviado' },
        data: { estado: 'fuera', ultimoError: `La boleta ${a.boleta ?? ''} se confirmó sin este descuento: hay que anular ${a.documento} en el ERP` },
      });
      await this.adelantosErp.anotar(empresaId, a.adelantoId, {
        tipo: 'cuota_fuera',
        clave: `fuera:${a.documento}`,
        fecha: new Date(),
        monto: a.monto,
        mes: a.mes,
        documento: a.documento,
        detalle: `Quedó fuera de la boleta de ${mesTexto(a.mes)}: va en la planilla siguiente`,
      });
    }
  }

  /** El valor del dia de cada boleta del mes, del ERP (ADR-068); null si ese ERP no lo da. */
  private valoresDelDia(mes: string): Promise<Map<string, ValorDiaErp> | null> {
    const [a, m] = mes.split('-').map(Number) as [number, number];
    return this.erp.valoresDelDia(a, m);
  }

  /**
   * Con que se calcula el monto de un dia de sancion: el haber basico del mes / 30,
   * sin el bono de antiguedad (ADR-111, decision del usuario del 11/11), como los
   * memorandums (DESAN) y las omisiones (DEOMI) del ERP: basico x dias / 30,
   * redondeado al final. El basico sale de la boleta (`integration_day_values`); un
   * ERP sin ese metodo: el de la ficha. Sueldo 0 si no tiene boleta o sueldo.
   */
  private async baseDelDia(erpEmpleado: string, valores: Map<string, ValorDiaErp> | null): Promise<BaseDelDia> {
    if (valores) {
      const v = valores.get(erpEmpleado);
      return { sueldo: v ? v.basic : 0, monto: (dias) => (v ? montoPorDias(dias, v.basic) : 0) };
    }
    const fila = await this.erp.planillaDe(erpEmpleado);
    const sueldo = fila ? planillaDesdeErp(fila).salarioBasico : 0;
    return { sueldo, monto: (dias) => montoPorDias(dias, sueldo) };
  }

  private guardar(
    u: UsuarioSesion,
    empleadoId: number,
    mes: string,
    concepto: string,
    clave: string,
    datos: Partial<Pick<DescuentoMes, 'adelantoId' | 'erpDocumento' | 'estado' | 'ultimoError' | 'enviadoEn' | 'huella'>> & { diasCalculados?: number; enviado?: number },
  ) {
    return this.prisma.client.descuentoMes.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave } },
      create: { empresaId: u.empresaId, empleadoId, mes, concepto, clave, actualizadoPorId: u.id, ...datos },
      update: { actualizadoPorId: u.id, ...datos },
    });
  }

  private auditar(u: UsuarioSesion, accion: string, entidadId: string, detalle: Record<string, unknown>) {
    return this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion, entidad: 'descuento_mes', entidadId, despues: JSON.parse(JSON.stringify(detalle)) },
    });
  }
}

/** Lo que deja "Mandar a la planilla". */
interface ResultadoMandar {
  mandados: number;
  horas: number;
  horasSinGoce: number;
  iguales: number;
  anulados: number;
  errores: Array<{ nombre: string; concepto: string; error: string }>;
}

/** El haber basico del mes (ADR-111) y como sale el monto de N dias de sancion. */
interface BaseDelDia {
  sueldo: number;
  monto: (dias: number) => number;
}

/** El ERP solo acepta un Salario Adicional de quien ya tiene asignacion salarial (la crea la planilla del mes al guardarla en Nomina). */
function mensajeDeMandar(e: Error): string {
  if (/no Salary Structure assigned|estructura salarial asignada/i.test(e.message)) {
    return 'Todavía no tiene asignación salarial en el ERP: RR.HH. tiene que guardar la planilla del mes en Nómina y volver a mandar';
  }
  return e.message;
}

/** Un permiso por horas CON goce del mes: viaja con `paid: true`, el ERP lo registra y no lo descuenta. */
interface LineaHorasConGoce {
  permisoId: number;
  tipo: string;
  fecha: string;
  desde: string;
  hasta: string;
  horas: number;
  motivo: string;
}

/** Como se nombra cada tipo con goce en la linea que ve RR.HH. en la Nomina del ERP. */
const ETIQUETA_TIPO_CON_GOCE: Record<string, string> = {
  permiso_goce: 'Permiso con goce',
  licencia_medica: 'Licencia médica',
  vacacion: 'Vacación',
  a_cuenta_vacacion: 'A cuenta de vacación',
  compensacion: 'Compensación',
  cumpleanos: 'Medio día de cumpleaños',
  otro: 'Otro permiso',
};

/** Un permiso sin goce por horas del mes (ADR-096), como linea de la planilla. */
interface LineaHorasSinGoce {
  permisoId: number;
  fecha: string;
  desde: string;
  hasta: string;
  /** Las horas de su horario que cubre, con 2 decimales. */
  horas: number;
  motivo: string;
}

/**
 * Los periodos sin goce del mes y su cuenta en el mes de 30, como la planilla
 * del ERP (ADR-068), y las horas sin goce con los mismos cruces (ADR-096):
 * `horasSinGoce` es lo que descuenta la boleta; las lineas van tal cual al ERP.
 */
function sinGoceDe(
  periodos: Array<{ desde: string; hasta: string; medioDia: boolean; tipo: 'permiso' | 'suspension' }>,
  lineas: LineaHorasSinGoce[],
  mes: string,
  desde: string,
  ultimo: string,
) {
  const total = diasSinGoceMes30(periodos, mes);
  return {
    horasSinGoce: horasSinGoceMes(lineas, periodos, mes),
    lineasHorasSinGoce: lineas,
    sinGoce: periodos.map((p) => ({
      desde: p.desde < desde ? desde : p.desde,
      hasta: p.hasta > ultimo ? ultimo : p.hasta,
      dias: diasSinGoceMes30([p], mes),
      tipo: p.tipo,
    })),
    diasSinGoce: total,
    diasPagados: DIAS_MES_COMERCIAL - total,
  };
}

