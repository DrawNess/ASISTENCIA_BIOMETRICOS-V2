import { ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import { equipoParaErp, horaParaErp } from '@asistencia/domain';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp, type CheckinErp } from './erpnext.cliente';

const CADA_MS = 30_000;
/** Marcas por pedido al ERP (el ERP acepta hasta 200). */
const TANDA = 100;
/** Cuanto trabaja cada vuelta antes de soltar; si queda algo, sigue enseguida. */
const PRESUPUESTO_MS = 25_000;
const BORRAR_POR_VUELTA = 50;
/** Entre una tanda y la siguiente: con el historial por delante, el ERP sigue atendiendo a los demas. */
const PAUSA_ENTRE_TANDAS_MS = 400;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Si el ERP no responde, espera antes de volver a probar, en minutos. */
const ESPERAS_MIN = [1, 5, 15, 60];

interface MarcaPendiente {
  id: number;
  empleado_id: number;
  erp_empleado: string;
  punch_time: Date;
  origen: string;
  sucursal: string;
  alias: string | null;
  sn: string | null;
  latitud: number | null;
  longitud: number | null;
}

interface MarcaParaBorrar {
  marcacion_id: number;
  erp_empleado: string;
  erp_checkin: string | null;
  estado: string;
}

/**
 * Las marcas al ERP (ADR-049), como Employee Checkin: todo el historial de
 * las fichas vinculadas y despues cada marca nueva, sin importar de donde
 * entro (receptor, a mano). No hay aviso por marca: el trabajador compara las
 * marcas con `erp_marca` (lo ya enviado) cada 30 segundos.
 * - Marca de ficha vinculada sin fila → se manda, en tandas de 100.
 * - Fila cuya marca ya no existe (se borro) o cuya ficha ya no va a esa
 *   persona del ERP (se cambio o quito el vinculo) → se borra del ERP.
 * - El ERP rechaza una marca → queda en error con el motivo, sin reintentar
 *   sola. El ERP no responde → se espera y se vuelve a probar.
 * Con la integracion o la opcion apagadas no se manda ni se borra nada.
 */
@Injectable()
export class ErpMarcasService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private enCurso = false;
  private fallos = 0;
  /** Para la pantalla: como le va al trabajador. */
  private estado: { pausaHasta: Date | null; ultimoError: string | null; ultimaVuelta: Date | null; mandadas: number; borradas: number } = {
    pausaHasta: null,
    ultimoError: null,
    ultimaVuelta: null,
    mandadas: 0,
    borradas: 0,
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<void> {
    if (this.enCurso || (this.estado.pausaHasta && this.estado.pausaHasta > new Date())) return;
    this.enCurso = true;
    const inicio = Date.now();
    let quedaTrabajo = false;
    try {
      const ajustes = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of ajustes) {
        const a = await leerAjusteErp(this.prisma, empresaId);
        if (!a.activa || !a.marcas) continue;
        const empresa = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
        const zona = empresa?.timezone ?? 'America/La_Paz';
        // Primero lo que hay que sacar del ERP (asi una ficha que cambio de persona no queda en las dos).
        let n = 0;
        do {
          n = await this.borrarVuelta(empresaId);
          this.estado.borradas += n;
        } while (n > 0 && Date.now() - inicio < PRESUPUESTO_MS);
        do {
          n = await this.mandarTanda(empresaId, zona);
          this.estado.mandadas += n;
          if (n > 0) await esperar(PAUSA_ENTRE_TANDAS_MS);
        } while (n > 0 && Date.now() - inicio < PRESUPUESTO_MS);
        if (n > 0) quedaTrabajo = true;
      }
      this.fallos = 0;
      this.estado.pausaHasta = null;
      this.estado.ultimoError = null;
    } catch (e) {
      // El ERP no responde (o fallo algo que no es de una marca): se espera y se vuelve a probar.
      this.fallos++;
      const espera = ESPERAS_MIN[Math.min(this.fallos, ESPERAS_MIN.length) - 1]!;
      this.estado.pausaHasta = new Date(Date.now() + espera * 60_000);
      this.estado.ultimoError = (e as Error).message.slice(0, 300);
      this.log.warn(`Marcas al ERP en pausa ${espera} min: ${(e as Error).message}`);
    } finally {
      this.estado.ultimaVuelta = new Date();
      this.enCurso = false;
    }
    // Con el historial por delante no se espera la proxima vuelta: se sigue.
    if (quedaTrabajo) setTimeout(() => void this.tick(), 500);
  }

  /** Marcas de fichas vinculadas que el ERP todavia no tiene, de la mas vieja a la mas nueva. */
  private pendientes(empresaId: number, limite: number) {
    return this.prisma.client.$queryRaw<MarcaPendiente[]>(Prisma.sql`
      SELECT m.id, m.empleado_id, v.erp_empleado, m.punch_time, m.origen::text AS origen,
             COALESCE(sd.codigo, se.codigo) AS sucursal, d.alias, d.sn, mm.latitud, mm.longitud
      FROM marcacion m
      JOIN erp_vinculo v ON v.empleado_id = m.empleado_id AND v.erp_empleado IS NOT NULL
      JOIN empleado e ON e.id = m.empleado_id
      JOIN sucursal se ON se.id = e.sucursal_id
      LEFT JOIN dispositivo d ON d.id = m.dispositivo_id
      LEFT JOIN sucursal sd ON sd.id = d.sucursal_id
      LEFT JOIN marca_movil mm ON mm.marcacion_id = m.id
      LEFT JOIN erp_marca x ON x.marcacion_id = m.id
      WHERE m.empresa_id = ${empresaId} AND x.marcacion_id IS NULL
      ORDER BY m.punch_time, m.id
      LIMIT ${limite}`);
  }

  private async mandarTanda(empresaId: number, zona: string): Promise<number> {
    const marcas = await this.pendientes(empresaId, TANDA);
    if (!marcas.length) return 0;
    const docs = marcas.map((m) => this.checkin(m, zona));
    try {
      const nombres = await this.erp.crearCheckins(docs);
      await this.prisma.client.erpMarca.createMany({
        data: marcas.map((m, i) => ({
          marcacionId: m.id,
          empresaId,
          empleadoId: m.empleado_id,
          erpEmpleado: m.erp_empleado,
          erpCheckin: nombres[i] ?? null,
          estado: 'enviada',
        })),
        skipDuplicates: true,
      });
    } catch (e) {
      if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
      // El ERP rechazo alguna y no guardo ninguna: de a una, para saber cual.
      for (const [i, m] of marcas.entries()) await this.mandarUna(empresaId, m, docs[i]!);
    }
    return marcas.length;
  }

  private async mandarUna(empresaId: number, m: MarcaPendiente, doc: CheckinErp): Promise<void> {
    const fila = { marcacionId: m.id, empresaId, empleadoId: m.empleado_id, erpEmpleado: m.erp_empleado };
    try {
      const nombre = await this.erp.crearCheckin(doc);
      await this.prisma.client.erpMarca.create({ data: { ...fila, erpCheckin: nombre, estado: 'enviada' } });
    } catch (e) {
      if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
      // Ya estaba (una respuesta que se perdio, u otra ficha de la misma persona a la misma hora): se usa esa.
      const existente = await this.erp.checkinExistente(doc.employee, doc.time);
      await this.prisma.client.erpMarca.create({
        data: existente
          ? { ...fila, erpCheckin: existente, estado: 'enviada' }
          : { ...fila, erpCheckin: null, estado: 'error', ultimoError: e.message.replace(/^Error:\s*/, '').slice(0, 500) },
      });
    }
  }

  /** Lo que el ERP tiene de mas: marcas borradas en la app, o de fichas que ya no van a esa persona. */
  private async borrarVuelta(empresaId: number): Promise<number> {
    const filas = await this.prisma.client.$queryRaw<MarcaParaBorrar[]>(Prisma.sql`
      SELECT x.marcacion_id, x.erp_empleado, x.erp_checkin, x.estado
      FROM erp_marca x
      LEFT JOIN marcacion m ON m.id = x.marcacion_id
      LEFT JOIN erp_vinculo v ON v.empleado_id = m.empleado_id
      WHERE x.empresa_id = ${empresaId} AND x.estado <> 'no_se_borra'
        AND (m.id IS NULL OR v.erp_empleado IS DISTINCT FROM x.erp_empleado)
      LIMIT ${BORRAR_POR_VUELTA}`);
    for (const f of filas) {
      if (f.erp_checkin) {
        // Si otra marca apunta al mismo registro del ERP (misma persona, misma hora), el registro se queda.
        const compartido = await this.prisma.client.erpMarca.count({
          where: { erpCheckin: f.erp_checkin, marcacionId: { not: f.marcacion_id } },
        });
        if (!compartido) {
          try {
            await this.erp.borrarCheckin(f.erp_checkin, f.erp_empleado);
          } catch (e) {
            if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
            await this.prisma.client.erpMarca.update({
              where: { marcacionId: f.marcacion_id },
              data: { estado: 'no_se_borra', ultimoError: e.message.replace(/^Error:\s*/, '').slice(0, 500) },
            });
            continue;
          }
        }
      }
      await this.prisma.client.erpMarca.delete({ where: { marcacionId: f.marcacion_id } });
    }
    return filas.length;
  }

  /**
   * Realinear con el ERP (ADR-121). Cada marca de una ficha vinculada se busca en el
   * ERP por persona y hora (el ERP no admite dos iguales): si esta, se anota ese
   * registro; si no, queda sin fila y el trabajador de siempre la manda, de la mas
   * vieja a la mas nueva. Lo que el ERP tiene y la app no, no se toca. Con `aplicar`
   * en falso solo lee y devuelve lo que cambiaria.
   */
  async realinear(empresaId: number, aplicar: boolean) {
    if (this.enCurso) throw new ConflictException('Las marcas se están mandando ahora: prueba en un momento');
    this.enCurso = true;
    try {
      const empresa = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
      const zona = empresa?.timezone ?? 'America/La_Paz';
      const [usuario, enErp, marcas, guardadas] = await Promise.all([
        this.erp.usuarioConectado(),
        this.erp.todos<{ name: string; employee: string; employee_name: string | null; time: string; device_id: string | null; owner: string }>(
          'Employee Checkin',
          ['name', 'employee', 'employee_name', 'time', 'device_id', 'owner'],
        ),
        this.prisma.client.$queryRaw<Array<{ id: number; empleado_id: number; erp_empleado: string; punch_time: Date; erp_checkin: string | null }>>(Prisma.sql`
          SELECT m.id, m.empleado_id, v.erp_empleado, m.punch_time, x.erp_checkin
          FROM marcacion m
          JOIN erp_vinculo v ON v.empleado_id = m.empleado_id AND v.erp_empleado IS NOT NULL
          LEFT JOIN erp_marca x ON x.marcacion_id = m.id
          WHERE m.empresa_id = ${empresaId}
          ORDER BY m.punch_time, m.id`),
        this.prisma.client.erpMarca.count({ where: { empresaId } }),
      ]);
      const clave = (empleado: string, hora: string) => `${empleado}|${hora.slice(0, 19)}`;
      const delErp = new Map(enErp.map((x) => [clave(x.employee, String(x.time)), x.name]));
      const usadas = new Set<string>();
      const adoptadas: Array<{ marcacionId: number; empresaId: number; empleadoId: number; erpEmpleado: string; erpCheckin: string; estado: string }> = [];
      let otroDocumento = 0;
      let primera: string | null = null;
      let ultima: string | null = null;
      const porMes = new Map<string, number>();
      for (const m of marcas) {
        const hora = horaParaErp(m.punch_time, zona);
        const nombre = delErp.get(clave(m.erp_empleado, hora));
        if (nombre) {
          adoptadas.push({ marcacionId: m.id, empresaId, empleadoId: m.empleado_id, erpEmpleado: m.erp_empleado, erpCheckin: nombre, estado: 'enviada' });
          usadas.add(nombre);
          if (m.erp_checkin !== nombre) otroDocumento++;
        } else {
          primera ??= hora;
          ultima = hora;
          porMes.set(hora.slice(0, 7), (porMes.get(hora.slice(0, 7)) ?? 0) + 1);
        }
      }
      if (aplicar) {
        const tandas: (typeof adoptadas)[] = [];
        for (let i = 0; i < adoptadas.length; i += 5000) tandas.push(adoptadas.slice(i, i + 5000));
        await this.prisma.client.$transaction([
          this.prisma.client.erpMarca.deleteMany({ where: { empresaId } }),
          ...tandas.map((t) => this.prisma.client.erpMarca.createMany({ data: t, skipDuplicates: true })),
        ]);
        this.estado.pausaHasta = null;
      }
      return {
        enLaApp: marcas.length,
        guardadasComoEnviadas: guardadas,
        enElErp: enErp.length,
        yaEstanEnElErp: adoptadas.length,
        apuntabanAOtroDocumento: otroDocumento,
        porMandar: marcas.length - adoptadas.length,
        primeraPorMandar: primera,
        ultimaPorMandar: ultima,
        porMandarPorMes: [...porMes.entries()].sort().map(([mes, cuantas]) => ({ mes, cuantas })),
        delErpQueLaAppNoTiene: enErp.length - usadas.size,
        // Lo que el ERP tiene y la app no: si lo creo la cuenta de la app, se puede decidir (borrar o traer).
        sobrantes: enErp
          .filter((x) => !usadas.has(x.name))
          .map((x) => ({
            nombre: x.name,
            persona: x.employee,
            personaNombre: x.employee_name,
            hora: String(x.time).slice(0, 19),
            equipo: x.device_id,
            deLaApp: x.owner === usuario,
          })),
      };
    } finally {
      this.enCurso = false;
    }
  }

  /**
   * Lo que se decidio de las marcas que el ERP tiene y la app no (ADR-121): borrarlas del ERP, o
   * traerlas a la app como marca a mano anotada como ya enviada. Solo las que creo la cuenta de la
   * app y la app no tiene anotadas; las demas se saltan con el motivo.
   */
  async resolverSobrantes(empresaId: number, usuarioId: number, d: { borrar: string[]; traer: string[] }) {
    if (this.enCurso) throw new ConflictException('Las marcas se están mandando ahora: prueba en un momento');
    this.enCurso = true;
    const r = { borradas: 0, traidas: 0, saltadas: [] as Array<{ nombre: string; motivo: string }> };
    try {
      const nombres = [...new Set([...d.borrar, ...d.traer])];
      if (!nombres.length) return r;
      const [usuario, empresa, anotadas] = await Promise.all([
        this.erp.usuarioConectado(),
        this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } }),
        this.prisma.client.erpMarca.findMany({ where: { empresaId, erpCheckin: { in: nombres } }, select: { erpCheckin: true } }),
      ]);
      const zona = empresa?.timezone ?? 'America/La_Paz';
      const yaAnotada = new Set(anotadas.map((a) => a.erpCheckin));
      const docs = new Map<string, { name: string; employee: string; time: string; owner: string }>();
      for (let i = 0; i < nombres.length; i += 200) {
        const parte = await this.erp.lista<{ name: string; employee: string; time: string; owner: string }>(
          'Employee Checkin',
          ['name', 'employee', 'time', 'owner'],
          [['name', 'in', nombres.slice(i, i + 200)]],
          200,
        );
        for (const x of parte) docs.set(x.name, x);
      }
      const saltar = (nombre: string, motivo: string) => r.saltadas.push({ nombre, motivo });
      const valida = (nombre: string) => {
        const x = docs.get(nombre);
        if (!x) return saltar(nombre, 'ya no está en el ERP'), null;
        if (x.owner !== usuario) return saltar(nombre, 'no la creó la app: no se toca'), null;
        if (yaAnotada.has(nombre)) return saltar(nombre, 'la app ya la tiene'), null;
        return x;
      };
      for (const nombre of d.borrar) {
        const x = valida(nombre);
        if (!x) continue;
        if (await this.erp.borrarCheckin(x.name, x.employee)) r.borradas++;
      }
      for (const nombre of d.traer) {
        const x = valida(nombre);
        if (!x) continue;
        // La ficha activa de esa persona; si tiene varias, la que marco ultimo.
        const fichas = await this.prisma.client.erpVinculo.findMany({
          where: { empresaId, erpEmpleado: x.employee, empleado: { activo: true } },
          select: { empleadoId: true, empleado: { select: { pin: true } } },
        });
        if (!fichas.length) {
          saltar(nombre, 'esa persona no tiene una ficha activa en la app');
          continue;
        }
        const ultimas = await this.prisma.client.marcacion.groupBy({
          by: ['empleadoId'],
          where: { empleadoId: { in: fichas.map((f) => f.empleadoId) } },
          _max: { punchTime: true },
        });
        const cuando = (id: number) => ultimas.find((u) => u.empleadoId === id)?._max.punchTime?.getTime() ?? 0;
        const ficha = [...fichas].sort((a, b) => cuando(b.empleadoId) - cuando(a.empleadoId))[0]!;
        const local = String(x.time).slice(0, 19);
        const [fecha = '', hora = ''] = local.split(' ');
        const [y = 0, mo = 1, dia = 1] = fecha.split('-').map(Number);
        const [h = 0, mi = 0, s = 0] = hora.split(':').map(Number);
        const punchTime = new Date(new TZDate(y, mo - 1, dia, h, mi, s, zona).getTime());
        const punchLocal = new Date(`${fecha}T${hora}Z`);
        const igual = await this.prisma.client.marcacion.findFirst({ where: { empleadoId: ficha.empleadoId, punchLocal }, select: { id: true } });
        await this.prisma.client.$transaction(async (db) => {
          const m =
            igual ??
            (await db.marcacion.create({
              data: {
                empresaId,
                empleadoId: ficha.empleadoId,
                dispositivoId: null,
                pinRaw: ficha.empleado.pin,
                punchTime,
                punchLocal,
                origen: 'manual',
                motivo: `Traída del ERP (${x.name})`,
                creadoPorId: usuarioId,
              },
              select: { id: true },
            }));
          await db.erpMarca.upsert({
            where: { marcacionId: m.id },
            create: { marcacionId: m.id, empresaId, empleadoId: ficha.empleadoId, erpEmpleado: x.employee, erpCheckin: x.name, estado: 'enviada' },
            update: { erpEmpleado: x.employee, erpCheckin: x.name, estado: 'enviada', ultimoError: null },
          });
          await db.auditoria.create({
            data: {
              empresaId,
              usuarioId,
              accion: 'marca.crear_manual',
              entidad: 'marcacion',
              entidadId: String(m.id),
              despues: { empleadoId: ficha.empleadoId, fecha, hora, motivo: `Traída del ERP (${x.name})`, erpCheckin: x.name },
            },
          });
        });
        r.traidas++;
      }
      return r;
    } finally {
      this.enCurso = false;
    }
  }

  private checkin(m: MarcaPendiente, zona: string): CheckinErp {
    return {
      doctype: 'Employee Checkin',
      employee: m.erp_empleado,
      time: horaParaErp(m.punch_time, zona),
      device_id: equipoParaErp({ sucursal: m.sucursal, origen: m.origen, alias: m.alias, sn: m.sn }),
      skip_auto_attendance: 1,
      ...(m.latitud !== null && m.longitud !== null ? { latitude: m.latitud, longitude: m.longitud } : {}),
    };
  }

  /** Para la pantalla: cuantas hay, cuantas estan en el ERP, cuantas faltan y los motivos de los errores. */
  async resumen(empresaId: number) {
    const [[totales], errores] = await Promise.all([
      this.prisma.client.$queryRaw<Array<{ total: bigint; enviadas: bigint; errores: bigint; por_mandar: bigint; por_borrar: bigint }>>(Prisma.sql`
        SELECT
          (SELECT count(*) FROM marcacion m JOIN erp_vinculo v ON v.empleado_id = m.empleado_id AND v.erp_empleado IS NOT NULL
            WHERE m.empresa_id = ${empresaId}) AS total,
          (SELECT count(*) FROM erp_marca WHERE empresa_id = ${empresaId} AND estado = 'enviada') AS enviadas,
          (SELECT count(*) FROM erp_marca WHERE empresa_id = ${empresaId} AND estado IN ('error', 'no_se_borra')) AS errores,
          (SELECT count(*) FROM marcacion m JOIN erp_vinculo v ON v.empleado_id = m.empleado_id AND v.erp_empleado IS NOT NULL
            LEFT JOIN erp_marca x ON x.marcacion_id = m.id WHERE m.empresa_id = ${empresaId} AND x.marcacion_id IS NULL) AS por_mandar,
          (SELECT count(*) FROM erp_marca x LEFT JOIN marcacion m ON m.id = x.marcacion_id
            LEFT JOIN erp_vinculo v ON v.empleado_id = m.empleado_id
            WHERE x.empresa_id = ${empresaId} AND x.estado <> 'no_se_borra'
              AND (m.id IS NULL OR v.erp_empleado IS DISTINCT FROM x.erp_empleado)) AS por_borrar`),
      this.prisma.client.erpMarca.groupBy({
        by: ['estado', 'ultimoError'],
        where: { empresaId, estado: { in: ['error', 'no_se_borra'] } },
        _count: { _all: true },
        orderBy: { _count: { marcacionId: 'desc' } },
        take: 20,
      }),
    ]);
    return {
      total: Number(totales?.total ?? 0),
      enviadas: Number(totales?.enviadas ?? 0),
      errores: Number(totales?.errores ?? 0),
      porMandar: Number(totales?.por_mandar ?? 0),
      porBorrar: Number(totales?.por_borrar ?? 0),
      motivos: errores.map((x) => ({ estado: x.estado, motivo: x.ultimoError, cantidad: x._count._all })),
      trabajador: { ...this.estado, enCurso: this.enCurso },
    };
  }

  /** Vuelve a intentar las rechazadas: sin su fila, la proxima vuelta las manda (o las borra) de nuevo. */
  async reintentar(empresaId: number): Promise<number> {
    const [a, b] = await this.prisma.client.$transaction([
      this.prisma.client.erpMarca.deleteMany({ where: { empresaId, estado: 'error' } }),
      this.prisma.client.erpMarca.updateMany({ where: { empresaId, estado: 'no_se_borra' }, data: { estado: 'enviada', ultimoError: null } }),
    ]);
    this.estado.pausaHasta = null;
    void this.tick();
    return a.count + b.count;
  }

  /** Cuantas marcas de cada ficha estan en el ERP (para avisar antes de cambiar un vinculo). */
  async enviadasPorFicha(empresaId: number): Promise<Map<number, number>> {
    const filas = await this.prisma.client.erpMarca.groupBy({
      by: ['empleadoId'],
      where: { empresaId, estado: 'enviada' },
      _count: { _all: true },
    });
    return new Map(filas.map((x) => [x.empleadoId, x._count._all]));
  }
}
