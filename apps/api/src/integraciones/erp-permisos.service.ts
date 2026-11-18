import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  diasQueCuentaElErp,
  feriadosDelAnio,
  horaParaErp,
  huellaLicencia,
  licenciaParaErp,
  mismosFeriados,
  nombreListaFeriados,
  TIPOS_LICENCIA_ERP,
  tramosSinAsueto,
  type FeriadoErp,
  type LicenciaErp,
  type TipoLista,
} from '@asistencia/domain';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService } from '../reportes/reportes.service';
import { config } from '../config';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpnextCliente, ErrorDelErp } from './erpnext.cliente';
import { feriadosDeLaEmpresa } from './ajustes-copia';
import { asuetosVigentes } from './asuetos-copia';

const CADA_MS = 5 * 60_000;
const SOLO_LIBRES = 'Todos sus dias son libres o feriados en el ERP: no hace falta licencia';
/** HRMS no deja una licencia sin goce en un periodo con la boleta confirmada (en ingles o en espanol). */
const BOLETA_CONFIRMADA = /Salary already processed|Salario ya procesado/i;
const ESPERAS_MIN = [1, 5, 15, 60];
/** Las que gastan dias de vacacion: un asueto de dia completo dentro de ellas no se gasta (ADR-123). */
const TIPOS_VACACION = new Set(['vacacion', 'a_cuenta_vacacion']);

/** Cada licencia mandada se identifica por su permiso y su parte (ADR-123). */
function claveDe(f: { permisoId: number; parte: number }): string {
  return `${f.permisoId}:${f.parte}`;
}

interface LicenciaDeseada {
  permisoId: number;
  /** 0, o el tramo de una vacacion partida alrededor de un asueto. */
  parte: number;
  empleadoId: number;
  erpEmpleado: string;
  licencia: LicenciaErp;
  huella: string;
}

interface Fila {
  permisoId: number;
  parte: number;
  erpEmpleado: string;
  erpLicencia: string | null;
  huella: string;
  estado: string;
}

/** Lo que la ultima preparacion hizo en el ERP (para la pantalla). */
export interface Preparacion {
  cuando: Date;
  tipos: { listos: string[]; creados: string[]; actualizados: string[] };
  listas: { anios: number[]; creadas: string[]; actualizadas: string[] };
  asignaciones: { creadas: string[]; anuladas: string[] };
  /** Personas del ERP con la lista de lunes a viernes (no trabajan los sabados). */
  lunesViernes: string[];
}

/**
 * Los permisos aprobados al ERP (ADR-051), como Leave Application aprobada.
 * Cada 5 minutos, con la integracion y la opcion prendidas:
 * 1. Prepara el ERP: los 5 tipos de licencia en espanol, las listas de
 *    feriados de cada ano (feriados de la app + dias libres) y a quien le
 *    toca cada una. Solo escribe lo que falta o cambio.
 * 2. Compara los permisos aprobados de las fichas vinculadas con
 *    `erp_permiso`: anula las licencias de permisos que ya no estan
 *    aprobados, se corrigieron o cambiaron de persona; manda las nuevas.
 * Antes de mandar una licencia, anula las asistencias que la app mando en
 * esos dias (el ERP rechaza una licencia sobre un dia con asistencia). Corre
 * con el mismo candado que los dias (fase 3). Una sin goce de un periodo con
 * la boleta ya confirmada queda 'fuera', como en Descuentos: RR.HH. la
 * descuenta a mano en la planilla siguiente.
 */
@Injectable()
export class ErpPermisosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;
  private fallos = 0;
  private usuarioErp: string | null = null;
  private readonly estado: {
    pausaHasta: Date | null;
    ultimoError: string | null;
    ultimaVuelta: Date | null;
    preparacion: Preparacion | null;
  } = { pausaHasta: null, ultimoError: null, ultimaVuelta: null, preparacion: null };

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly asistencia: ErpAsistenciaService,
    private readonly reportes: ReportesService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 120_000);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<void> {
    if (this.enCurso || (this.estado.pausaHasta && this.estado.pausaHasta > new Date())) return;
    this.enCurso = true;
    try {
      const ajustes = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of ajustes) {
        const a = await leerAjusteErp(this.prisma, empresaId);
        if (!a.activa || !a.permisos) continue;
        const compania = a.compania || config.erp.compania;
        if (!compania) continue;
        await this.asistencia.enExclusiva(() => this.sincronizar(empresaId, compania));
      }
      this.fallos = 0;
      this.estado.pausaHasta = null;
      this.estado.ultimoError = null;
    } catch (e) {
      this.fallos++;
      const espera = ESPERAS_MIN[Math.min(this.fallos, ESPERAS_MIN.length) - 1]!;
      this.estado.pausaHasta = new Date(Date.now() + espera * 60_000);
      this.estado.ultimoError = (e as Error).message.slice(0, 300);
      this.log.warn(`Permisos al ERP en pausa ${espera} min: ${(e as Error).message}`);
    } finally {
      this.estado.ultimaVuelta = new Date();
      this.enCurso = false;
    }
  }

  private async sincronizar(empresaId: number, compania: string): Promise<void> {
    this.estado.preparacion = await this.preparar(empresaId, compania);
    this.usuarioErp ??= await this.erp.usuarioConectado();
    const { anular, crear } = await this.planificar(empresaId);
    if (!anular.length && !crear.length) return;

    const noSeAnularon = new Set<number>();
    for (const f of anular) {
      if (f.erpLicencia) {
        try {
          await this.erp.anular('Leave Application', f.erpLicencia, f.erpEmpleado);
        } catch (e) {
          if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
          await this.prisma.client.erpPermiso.update({
            where: { permisoId_parte: { permisoId: f.permisoId, parte: f.parte } },
            data: { estado: 'no_se_anula', ultimoError: limpiar(e.message) },
          });
          noSeAnularon.add(f.permisoId);
          continue;
        }
      }
      await this.prisma.client.erpPermiso.delete({ where: { permisoId_parte: { permisoId: f.permisoId, parte: f.parte } } });
    }

    // Para saber si un permiso cae entero en dias libres o feriados (el ERP lo rechazaria).
    const feriados = (await feriadosDeLaEmpresa(this.prisma, empresaId, {}, { soloDeTodos: true })).map((f) => ({
      fecha: f.fecha.toISOString().slice(0, 10),
      nombre: f.nombre,
    }));
    const lunesViernes = new Set(this.estado.preparacion?.lunesViernes ?? []);
    let mandadas = 0;
    for (const d of crear) {
      if (noSeAnularon.has(d.permisoId)) continue;
      const lista: TipoLista = lunesViernes.has(d.erpEmpleado) ? 'lunes_viernes' : 'lunes_sabado';
      if (diasQueCuentaElErp(d.licencia.from_date, d.licencia.to_date, lista, feriados) === 0) {
        await this.prisma.client.erpPermiso.upsert({
          where: { permisoId_parte: { permisoId: d.permisoId, parte: d.parte } },
          create: this.fila(empresaId, d, { erpLicencia: null, estado: 'omitido', ultimoError: SOLO_LIBRES }),
          update: this.fila(empresaId, d, { erpLicencia: null, estado: 'omitido', ultimoError: SOLO_LIBRES }),
        });
        continue;
      }
      await this.crearUna(empresaId, compania, d);
      mandadas++;
    }
    this.log.log(`Permisos al ERP: ${mandadas} licencias mandadas, ${anular.length} anuladas`);
  }

  /**
   * Los permisos aprobados de fichas vinculadas contra lo que ya se mando.
   * `propuestas`: planifica contra esas filas en lugar de las guardadas (realinear, en seco).
   */
  async planificar(empresaId: number, propuestas?: Fila[]) {
    const [permisos, vinculos, filasDb, empresa, asuetos] = await Promise.all([
      this.prisma.client.permiso.findMany({
        // Un permiso aprobado siempre esta calificado (ADR-063); por las dudas, uno sin calificar no viaja.
        // Uno por horas tampoco: el ERP no tiene licencias por horas. Si es sin goce, sus horas van
        // con la planilla (contrato E7, ADR-096); si se corrige a horas, su licencia se anula.
        where: { empresaId, estado: 'aprobado', tipo: { not: 'permiso' }, horaDesde: null },
        select: {
          id: true,
          empleadoId: true,
          tipo: true,
          fechaDesde: true,
          fechaHasta: true,
          medioDia: true,
          motivo: true,
          aprobadoRrhhEn: true,
          creado: true,
          documento: true,
          documentoDetalle: true,
          colectiva: { select: { comunicado: true } },
        },
      }),
      this.prisma.client.erpVinculo.findMany({ where: { empresaId, erpEmpleado: { not: null } }, select: { empleadoId: true, erpEmpleado: true } }),
      this.prisma.client.erpPermiso.findMany({
        where: { empresaId },
        select: { permisoId: true, parte: true, erpEmpleado: true, erpLicencia: true, huella: true, estado: true },
      }),
      this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } }),
      asuetosVigentes(this.prisma, empresaId),
    ]);
    const zona = empresa?.timezone ?? 'America/La_Paz';
    const personaDe = new Map(vinculos.map((v) => [v.empleadoId, v.erpEmpleado!]));
    const deseados = new Map<string, LicenciaDeseada>();
    // HRMS solo salta los feriados de la empresa: una vacacion que cruza un asueto de dia completo
    // de esa persona se manda partida alrededor de el, y si todo es asueto no va (ADR-123).
    const partirVacaciones = asuetos?.reglas.asuetoConservaVacacion === true;
    for (const p of permisos) {
      const erpEmpleado = personaDe.get(p.empleadoId);
      if (!erpEmpleado) continue;
      const desde = p.fechaDesde.toISOString().slice(0, 10);
      const hasta = p.fechaHasta.toISOString().slice(0, 10);
      const tramos =
        partirVacaciones && TIPOS_VACACION.has(p.tipo)
          ? tramosSinAsueto(desde, hasta, (f) => asuetos!.de(erpEmpleado, f)?.diaCompleto === true)
          : [{ desde, hasta }];
      tramos.forEach((t, parte) => {
        const licencia = licenciaParaErp({
          id: p.id,
          tipo: p.tipo,
          fechaDesde: t.desde,
          fechaHasta: t.hasta,
          medioDia: p.medioDia,
          motivo: p.motivo,
          aprobado: horaParaErp(p.aprobadoRrhhEn ?? p.creado, zona).slice(0, 10),
          documento: documentoDe(p),
        });
        const d: LicenciaDeseada = { permisoId: p.id, parte, empleadoId: p.empleadoId, erpEmpleado, licencia, huella: huellaLicencia(licencia) };
        deseados.set(claveDe(d), d);
      });
    }
    const filas: Fila[] = propuestas ?? filasDb;
    const conFila = new Set(filas.map(claveDe));
    const anular: Fila[] = [];
    const crear: LicenciaDeseada[] = [];
    let porCambiar = 0;
    for (const f of filas) {
      if (f.estado === 'no_se_anula') continue;
      const d = deseados.get(claveDe(f));
      if (!d) anular.push(f);
      else if (d.huella !== f.huella || d.erpEmpleado !== f.erpEmpleado) {
        // Se corrigio o cambio de persona: se anula lo que hay y se manda de nuevo.
        anular.push(f);
        crear.push(d);
        porCambiar++;
      }
    }
    for (const [id, d] of deseados) if (!conFila.has(id)) crear.push(d);
    return {
      anular,
      crear,
      deseados,
      plan: {
        aprobados: new Set([...deseados.values()].map((d) => d.permisoId)).size,
        porMandar: crear.length - porCambiar,
        porCambiar,
        porAnular: anular.length - porCambiar,
      },
    };
  }

  /**
   * Realinear con el ERP (ADR-121). Cada permiso aprobado de la app se empareja con la
   * licencia que esa persona tiene en el ERP en esas mismas fechas (el ERP no admite dos
   * superpuestas), sin importar el nombre anotado. Solo se toman las que creo la app. Las
   * que no estan se mandan; las que difieren en tipo o medio dia se reemplazan. Con
   * `aplicar` en falso solo lee y devuelve lo que cambiaria.
   */
  async realinear(empresaId: number, aplicar: boolean) {
    return this.asistencia.enExclusiva(async () => {
      const usuario = (this.usuarioErp ??= await this.erp.usuarioConectado());
      const [{ deseados }, enErp, actuales] = await Promise.all([
        this.planificar(empresaId),
        this.erp.todos<{
          name: string;
          employee: string;
          leave_type: string;
          from_date: string;
          to_date: string;
          half_day: number;
          half_day_date: string | null;
          owner: string;
        }>('Leave Application', ['name', 'employee', 'leave_type', 'from_date', 'to_date', 'half_day', 'half_day_date', 'owner'], [['docstatus', '=', 1]]),
        this.prisma.client.erpPermiso.findMany({ where: { empresaId } }),
      ]);
      const clave = (empleado: string, desde: string, hasta: string) => `${empleado}|${desde}|${hasta}`;
      const delErp = new Map(enErp.filter((x) => x.owner === usuario).map((x) => [clave(x.employee, x.from_date, x.to_date), x]));
      const actualDe = new Map(actuales.map((f) => [claveDe(f), f]));
      const propuestas: Fila[] = [];
      const tipoEnErp = new Map<string, string>();
      let otroDocumento = 0;
      for (const d of deseados.values()) {
        const doc = delErp.get(clave(d.erpEmpleado, d.licencia.from_date, d.licencia.to_date));
        const actual = actualDe.get(claveDe(d));
        if (doc) {
          const l: LicenciaErp = { ...d.licencia, leave_type: doc.leave_type, half_day: doc.half_day ? 1 : 0 };
          if (doc.half_day && doc.half_day_date) l.half_day_date = doc.half_day_date;
          else delete l.half_day_date;
          propuestas.push({ permisoId: d.permisoId, parte: d.parte, erpEmpleado: d.erpEmpleado, erpLicencia: doc.name, huella: huellaLicencia(l), estado: 'enviada' });
          tipoEnErp.set(claveDe(d), `${doc.leave_type}${doc.half_day ? ' (medio día)' : ''}`);
          if (actual?.erpLicencia !== doc.name) otroDocumento++;
        } else if (actual && !actual.erpLicencia && actual.huella === d.huella && actual.erpEmpleado === d.erpEmpleado) {
          // Lo que no depende de un documento se conserva tal cual: todo dias libres, la boleta ya
          // confirmada, o un rechazo del ERP, que queda hasta "Reintentar" como siempre.
          propuestas.push({ permisoId: d.permisoId, parte: d.parte, erpEmpleado: d.erpEmpleado, erpLicencia: null, huella: actual.huella, estado: actual.estado });
        }
      }
      const { anular, crear, plan } = await this.planificar(empresaId, propuestas);
      const seReemplaza = new Set(anular.map(claveDe));
      const cambios = crear.map((d) => ({
        que: seReemplaza.has(claveDe(d)) ? 'reemplazar' : 'mandar',
        permiso: d.permisoId,
        persona: d.erpEmpleado,
        desde: d.licencia.from_date,
        hasta: d.licencia.to_date,
        app: `${d.licencia.leave_type}${d.licencia.half_day ? ' (medio día)' : ''}`,
        erp: tipoEnErp.get(claveDe(d)) ?? null,
      }));
      if (aplicar) {
        await this.prisma.client.$transaction([
          this.prisma.client.erpPermiso.deleteMany({ where: { empresaId } }),
          this.prisma.client.erpPermiso.createMany({
            data: propuestas.map((p) => ({
              ...this.fila(empresaId, deseados.get(claveDe(p))!, {
                erpLicencia: p.erpLicencia,
                estado: p.estado,
                ultimoError: p.erpLicencia ? null : (actualDe.get(claveDe(p))?.ultimoError ?? null),
              }),
              huella: p.huella,
            })),
          }),
        ]);
        this.estado.pausaHasta = null;
      }
      // Lo que el ERP tiene de la app y la app ya no quiere (un permiso que se borro o se anulo aca).
      const usadas = new Set(propuestas.map((p) => p.erpLicencia).filter((x): x is string => !!x));
      const sobrantes = enErp
        .filter((x) => x.owner === usuario && !usadas.has(x.name))
        .map((x) => ({
          nombre: x.name,
          persona: x.employee,
          tipo: x.leave_type,
          desde: x.from_date,
          hasta: x.to_date,
          medioDia: !!x.half_day,
        }));
      return {
        sobrantes,
        enLaApp: deseados.size,
        enElErp: enErp.length,
        delErpQueCreoLaApp: delErp.size,
        emparejadas: propuestas.filter((p) => p.erpLicencia).length,
        sinDocumentoQueSeConservan: propuestas.filter((p) => !p.erpLicencia).map((p) => ({ permiso: p.permisoId, persona: p.erpEmpleado, estado: p.estado })),
        apuntabanAOtroDocumento: otroDocumento,
        plan,
        cambios,
      };
    });
  }

  /**
   * Anula en el ERP las licencias que se decidio quitar (ADR-121): solo las que creo la cuenta de la
   * app y que ningun permiso de la app tiene anotadas.
   */
  async anularSobrantes(empresaId: number, nombres: string[]) {
    const r = { anuladas: 0, saltadas: [] as Array<{ nombre: string; motivo: string }> };
    if (!nombres.length) return r;
    return this.asistencia.enExclusiva(async () => {
      const usuario = (this.usuarioErp ??= await this.erp.usuarioConectado());
      const anotadas = new Set(
        (await this.prisma.client.erpPermiso.findMany({ where: { empresaId, erpLicencia: { in: nombres } }, select: { erpLicencia: true } })).map((x) => x.erpLicencia),
      );
      const docs = await this.erp.lista<{ name: string; employee: string; owner: string; docstatus: number }>(
        'Leave Application',
        ['name', 'employee', 'owner', 'docstatus'],
        [['name', 'in', nombres]],
        nombres.length,
      );
      for (const nombre of nombres) {
        const x = docs.find((d) => d.name === nombre);
        if (!x || x.docstatus === 2) r.saltadas.push({ nombre, motivo: 'ya no está vigente en el ERP' });
        else if (x.owner !== usuario) r.saltadas.push({ nombre, motivo: 'no la creó la app: no se toca' });
        else if (anotadas.has(nombre)) r.saltadas.push({ nombre, motivo: 'un permiso de la app la tiene anotada' });
        else {
          try {
            await this.erp.anular('Leave Application', x.name, x.employee);
            r.anuladas++;
          } catch (e) {
            r.saltadas.push({ nombre, motivo: limpiar((e as Error).message) });
          }
        }
      }
      return r;
    });
  }

  private async crearUna(empresaId: number, compania: string, d: LicenciaDeseada, reintento = false): Promise<void> {
    const guardar = (datos: { erpLicencia: string | null; estado: string; ultimoError?: string | null }) =>
      this.prisma.client.erpPermiso.upsert({
        where: { permisoId_parte: { permisoId: d.permisoId, parte: d.parte } },
        create: this.fila(empresaId, d, datos),
        update: this.fila(empresaId, d, datos),
      });
    // El ERP no deja una licencia sobre un dia con asistencia: se sacan las que mando la app.
    await this.asistencia.liberarDias(empresaId, d.erpEmpleado, d.licencia.from_date, d.licencia.to_date);
    try {
      const nombre = await this.erp.crear('Leave Application', {
        employee: d.erpEmpleado,
        company: compania,
        ...d.licencia,
        leave_approver: this.usuarioErp,
        // Sin correos: el aviso al trabajador lo da la app, y el historial no tiene que llegar a su bandeja.
        follow_via_email: 0,
        status: 'Approved',
        docstatus: 1,
      });
      await guardar({ erpLicencia: nombre, estado: 'enviada', ultimoError: null });
    } catch (e) {
      if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
      // La boleta de ese periodo ya se confirmo (RR.HH. registro tarde): reintentar no lo arregla.
      if (BOLETA_CONFIRMADA.test(e.message)) {
        await guardar({ erpLicencia: null, estado: 'fuera', ultimoError: await this.textoFuera(d, e.message) });
        return;
      }
      // Ya estaba (una respuesta que se perdio): si es de la app, se anula y se manda de nuevo.
      const existentes = await this.erp.lista<{ name: string; owner: string }>(
        'Leave Application',
        ['name', 'owner'],
        [
          ['employee', '=', d.erpEmpleado],
          ['from_date', '=', d.licencia.from_date],
          ['to_date', '=', d.licencia.to_date],
          ['docstatus', '=', 1],
        ],
        1,
      );
      const nuestra = existentes.find((x) => x.owner === this.usuarioErp);
      if (nuestra && !reintento) {
        await this.erp.anular('Leave Application', nuestra.name);
        await this.crearUna(empresaId, compania, d, true);
        return;
      }
      await guardar({ erpLicencia: null, estado: 'error', ultimoError: limpiar(e.message) });
    }
  }

  /** Para la pantalla: de quien es la licencia que quedo fuera y que boleta ya estaba confirmada. */
  private async textoFuera(d: LicenciaDeseada, mensaje: string): Promise<string> {
    const empleado = await this.prisma.client.empleado.findUnique({ where: { id: d.empleadoId }, select: { nombre: true } });
    const [desde, hasta] = mensaje.match(/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/g) ?? [];
    const dma = (f: string) => f.split('-').reverse().join('/');
    const { from_date: de, to_date: a, leave_type: tipo } = d.licencia;
    const cuando = de === a ? `el ${dma(de)}` : `del ${dma(de)} al ${dma(a)}`;
    const boleta = desde && hasta ? `La boleta del ${desde} al ${hasta}` : 'La boleta de ese mes';
    return limpiar(
      `${boleta} ya está confirmada en el ERP: no entró la licencia "${tipo}" de ${empleado?.nombre ?? d.erpEmpleado} ` +
        `(permiso Nº ${d.permisoId}, ${cuando}). Descuéntala a mano en la planilla siguiente`,
    );
  }

  private fila(empresaId: number, d: LicenciaDeseada, datos: { erpLicencia: string | null; estado: string; ultimoError?: string | null }) {
    return {
      permisoId: d.permisoId,
      parte: d.parte,
      empresaId,
      empleadoId: d.empleadoId,
      erpEmpleado: d.erpEmpleado,
      huella: d.huella,
      datos: d.licencia as unknown as Prisma.InputJsonObject,
      ...datos,
    };
  }

  /**
   * Deja el ERP listo para recibir licencias. Idempotente: compara y solo
   * escribe lo que falta o cambio.
   */
  async preparar(empresaId: number, compania: string): Promise<Preparacion> {
    const r: Preparacion = {
      cuando: new Date(),
      tipos: { listos: [], creados: [], actualizados: [] },
      listas: { anios: [], creadas: [], actualizadas: [] },
      asignaciones: { creadas: [], anuladas: [] },
      lunesViernes: [],
    };

    // 1. Tipos de licencia: los con goce permiten saldo negativo (el saldo lo lleva la app).
    const tipos = await this.erp.lista<{ name: string; is_lwp: number; allow_negative: number; include_holiday: number }>(
      'Leave Type',
      ['name', 'is_lwp', 'allow_negative', 'include_holiday'],
    );
    for (const t of TIPOS_LICENCIA_ERP) {
      const deseado = { is_lwp: t.sinGoce ? 1 : 0, allow_negative: t.sinGoce ? 0 : 1, include_holiday: 0 };
      const x = tipos.find((y) => y.name === t.nombre);
      if (!x) {
        await this.erp.crear('Leave Type', { leave_type_name: t.nombre, max_leaves_allowed: 0, ...deseado });
        r.tipos.creados.push(t.nombre);
      } else if (x.is_lwp !== deseado.is_lwp || x.allow_negative !== deseado.allow_negative || x.include_holiday !== deseado.include_holiday) {
        await this.erp.actualizar('Leave Type', t.nombre, deseado);
        r.tipos.actualizados.push(t.nombre);
      }
      r.tipos.listos.push(t.nombre);
    }

    // 2. Listas de feriados, una por ano y tipo: desde el ano de la primera marca
    //    o del primer permiso hasta el del ultimo permiso, el actual o el ultimo con
    //    feriados publicados (2026-11-18: el ERP ya publica los de 2027; sin su lista,
    //    HRMS no los salta al contar una vacacion de ese ano).
    const [feriados, primeraMarca, rangoPermisos] = await Promise.all([
      feriadosDeLaEmpresa(this.prisma, empresaId, {}, { soloDeTodos: true }),
      this.prisma.client.marcacion.aggregate({ where: { empresaId }, _min: { punchLocal: true } }),
      this.prisma.client.permiso.aggregate({ where: { empresaId, estado: 'aprobado' }, _min: { fechaDesde: true }, _max: { fechaHasta: true } }),
    ]);
    const hoy = new Date().getUTCFullYear();
    const anios = [
      primeraMarca._min.punchLocal?.getUTCFullYear(),
      rangoPermisos._min.fechaDesde?.getUTCFullYear(),
      rangoPermisos._max.fechaHasta?.getUTCFullYear(),
      hoy,
      ...feriados.map((f) => f.fecha.getUTCFullYear()).filter((y) => y <= hoy + 1),
    ].filter((x): x is number => typeof x === 'number');
    const desde = Math.min(...anios);
    const hasta = Math.max(...anios);
    const deLaApp = feriados.map((f) => ({ fecha: f.fecha.toISOString().slice(0, 10), nombre: f.nombre }));
    for (let y = desde; y <= hasta; y++) {
      r.listas.anios.push(y);
      for (const tipo of ['lunes_sabado', 'lunes_viernes'] as TipoLista[]) {
        const nombre = nombreListaFeriados(tipo, y);
        const dias = feriadosDelAnio(y, tipo, deLaApp);
        const doc = await this.erp.documento<{ holidays: FeriadoErp[] }>('Holiday List', nombre);
        if (!doc) {
          await this.erp.crear('Holiday List', { holiday_list_name: nombre, from_date: `${y}-01-01`, to_date: `${y}-12-31`, holidays: dias });
          r.listas.creadas.push(nombre);
        } else if (!mismosFeriados(dias, doc.holidays ?? [])) {
          await this.erp.actualizar('Holiday List', nombre, { holidays: dias });
          r.listas.actualizadas.push(nombre);
        }
      }
    }

    // 3. A quien le toca cada lista: la compania, lunes a sabado; quien no
    //    trabaja los sabados segun su horario en la app, lunes a viernes.
    r.lunesViernes = await this.personasLunesAViernes(empresaId);
    const asignaciones = await this.erp.lista<{ name: string; applicable_for: string; assigned_to: string; holiday_list: string; from_date: string; owner: string }>(
      'Holiday List Assignment',
      ['name', 'applicable_for', 'assigned_to', 'holiday_list', 'from_date', 'owner'],
      [['docstatus', '=', 1]],
    );
    const asegurar = async (para: 'Company' | 'Employee', a: string, lista: string, fecha: string) => {
      const misma = asignaciones.find((x) => x.applicable_for === para && x.assigned_to === a && x.from_date === fecha);
      if (misma?.holiday_list === lista) return;
      if (misma) {
        await this.erp.anular('Holiday List Assignment', misma.name);
        r.asignaciones.anuladas.push(misma.name);
      }
      const nombre = await this.erp.crear('Holiday List Assignment', {
        applicable_for: para,
        assigned_to: a,
        holiday_list: lista,
        from_date: fecha,
        docstatus: 1,
      });
      r.asignaciones.creadas.push(nombre);
    };
    for (let y = desde; y <= hasta; y++) {
      await asegurar('Company', compania, nombreListaFeriados('lunes_sabado', y), `${y}-01-01`);
      for (const emp of r.lunesViernes) await asegurar('Employee', emp, nombreListaFeriados('lunes_viernes', y), `${y}-01-01`);
    }
    // Quien dejo de ser de lunes a viernes vuelve a la lista de la compania.
    for (const x of asignaciones) {
      if (x.applicable_for === 'Employee' && x.owner === (this.usuarioErp ??= await this.erp.usuarioConectado()) && !r.lunesViernes.includes(x.assigned_to)) {
        await this.erp.anular('Holiday List Assignment', x.name);
        r.asignaciones.anuladas.push(x.name);
      }
    }
    return r;
  }

  /**
   * Personas del ERP que no trabajan los sabados, segun su horario en la app:
   * se mira la ultima semana completa con el motor. Si una persona tiene
   * varias fichas y en alguna trabaja el sabado, es de lunes a sabado.
   */
  private async personasLunesAViernes(empresaId: number): Promise<string[]> {
    const vinculos = await this.prisma.client.erpVinculo.findMany({
      where: { empresaId, erpEmpleado: { not: null }, empleado: { activo: true } },
      select: { empleadoId: true, erpEmpleado: true },
    });
    if (!vinculos.length) return [];
    const hoy = new Date();
    const dia = hoy.getUTCDay(); // 0 = domingo
    const lunes = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate() - ((dia + 6) % 7) - 7));
    const domingo = new Date(lunes.getTime() + 6 * 86_400_000);
    const reporte = await this.reportes.construir(empresaId, lunes.toISOString().slice(0, 10), domingo.toISOString().slice(0, 10), {
      empleadoIds: vinculos.map((v) => v.empleadoId),
    });
    const persona = new Map(vinculos.map((v) => [v.empleadoId, v.erpEmpleado!]));
    const sabado = new Map<string, boolean>();
    const semana = new Set<string>();
    for (const e of reporte) {
      const erp = persona.get(e.empleadoId);
      if (!erp) continue;
      // El sabado es el sexto dia (lunes = 0); un feriado en sabado no cuenta como libre.
      const sab = e.dias[5];
      const trabajaSabado = !!sab && (sab.laborable || sab.turnoNombre !== null);
      sabado.set(erp, (sabado.get(erp) ?? false) || trabajaSabado);
      if (e.dias.slice(0, 5).some((d) => d.laborable || d.turnoNombre !== null)) semana.add(erp);
    }
    return [...sabado.entries()].filter(([erp, trabaja]) => !trabaja && semana.has(erp)).map(([erp]) => erp).sort();
  }

  /** Para la pantalla: el plan, lo que esta en el ERP, los errores por motivo y la ultima preparacion. */
  async resumen(empresaId: number) {
    const [{ plan }, porEstado, motivos] = await Promise.all([
      this.planificar(empresaId),
      this.prisma.client.erpPermiso.groupBy({ by: ['estado'], where: { empresaId }, _count: { _all: true } }),
      this.prisma.client.erpPermiso.groupBy({
        by: ['estado', 'ultimoError'],
        where: { empresaId, estado: { in: ['error', 'no_se_anula', 'fuera'] } },
        _count: { _all: true },
        orderBy: { _count: { permisoId: 'desc' } },
        take: 20,
      }),
    ]);
    const cuenta = (e: string) => porEstado.find((x) => x.estado === e)?._count._all ?? 0;
    return {
      plan,
      enErp: cuenta('enviada'),
      /** Permisos que caen enteros en dias libres o feriados: no van. */
      omitidos: cuenta('omitido'),
      /** Sin goce de un periodo con la boleta ya confirmada: RR.HH. los descuenta a mano en la siguiente. */
      fuera: cuenta('fuera'),
      errores: cuenta('error') + cuenta('no_se_anula'),
      motivos: motivos.map((m) => ({ estado: m.estado, motivo: m.ultimoError, cantidad: m._count._all })),
      preparacion: this.estado.preparacion,
      trabajador: {
        enCurso: this.enCurso,
        pausaHasta: this.estado.pausaHasta,
        ultimoError: this.estado.ultimoError,
        ultimaVuelta: this.estado.ultimaVuelta,
      },
    };
  }

  async reintentar(empresaId: number): Promise<number> {
    const [a, b] = await this.prisma.client.$transaction([
      // Lo que quedo fuera tambien: si en el ERP se revirtio esa boleta, ahora entra.
      this.prisma.client.erpPermiso.deleteMany({ where: { empresaId, estado: { in: ['error', 'fuera'] } } }),
      this.prisma.client.erpPermiso.updateMany({ where: { empresaId, estado: 'no_se_anula' }, data: { estado: 'enviada', ultimoError: null } }),
    ]);
    this.estado.pausaHasta = null;
    void this.tick();
    return a.count + b.count;
  }
}

function limpiar(mensaje: string): string {
  return mensaje.replace(/^Error:\s*/, '').slice(0, 500);
}

/** Lo que dice la licencia del ERP sobre el documento que autorizo la vacacion (ADR-060). */
const DOCUMENTO_ERP: Record<string, string> = {
  formulario: 'Formulario de solicitud de vacaciones',
  colectiva: 'Comunicado de vacaciones colectivas',
  cronica: 'Crónica laboral',
  otro: 'Documento',
};

function documentoDe(p: { documento: string | null; documentoDetalle: string | null; colectiva: { comunicado: string } | null }): string | null {
  if (p.colectiva) return `Comunicado de vacaciones colectivas: ${p.colectiva.comunicado}`;
  if (!p.documento) return null;
  const nombre = DOCUMENTO_ERP[p.documento] ?? 'Documento';
  return p.documentoDetalle ? `${nombre}: ${p.documentoDetalle}` : nombre;
}
