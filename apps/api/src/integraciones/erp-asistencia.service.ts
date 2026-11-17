import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  asistenciaDelDia,
  combinarDias,
  fueraDelErp,
  horaParaErp,
  huellaAsistencia,
  type AsistenciaErp,
  type MotivoFueraDelErp,
  type MotivoOmitir,
} from '@asistencia/domain';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService } from '../reportes/reportes.service';
import { config } from '../config';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp, type AsistenciaDocErp } from './erpnext.cliente';

const CADA_MS = 5 * 60_000;
/** Asistencias por pedido al ERP: cada una se confirma alla, asi que van menos que las marcas. */
const TANDA = 50;
const ESPERAS_MIN = [1, 5, 15, 60];

type Presente = Extract<AsistenciaErp, { status: 'Present' }>;
type Mandable = Presente | Extract<AsistenciaErp, { status: 'Absent' }>;

interface DiaDeseado {
  erpEmpleado: string;
  fecha: string;
  empleadoIds: number[];
  asistencia: Mandable;
  huella: string;
}

interface Fila {
  erpEmpleado: string;
  fecha: string;
  erpAsistencia: string | null;
  huella: string;
  estado: string;
}

export interface PlanAsistencia {
  calculado: Date;
  desde: string | null;
  hasta: string;
  /** Dia de la ultima marca recibida en la empresa: el calculo llega hasta el dia anterior. */
  ultimaMarca: string | null;
  /** El calculo se corto antes de ayer porque no llegan marcas nuevas. */
  recortado: boolean;
  /** Dias que tienen que estar en el ERP. */
  dias: number;
  presentes: number;
  ausentes: number;
  /** Dias que no van, por que. */
  omitidos: Record<MotivoOmitir | MotivoFueraDelErp, number>;
  porMandar: number;
  porCambiar: number;
  porAnular: number;
}

const clave = (erpEmpleado: string, fecha: string) => `${erpEmpleado}|${fecha}`;

/**
 * El dia ya tiene en el ERP una asistencia que puso una licencia ("On Leave", "Half Day"). Si la
 * app no conoce ese permiso, mandaria el dia como falta o presente encima de la licencia: no se
 * manda ni se anula nada, y queda dicho.
 */
const licenciaQueLaAppNoConoce = (cual: string | null) =>
  `Ese día tiene en el ERP una licencia que la app no conoce${cual ? ` (${cual})` : ''}: no se manda la asistencia`;

/**
 * El dia calculado al ERP (ADR-050), como Attendance confirmada. Cada 5
 * minutos corre el motor (ReportesService.construir, el mismo de los
 * reportes) para las fichas vinculadas y activas, desde la primera marca de
 * cada ficha hasta ayer (o hasta el dia anterior a la ultima marca recibida,
 * si el receptor dejo de recibir), y lo compara con `erp_asistencia`:
 * - dia que tiene que estar y no esta → se manda (en tandas de 50);
 * - dia que cambio (otra marca, otro calculo) → se anula en el ERP y se manda
 *   de nuevo (el usuario de integracion no puede "enmendar");
 * - dia que ya no tiene que estar (ahora tiene permiso, se quito el vinculo)
 *   → se anula.
 * Hoy no va: el dia no termino. Con la integracion o la opcion apagadas, nada.
 */
@Injectable()
export class ErpAsistenciaService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;
  private fallos = 0;
  private usuarioErp: string | null = null;
  /** Los dias y los permisos (fase 4) tocan las mismas fechas: trabajan de a uno. */
  private cadena: Promise<unknown> = Promise.resolve();
  private readonly estado: {
    pausaHasta: Date | null;
    ultimoError: string | null;
    ultimaVuelta: Date | null;
    /** Avance de la vuelta en curso. */
    total: number;
    hechas: number;
    plan: PlanAsistencia | null;
  } = { pausaHasta: null, ultimoError: null, ultimaVuelta: null, total: 0, hechas: 0, plan: null };

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly reportes: ReportesService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 90_000);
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
        if (!a.activa || !a.asistencia) continue;
        const compania = a.compania || config.erp.compania;
        if (!compania) continue;
        await this.enExclusiva(() => this.sincronizar(empresaId, compania));
      }
      this.fallos = 0;
      this.estado.pausaHasta = null;
      this.estado.ultimoError = null;
    } catch (e) {
      this.fallos++;
      const espera = ESPERAS_MIN[Math.min(this.fallos, ESPERAS_MIN.length) - 1]!;
      this.estado.pausaHasta = new Date(Date.now() + espera * 60_000);
      this.estado.ultimoError = (e as Error).message.slice(0, 300);
      this.log.warn(`Asistencia al ERP en pausa ${espera} min: ${(e as Error).message}`);
    } finally {
      this.estado.ultimaVuelta = new Date();
      this.estado.total = 0;
      this.estado.hechas = 0;
      this.enCurso = false;
    }
  }

  private async sincronizar(empresaId: number, compania: string): Promise<void> {
    const { plan, anular, crear } = await this.planificar(empresaId, compania);
    this.estado.plan = plan;
    if (!anular.length && !crear.length) return;
    this.estado.total = anular.length + crear.length;
    this.estado.hechas = 0;
    this.usuarioErp ??= await this.erp.usuarioConectado();

    // Primero se anula: un dia que cambio se reemplaza, y el ERP no deja dos asistencias el mismo dia.
    const noSeAnularon = new Set<string>();
    for (const f of anular) {
      if (f.erpAsistencia) {
        try {
          await this.erp.anularAsistencia(f.erpAsistencia, f.erpEmpleado);
        } catch (e) {
          if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
          await this.prisma.client.erpAsistencia.update({
            where: { empresaId_erpEmpleado_fecha: { empresaId, erpEmpleado: f.erpEmpleado, fecha: new Date(`${f.fecha}T00:00:00Z`) } },
            data: { estado: 'no_se_anula', ultimoError: limpiar(e.message) },
          });
          noSeAnularon.add(clave(f.erpEmpleado, f.fecha));
          this.estado.hechas++;
          continue;
        }
      }
      await this.prisma.client.erpAsistencia.delete({
        where: { empresaId_erpEmpleado_fecha: { empresaId, erpEmpleado: f.erpEmpleado, fecha: new Date(`${f.fecha}T00:00:00Z`) } },
      });
      this.estado.hechas++;
    }

    const aCrear = crear.filter((d) => !noSeAnularon.has(clave(d.erpEmpleado, d.fecha)));
    for (let i = 0; i < aCrear.length; i += TANDA) {
      await this.crearTanda(empresaId, compania, aCrear.slice(i, i + TANDA));
      this.estado.hechas += Math.min(TANDA, aCrear.length - i);
    }
    const n = anular.length + aCrear.length;
    this.log.log(`Asistencia al ERP: ${aCrear.length} mandadas, ${anular.length} anuladas`);
    // El resumen de la pantalla, al dia despues del trabajo.
    if (n) this.estado.plan = (await this.planificar(empresaId, compania)).plan;
  }

  /** Corre `fn` cuando no hay otra sincronizacion de dias o permisos en curso. */
  enExclusiva<T>(fn: () => Promise<T>): Promise<T> {
    const t = this.cadena.then(fn);
    this.cadena = t.catch(() => undefined);
    return t;
  }

  /**
   * Antes de mandar una licencia (fase 4): anula en el ERP las asistencias que
   * la app mando en esos dias, porque el ERP rechaza una licencia sobre un dia
   * con asistencia. Esos dias ya no van por la fase 3: tienen permiso. Se
   * llama dentro de `enExclusiva`.
   */
  async liberarDias(empresaId: number, erpEmpleado: string, desde: string, hasta: string): Promise<number> {
    const filas = await this.prisma.client.erpAsistencia.findMany({
      where: {
        empresaId,
        erpEmpleado,
        fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) },
      },
    });
    for (const f of filas) {
      if (f.erpAsistencia) await this.erp.anularAsistencia(f.erpAsistencia, erpEmpleado);
      await this.prisma.client.erpAsistencia.delete({
        where: { empresaId_erpEmpleado_fecha: { empresaId, erpEmpleado, fecha: f.fecha } },
      });
    }
    return filas.length;
  }

  /** Corre el motor y dice que tiene que estar en el ERP, que sobra y que falta. */
  async planificar(empresaId: number, compania: string, propuestas?: Fila[]) {
    const empresa = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    const zona = empresa?.timezone ?? 'America/La_Paz';
    const hoy = horaParaErp(new Date(), zona).slice(0, 10);
    // Hasta ayer (hoy no termino), y nunca despues del dia anterior a la ultima
    // marca recibida: si el receptor deja de recibir, los dias sin datos no
    // llegan al ERP como faltas de todos.
    const ultima = await this.prisma.client.marcacion.aggregate({ where: { empresaId }, _max: { punchLocal: true } });
    const ultimaMarca = ultima._max.punchLocal?.toISOString().slice(0, 10) ?? null;
    const hasta = [sumarDias(hoy, -1), ultimaMarca ? sumarDias(ultimaMarca, -1) : sumarDias(hoy, -1)].sort()[0]!;

    const [vinculos, personasErp, filasDb] = await Promise.all([
      this.prisma.client.erpVinculo.findMany({
        where: { empresaId, erpEmpleado: { not: null } },
        select: { empleadoId: true, erpEmpleado: true, empleado: { select: { activo: true } } },
      }),
      this.erp.empleados(compania),
      this.prisma.client.erpAsistencia.findMany({
        where: { empresaId },
        select: { erpEmpleado: true, fecha: true, erpAsistencia: true, huella: true, estado: true },
      }),
    ]);
    const personaDe = new Map(vinculos.map((v) => [v.empleadoId, v.erpEmpleado!]));
    const vinculadas = new Set(vinculos.map((v) => v.erpEmpleado!));
    // Ningun empleado con personas emparejadas no es que todos se fueron: el ERP no los ve (permisos del usuario
    // de integracion, compania cambiada). Seguir dejaria a todos "fuera del ERP" y anularia lo mandado.
    if (!personasErp.length && vinculadas.size) {
      throw new Error(
        `El ERP no devolvió ningún empleado de «${compania}» y hay ${vinculadas.size} personas emparejadas: no se anula nada hasta revisarlo`,
      );
    }
    const activas = vinculos.filter((v) => v.empleado.activo).map((v) => v.empleadoId);
    const calculadas = new Set(vinculos.filter((v) => v.empleado.activo).map((v) => v.erpEmpleado!));
    const erpPor = new Map(personasErp.map((e) => [e.name, e]));

    // Cada ficha desde su primera marca: antes, el sistema no la registraba.
    const primeras = activas.length
      ? await this.prisma.client.marcacion.groupBy({
          by: ['empleadoId'],
          where: { empresaId, empleadoId: { in: activas } },
          _min: { punchLocal: true },
        })
      : [];
    const desdeFicha = new Map(primeras.map((p) => [p.empleadoId!, p._min.punchLocal!.toISOString().slice(0, 10)]));
    const desde = [...desdeFicha.values()].sort()[0] ?? null;

    const omitidos: PlanAsistencia['omitidos'] = {
      permiso: 0,
      feriado: 0,
      descanso: 0,
      antes_del_ingreso: 0,
      inactivo_en_el_erp: 0,
      despues_de_la_baja: 0,
    };
    const grupos = new Map<string, { erpEmpleado: string; fecha: string; empleadoIds: number[]; dias: AsistenciaErp[] }>();
    if (desde && desde <= hasta) {
      const reporte = await this.reportes.construir(empresaId, desde, hasta, { empleadoIds: [...desdeFicha.keys()] });
      for (const emp of reporte) {
        const erpEmpleado = personaDe.get(emp.empleadoId);
        const primera = desdeFicha.get(emp.empleadoId);
        if (!erpEmpleado || !primera) continue;
        for (const d of emp.dias) {
          if (d.fecha < primera) continue;
          const marcas = [...d.asignaciones.map((a) => a.marca).filter((m): m is string => !!m), ...d.huerfanas];
          const a = asistenciaDelDia({
            fecha: d.fecha,
            // Al personal de confianza (ADR-116) no se le manda falta: sin marcas el dia no va; con marcas va sin atraso.
            laborable: d.laborable && !d.exento,
            feriado: d.feriadoNombre !== null,
            // El medio dia tambien: su licencia (half_day) ya marca el dia en el ERP. El permiso
            // por horas no tiene licencia, asi que ese dia va como cualquier otro (ADR-096).
            permiso: d.permiso || (d.permisoParcial !== null && d.permisoParcial.mitad !== null),
            nMarcas: d.nMarcas,
            entrada: d.asignaciones.find((x) => x.rol === 'entrada_jornada')?.marca ?? null,
            salida: d.asignaciones.find((x) => x.rol === 'salida_jornada')?.marca ?? null,
            marcas,
            horasTrabajadas: d.horasTrabajadas,
            retrasoMin: d.retrasoMin,
            saleTempranoMin: d.saleTempranoMin,
          });
          const k = clave(erpEmpleado, d.fecha);
          const g = grupos.get(k) ?? { erpEmpleado, fecha: d.fecha, empleadoIds: [], dias: [] };
          g.empleadoIds.push(emp.empleadoId);
          g.dias.push(a);
          grupos.set(k, g);
        }
      }
    }

    const deseados = new Map<string, DiaDeseado>();
    let presentes = 0;
    let ausentes = 0;
    for (const [k, g] of grupos) {
      const a = combinarDias(g.dias);
      if (a.status === 'Omitir') {
        omitidos[a.motivo]++;
        continue;
      }
      // Antes del ingreso, Inactive o despues de la fecha de salida: el dia no va.
      const fuera = fueraDelErp(erpPor.get(g.erpEmpleado), g.fecha);
      if (fuera) {
        omitidos[fuera]++;
        continue;
      }
      if (a.status === 'Present') presentes++;
      else ausentes++;
      deseados.set(k, { ...g, asistencia: a, huella: huellaAsistencia(a) });
    }

    // `propuestas`: se planifica contra esas filas en lugar de las guardadas (realinear, en seco).
    const filas: Fila[] = propuestas ?? filasDb.map((f) => ({ ...f, fecha: f.fecha.toISOString().slice(0, 10) }));
    const filaPor = new Map(filas.map((f) => [clave(f.erpEmpleado, f.fecha), f]));
    const anular: Fila[] = [];
    const crear: DiaDeseado[] = [];
    let porCambiar = 0;
    for (const f of filas) {
      if (f.estado === 'no_se_anula') continue;
      const d = deseados.get(clave(f.erpEmpleado, f.fecha));
      const sobra = !vinculadas.has(f.erpEmpleado) || (calculadas.has(f.erpEmpleado) && !d && f.fecha <= hasta);
      if (sobra) anular.push(f);
      else if (d && d.huella !== f.huella) {
        // Cambio el dia: se anula lo que hay (si se llego a crear) y se manda de nuevo.
        anular.push(f);
        crear.push(d);
        porCambiar++;
      }
    }
    for (const [k, d] of deseados) if (!filaPor.has(k)) crear.push(d);

    const plan: PlanAsistencia = {
      calculado: new Date(),
      desde,
      hasta,
      ultimaMarca,
      recortado: hasta < sumarDias(hoy, -1),
      dias: deseados.size,
      presentes,
      ausentes,
      omitidos,
      porMandar: crear.length - porCambiar,
      porCambiar,
      porAnular: anular.length - porCambiar,
    };
    return { plan, deseados, anular, crear };
  }

  private doc(d: DiaDeseado, compania: string): AsistenciaDocErp {
    const a = d.asistencia;
    return {
      doctype: 'Attendance',
      employee: d.erpEmpleado,
      attendance_date: d.fecha,
      company: compania,
      status: a.status,
      ...(a.status === 'Present'
        ? {
            in_time: a.in_time,
            ...(a.out_time ? { out_time: a.out_time } : {}),
            working_hours: a.working_hours,
            late_entry: a.late_entry,
            early_exit: a.early_exit,
          }
        : {}),
      docstatus: 1,
    };
  }

  private fila(empresaId: number, d: DiaDeseado) {
    return {
      empresaId,
      erpEmpleado: d.erpEmpleado,
      fecha: new Date(`${d.fecha}T00:00:00Z`),
      empleadoIds: d.empleadoIds,
      huella: d.huella,
      datos: d.asistencia as unknown as Prisma.InputJsonObject,
    };
  }

  private async crearTanda(empresaId: number, compania: string, dias: DiaDeseado[]): Promise<void> {
    const docs = dias.map((d) => this.doc(d, compania));
    try {
      const nombres = await this.erp.crearAsistencias(docs);
      await this.prisma.client.erpAsistencia.createMany({
        data: dias.map((d, i) => ({ ...this.fila(empresaId, d), erpAsistencia: nombres[i] ?? null, estado: 'enviada' })),
        skipDuplicates: true,
      });
    } catch (e) {
      if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
      // El ERP rechazo alguna y no guardo ninguna: de a una, para saber cual.
      for (const [i, d] of dias.entries()) await this.crearUna(empresaId, d, docs[i]!);
    }
  }

  private async crearUna(empresaId: number, d: DiaDeseado, doc: AsistenciaDocErp, reintento = false): Promise<void> {
    const guardar = (datos: { erpAsistencia: string | null; estado: string; ultimoError?: string }) =>
      this.prisma.client.erpAsistencia.upsert({
        where: { empresaId_erpEmpleado_fecha: { empresaId, erpEmpleado: d.erpEmpleado, fecha: new Date(`${d.fecha}T00:00:00Z`) } },
        create: { ...this.fila(empresaId, d), ...datos },
        update: { ...this.fila(empresaId, d), ...datos },
      });
    try {
      await guardar({ erpAsistencia: await this.erp.crearAsistencia(doc), estado: 'enviada' });
    } catch (e) {
      if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
      const existente = await this.erp.asistenciaDe(d.erpEmpleado, d.fecha);
      if (existente && (existente.leave_application || (existente.status !== 'Present' && existente.status !== 'Absent'))) {
        await guardar({ erpAsistencia: null, estado: 'error', ultimoError: licenciaQueLaAppNoConoce(existente.leave_application) });
        return;
      }
      if (existente && existente.owner === this.usuarioErp && !reintento) {
        // Es nuestra (una respuesta que se perdio): se anula y se manda como tiene que quedar.
        await this.erp.anularAsistencia(existente.name, d.erpEmpleado);
        await this.crearUna(empresaId, d, doc, true);
        return;
      }
      await guardar({
        erpAsistencia: null,
        estado: 'error',
        ultimoError: existente
          ? `Ya hay una asistencia en el ERP que no creo la app (${existente.name}, ${existente.status})`
          : limpiar(e.message),
      });
    }
  }

  /**
   * Realinear con el ERP (ADR-121). Lo guardado pasa a ser lo que el ERP tiene hoy de
   * cada persona y dia (las asistencias Presente o Ausente que creo la app), sin
   * importar el nombre anotado. Contra eso el planificador de siempre dice que dia
   * hay que mandar, cual reemplazar y cual sobra. Con `aplicar` en falso solo lee y
   * devuelve lo que cambiaria.
   *
   * Un dia que esta en los dos lados con distinto contenido (otras horas, otra entrada)
   * se deja como lo tiene el ERP, salvo que se pida `reemplazar`: la diferencia puede
   * venir de que esta app tenga un horario o una marca distintos de los que tenia quien
   * lo mando, y reescribir dias ya cerrados no se hace sin mirarlo. La lista los muestra.
   */
  async realinear(empresaId: number, compania: string, aplicar: boolean, reemplazar: boolean | ReadonlySet<string> = false) {
    return this.enExclusiva(async () => {
      const usuario = (this.usuarioErp ??= await this.erp.usuarioConectado());
      const [conLicencia, enErp, vinculos, guardadas] = await Promise.all([
        // Los dias que en el ERP marco una licencia: si la app no conoce ese permiso, no se pisan.
        this.erp.todos<{ employee: string; attendance_date: string; leave_application: string | null }>(
          'Attendance',
          ['employee', 'attendance_date', 'leave_application'],
          [
            ['docstatus', '=', 1],
            ['status', 'in', ['On Leave', 'Half Day']],
          ],
        ),
        this.erp.todos<{
          name: string;
          employee: string;
          attendance_date: string;
          status: string;
          in_time: string | null;
          out_time: string | null;
          working_hours: number | null;
          late_entry: number | null;
          early_exit: number | null;
        }>(
          'Attendance',
          ['name', 'employee', 'attendance_date', 'status', 'in_time', 'out_time', 'working_hours', 'late_entry', 'early_exit'],
          [
            ['docstatus', '=', 1],
            ['owner', '=', usuario],
            ['status', 'in', ['Present', 'Absent']],
          ],
        ),
        this.prisma.client.erpVinculo.findMany({ where: { empresaId, erpEmpleado: { not: null } }, select: { erpEmpleado: true } }),
        this.prisma.client.erpAsistencia.findMany({ where: { empresaId }, select: { erpEmpleado: true, fecha: true, erpAsistencia: true } }),
      ]);
      const vinculadas = new Set(vinculos.map((v) => v.erpEmpleado!));
      const hora = (t: string | null) => (t ? String(t).slice(0, 19) : null);
      const delErp = new Map<string, Fila & { datos: Mandable }>();
      for (const x of enErp) {
        if (!vinculadas.has(x.employee)) continue;
        const datos: Mandable =
          x.status === 'Absent'
            ? { status: 'Absent' }
            : {
                status: 'Present',
                in_time: hora(x.in_time) ?? '',
                out_time: hora(x.out_time),
                working_hours: Number(x.working_hours ?? 0),
                late_entry: x.late_entry ? 1 : 0,
                early_exit: x.early_exit ? 1 : 0,
              };
        delErp.set(clave(x.employee, x.attendance_date), {
          erpEmpleado: x.employee,
          fecha: x.attendance_date,
          erpAsistencia: x.name,
          huella: huellaAsistencia(datos),
          estado: 'enviada',
          datos,
        });
      }
      const guardadaDe = new Map(guardadas.map((f) => [clave(f.erpEmpleado, f.fecha.toISOString().slice(0, 10)), f.erpAsistencia]));
      let otroDocumento = 0;
      for (const [k, p] of delErp) if (guardadaDe.get(k) !== p.erpAsistencia) otroDocumento++;

      const licenciaDe = new Map(conLicencia.map((x) => [clave(x.employee, x.attendance_date), x.leave_application]));
      const { plan, deseados, anular, crear: quiere } = await this.planificar(empresaId, compania, [...delErp.values()]);
      // Lo que la app mandaria encima de una licencia del ERP que no conoce: no va.
      const chocan = quiere.filter((d) => licenciaDe.has(clave(d.erpEmpleado, d.fecha)));
      const crear = quiere.filter((d) => !licenciaDe.has(clave(d.erpEmpleado, d.fecha)));
      const seReemplaza = new Set(anular.map((f) => clave(f.erpEmpleado, f.fecha)));
      const seCrea = new Set(crear.map((d) => clave(d.erpEmpleado, d.fecha)));
      // En que se diferencian los dias que se reemplazan: si casi todos fallan en lo mismo, es un formato y no el dia.
      const difieren = { estado: 0, entrada: 0, salida: 0, horas: 0, atraso: 0, salidaTemprana: 0 };
      const muestras: Array<{ que: string; persona: string; fecha: string; erp: Mandable | null; app: Mandable | null }> = [];
      const porMes = new Map<string, { mandar: number; distinto: number; sobra: number; licenciaEnElErp: number }>();
      const mes = (fecha: string, que: 'mandar' | 'distinto' | 'sobra' | 'licenciaEnElErp') => {
        const m = porMes.get(fecha.slice(0, 7)) ?? { mandar: 0, distinto: 0, sobra: 0, licenciaEnElErp: 0 };
        m[que]++;
        porMes.set(fecha.slice(0, 7), m);
      };
      for (const d of crear) {
        const k = clave(d.erpEmpleado, d.fecha);
        const e = delErp.get(k)?.datos ?? null;
        const que = seReemplaza.has(k) ? 'distinto' : 'mandar';
        mes(d.fecha, que);
        if (e) {
          const a = d.asistencia;
          if (e.status !== a.status) difieren.estado++;
          else if (e.status === 'Present' && a.status === 'Present') {
            if (e.in_time !== a.in_time) difieren.entrada++;
            if (e.out_time !== a.out_time) difieren.salida++;
            if (e.working_hours !== a.working_hours) difieren.horas++;
            if (e.late_entry !== a.late_entry) difieren.atraso++;
            if (e.early_exit !== a.early_exit) difieren.salidaTemprana++;
          }
        }
        if (muestras.filter((x) => x.que === que).length < 25) muestras.push({ que, persona: d.erpEmpleado, fecha: d.fecha, erp: e, app: d.asistencia });
      }
      for (const d of chocan) {
        mes(d.fecha, 'licenciaEnElErp');
        if (muestras.filter((x) => x.que === 'licencia_en_el_erp').length < 25) muestras.push({ que: 'licencia_en_el_erp', persona: d.erpEmpleado, fecha: d.fecha, erp: null, app: d.asistencia });
      }
      for (const f of anular) {
        const k = clave(f.erpEmpleado, f.fecha);
        if (seCrea.has(k)) continue;
        mes(f.fecha, 'sobra');
        if (muestras.filter((x) => x.que === 'sobra').length < 25) muestras.push({ que: 'sobra', persona: f.erpEmpleado, fecha: f.fecha, erp: delErp.get(k)?.datos ?? null, app: null });
      }
      // Los distintos que se dejan como estan: se anotan con la huella de la app, para que
      // el trabajador no los reemplace. Si el dia vuelve a cambiar en la app, ahi si se manda.
      const distintos = new Set(crear.filter((d) => seReemplaza.has(clave(d.erpEmpleado, d.fecha))).map((d) => clave(d.erpEmpleado, d.fecha)));
      // `reemplazar`: todos los distintos, o solo los elegidos (persona|fecha), toman lo de la app.
      const tomaLaApp = (k: string) => reemplazar === true || (reemplazar instanceof Set && reemplazar.has(k));
      if (aplicar) {
        const filas: Prisma.ErpAsistenciaCreateManyInput[] = [...delErp.values()].map((p) => ({
          empresaId,
          erpEmpleado: p.erpEmpleado,
          fecha: new Date(`${p.fecha}T00:00:00Z`),
          empleadoIds: deseados.get(clave(p.erpEmpleado, p.fecha))?.empleadoIds ?? [],
          erpAsistencia: p.erpAsistencia,
          huella: distintos.has(clave(p.erpEmpleado, p.fecha)) && !tomaLaApp(clave(p.erpEmpleado, p.fecha)) ? deseados.get(clave(p.erpEmpleado, p.fecha))!.huella : p.huella,
          datos: p.datos as unknown as Prisma.InputJsonObject,
          estado: 'enviada',
        }));
        // Los que chocan con una licencia del ERP quedan anotados sin pedirle nada al ERP.
        for (const d of chocan) {
          filas.push({
            ...this.fila(empresaId, d),
            erpAsistencia: null,
            estado: 'error',
            ultimoError: licenciaQueLaAppNoConoce(licenciaDe.get(clave(d.erpEmpleado, d.fecha)) ?? null),
          });
        }
        const tandas: Prisma.ErpAsistenciaCreateManyInput[][] = [];
        for (let i = 0; i < filas.length; i += 2000) tandas.push(filas.slice(i, i + 2000));
        await this.prisma.client.$transaction([
          this.prisma.client.erpAsistencia.deleteMany({ where: { empresaId } }),
          ...tandas.map((t) => this.prisma.client.erpAsistencia.createMany({ data: t })),
        ]);
        this.estado.pausaHasta = null;
      }
      return {
        enLaApp: guardadas.length,
        enElErp: enErp.length,
        emparejadas: delErp.size,
        apuntabanAOtroDocumento: otroDocumento,
        plan: { ...plan, porMandar: crear.length - plan.porCambiar, porCambiar: [...distintos].filter(tomaLaApp).length },
        distintos: distintos.size,
        conLosDistintos:
          reemplazar === true ? 'se reemplazan por lo de la app' : reemplazar instanceof Set && reemplazar.size ? 'los elegidos se reemplazan por lo de la app' : 'se dejan como están en el ERP',
        distintosLista: [...distintos].map((k) => {
          const d = deseados.get(k)!;
          return { clave: k, persona: d.erpEmpleado, fecha: d.fecha, erp: delErp.get(k)?.datos ?? null, app: d.asistencia, tomaLaApp: tomaLaApp(k) };
        }),
        conLicenciaEnElErp: chocan.map((d) => ({ persona: d.erpEmpleado, fecha: d.fecha, licencia: licenciaDe.get(clave(d.erpEmpleado, d.fecha)) ?? null })),
        chocanConUnaLicenciaDelErp: chocan.length,
        difieren,
        porMes: [...porMes.entries()].sort().map(([m, v]) => ({ mes: m, ...v })),
        muestras,
      };
    });
  }

  /**
   * Para la pantalla: el ultimo calculo, lo que esta en el ERP, los errores
   * por motivo y el avance. Con `calcular`, corre el motor ahora (sin mandar
   * nada): sirve para ver cuantos dias irian antes de prender la opcion.
   */
  async resumen(empresaId: number, calcular = false) {
    if (calcular && !this.enCurso && erpConfigurado()) {
      const a = await leerAjusteErp(this.prisma, empresaId);
      const compania = a.compania || config.erp.compania;
      if (compania) this.estado.plan = (await this.planificar(empresaId, compania)).plan;
    }
    const [porEstado, motivos] = await Promise.all([
      this.prisma.client.erpAsistencia.groupBy({ by: ['estado'], where: { empresaId }, _count: { _all: true } }),
      this.prisma.client.erpAsistencia.groupBy({
        by: ['estado', 'ultimoError'],
        where: { empresaId, estado: { in: ['error', 'no_se_anula'] } },
        _count: { _all: true },
        orderBy: { _count: { erpEmpleado: 'desc' } },
        take: 20,
      }),
    ]);
    const cuenta = (e: string) => porEstado.find((x) => x.estado === e)?._count._all ?? 0;
    return {
      enErp: cuenta('enviada'),
      errores: cuenta('error') + cuenta('no_se_anula'),
      motivos: motivos.map((m) => ({ estado: m.estado, motivo: m.ultimoError, cantidad: m._count._all })),
      plan: this.estado.plan,
      trabajador: {
        enCurso: this.enCurso,
        pausaHasta: this.estado.pausaHasta,
        ultimoError: this.estado.ultimoError,
        ultimaVuelta: this.estado.ultimaVuelta,
        total: this.estado.total,
        hechas: this.estado.hechas,
      },
    };
  }

  /** Vuelve a intentar los dias rechazados: sin su fila, la proxima vuelta los manda (o anula) de nuevo. */
  async reintentar(empresaId: number): Promise<number> {
    const [a, b] = await this.prisma.client.$transaction([
      this.prisma.client.erpAsistencia.deleteMany({ where: { empresaId, estado: 'error' } }),
      this.prisma.client.erpAsistencia.updateMany({ where: { empresaId, estado: 'no_se_anula' }, data: { estado: 'enviada', ultimoError: null } }),
    ]);
    this.estado.pausaHasta = null;
    void this.tick();
    return a.count + b.count;
  }
}

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function limpiar(mensaje: string): string {
  return mensaje.replace(/^Error:\s*/, '').slice(0, 500);
}
