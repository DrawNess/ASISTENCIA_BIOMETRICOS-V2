import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { contactoHaciaErp, diferenciasContacto, type ContactoErp } from '@asistencia/domain';
import type { ErpEnvio } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { erpActivo, erpConfigurado } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp } from './erpnext.cliente';
import { ErpAdelantosService } from './erp-adelantos.service';

/** Lo que lleva la cola: el contacto (ADR-048) y los adelantos aprobados (ADR-059). */
export type TipoEnvio = 'contacto' | 'adelanto';

const CADA_MS = 30_000;
const POR_VUELTA = 50;
/** Espera antes de cada reintento, en minutos. Agotados, el envio queda en error. */
const ESPERAS_MIN = [1, 5, 15, 60, 180, 360, 720];

/**
 * Cola de lo que la app escribe en el ERP (ADR-048). Guardar en la app nunca
 * espera al ERP: se anota en `erp_envio` y un trabajador lo manda cada 30
 * segundos. Si el ERP no responde, reintenta con esperas cada vez mas largas;
 * si el ERP rechaza el dato, queda en error para verlo en Configuracion →
 * Integraciones. Con la integracion apagada no se anota ni se manda nada.
 * Lleva el contacto (ADR-048) y los adelantos aprobados (ADR-059).
 */
@Injectable()
export class ErpColaService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly adelantos: ErpAdelantosService,
  ) {}

  onModuleInit(): void {
    // Sin ERP en el servidor (modo independiente) no hay nada que mandar.
    if (!erpConfigurado()) return;
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /**
   * Anota el contacto de la ficha para guardarlo en su empleado del ERP. Una
   * fila por empleado del ERP: si ya habia uno pendiente, lo reemplaza con lo
   * ultimo. Devuelve si se anoto algo.
   */
  async encolarContacto(empresaId: number, empleadoId: number): Promise<boolean> {
    if (!(await erpActivo(this.prisma, empresaId))) return false;
    const v = await this.prisma.client.erpVinculo.findUnique({ where: { empleadoId } });
    if (!v?.erpEmpleado || v.empresaId !== empresaId) return false;
    const ficha = await this.prisma.client.empleadoFicha.findUnique({
      where: { empleadoId },
      include: { contactos: { orderBy: { orden: 'asc' }, take: 1 } },
    });
    if (!ficha) return false;
    const datos = contactoHaciaErp({ ...ficha, emergencia: ficha.contactos[0] ?? null });
    if (!Object.keys(datos).length) return false;
    const clave = `contacto:${v.erpEmpleado}`;
    await this.prisma.client.erpEnvio.upsert({
      where: { empresaId_clave: { empresaId, clave } },
      create: { empresaId, tipo: 'contacto', clave, erpEmpleado: v.erpEmpleado, empleadoId, datos },
      update: {
        datos,
        empleadoId,
        version: { increment: 1 },
        estado: 'pendiente',
        intentos: 0,
        ultimoError: null,
        proximoIntento: new Date(),
      },
    });
    void this.tick();
    return true;
  }

  /** Al cambiar o quitar el vinculo de una ficha, lo que ella tenia sin mandar ya no va. */
  async descartarPendientes(empleadoId: number): Promise<void> {
    await this.prisma.client.erpEnvio.deleteMany({ where: { empleadoId, estado: { not: 'enviado' } } });
  }

  /** Vuelve a intentar los envios en error (todos los de un tipo, o los indicados). */
  async reintentar(empresaId: number, ids?: number[], tipo: TipoEnvio = 'contacto'): Promise<number> {
    const r = await this.prisma.client.erpEnvio.updateMany({
      where: { empresaId, estado: 'error', ...(ids ? { id: { in: ids } } : { tipo }) },
      data: { estado: 'pendiente', intentos: 0, ultimoError: null, proximoIntento: new Date() },
    });
    if (r.count) void this.tick();
    return r.count;
  }

  /** Lo pendiente cuya hora llego se manda al ERP, de a uno. */
  async tick(): Promise<void> {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      const filas = await this.prisma.client.erpEnvio.findMany({
        where: { estado: 'pendiente', proximoIntento: { lte: new Date() } },
        orderBy: { id: 'asc' },
        take: POR_VUELTA,
      });
      const activa = new Map<number, boolean>();
      for (const f of filas) {
        if (!activa.has(f.empresaId)) activa.set(f.empresaId, await erpActivo(this.prisma, f.empresaId));
        if (activa.get(f.empresaId)) await this.enviar(f);
      }
    } catch (e) {
      this.log.error(`La cola de envios fallo: ${(e as Error).message}`);
    } finally {
      this.enCurso = false;
    }
  }

  private async enviar(f: ErpEnvio): Promise<void> {
    try {
      let resultado: { campos: string[]; documento?: string };
      if (f.tipo === 'contacto') {
        const actual = await this.erp.contactoDe(f.erpEmpleado);
        if (!actual) throw new ErrorDelErp(`${f.erpEmpleado} ya no existe en el ERP`, 404, true);
        // Solo lo que el ERP no tiene igual: no se reescribe un dato por una mayuscula.
        const cambios = diferenciasContacto(f.datos as ContactoErp, actual);
        if (Object.keys(cambios).length) await this.erp.actualizarContacto(f.erpEmpleado, cambios);
        resultado = { campos: Object.keys(cambios) };
      } else if (f.tipo === 'adelanto') {
        resultado = { campos: [], documento: await this.adelantos.mandar(f) };
      } else {
        throw new ErrorDelErp(`Tipo de envio desconocido: ${f.tipo}`, null, true);
      }
      // Si alguien lo cambio mientras viajaba, la version subio: queda pendiente con lo nuevo.
      await this.prisma.client.erpEnvio.updateMany({
        where: { id: f.id, version: f.version },
        data: { estado: 'enviado', enviado: new Date(), intentos: f.intentos + 1, ultimoError: null, resultado },
      });
      if (resultado.campos.length) this.log.log(`Contacto de ${f.erpEmpleado} guardado en el ERP: ${resultado.campos.join(', ')}`);
    } catch (e) {
      const permanente = e instanceof ErrorDelErp && e.permanente;
      const intentos = f.intentos + 1;
      const texto = (e as Error).message.replace(/^Error:\s*/, '');
      // Si el ERP rechazo el dato, se dice asi: lo que falta se arregla alla.
      const mensaje = permanente && e.estadoHttp ? `El ERP no lo acepto: ${texto}` : texto;
      const agotado = permanente || intentos > ESPERAS_MIN.length;
      const espera = ESPERAS_MIN[Math.min(intentos, ESPERAS_MIN.length) - 1]!;
      await this.prisma.client.erpEnvio.updateMany({
        where: { id: f.id, version: f.version },
        data: {
          intentos,
          ultimoError: mensaje.slice(0, 500),
          estado: agotado ? 'error' : 'pendiente',
          proximoIntento: new Date(Date.now() + espera * 60_000),
        },
      });
      this.log.warn(`No se pudo mandar ${f.clave} (intento ${intentos}${agotado ? ', queda en error' : ''}): ${mensaje}`);
    }
  }

  /** Para la pantalla, de un tipo: cuantos hay en cada estado, los que fallaron, los que esperan y los ultimos enviados. */
  async resumen(empresaId: number, tipo: TipoEnvio = 'contacto') {
    const [porEstado, errores, pendientes, enviados] = await Promise.all([
      this.prisma.client.erpEnvio.groupBy({ by: ['estado'], where: { empresaId, tipo }, _count: { _all: true } }),
      this.prisma.client.erpEnvio.findMany({ where: { empresaId, tipo, estado: 'error' }, orderBy: { id: 'asc' }, take: 100 }),
      this.prisma.client.erpEnvio.findMany({ where: { empresaId, tipo, estado: 'pendiente' }, orderBy: { id: 'asc' }, take: 100 }),
      this.prisma.client.erpEnvio.findMany({
        where: { empresaId, tipo, estado: 'enviado' },
        orderBy: { enviado: 'desc' },
        take: 10,
      }),
    ]);
    const ids = [...new Set([...errores, ...pendientes, ...enviados].map((f) => f.empleadoId).filter((x): x is number => x !== null))];
    const nombres = new Map(
      (
        await this.prisma.client.empleado.findMany({
          where: { id: { in: ids } },
          select: { id: true, nombre: true, pin: true, sucursal: { select: { codigo: true } } },
        })
      ).map((e) => [e.id, `${e.nombre} (${e.sucursal.codigo}-${e.pin})`]),
    );
    const fila = (f: ErpEnvio) => ({
      id: f.id,
      tipo: f.tipo,
      erpEmpleado: f.erpEmpleado,
      ficha: f.empleadoId ? (nombres.get(f.empleadoId) ?? null) : null,
      campos: Object.keys((f.datos ?? {}) as object),
      cambiados: ((f.resultado as { campos?: string[] } | null)?.campos ?? null),
      documento: (f.resultado as { documento?: string } | null)?.documento ?? null,
      intentos: f.intentos,
      ultimoError: f.ultimoError,
      proximoIntento: f.proximoIntento,
      creado: f.creado,
      enviado: f.enviado,
    });
    const cuenta = (estado: string) => porEstado.find((x) => x.estado === estado)?._count._all ?? 0;
    return {
      resumen: { pendientes: cuenta('pendiente'), errores: cuenta('error'), enviados: cuenta('enviado') },
      errores: errores.map(fila),
      pendientes: pendientes.map(fila),
      enviados: enviados.map(fila),
    };
  }
}
