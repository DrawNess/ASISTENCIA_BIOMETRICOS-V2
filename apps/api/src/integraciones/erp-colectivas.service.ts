import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { leerColectivasErp, tramosSinAsueto, type ColectivasErp } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService } from '../reportes/reportes.service';
import { VacacionesService } from '../vacaciones/vacaciones.service';
import { ErpnextCliente } from './erpnext.cliente';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import {
  CLAVE_COPIA_COLECTIVAS,
  CLAVE_ESTADO_COLECTIVAS,
  leerCopiaColectivas,
  leerEstadoColectivas,
  type CopiaColectivas,
  type EstadoColectivas,
  type ResultadoColectivas,
} from './colectivas-copia';

const CADA_MS = 5 * 60_000;
const ACTIVOS = ['solicitado', 'aprobado_jefe', 'aprobado'] as const;

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Las vacaciones colectivas del ERP (2026-11-18). Gerencia General las aprueba en el ERP con
 * las personas que entran; la app las registra como sus colectivas de siempre (ADR-060): un
 * permiso de vacacion aprobado por persona, que gasta su saldo (sin saldo, queda prestado) y
 * va al ERP como licencia «Vacación» por el envio de permisos. No cuentan los feriados, los
 * asuetos ni los dias libres de cada uno (los dias habiles de la app), y se saltan los dias
 * que la persona ya tiene con otro permiso, los que marco (trabajo), los de antes de su
 * ingreso y los de una que RR.HH. le elimino (2026-12-09). La que el ERP deja de publicar se anulo: sus
 * permisos se cancelan, salen del saldo y sus licencias se anulan.
 */
@Injectable()
export class ErpColectivasService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly reportes: ReportesService,
    private readonly vacaciones: VacacionesService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 70_000);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<void> {
    if (this.enCurso) return;
    this.enCurso = true;
    try {
      const empresas = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of empresas) if ((await leerAjusteErp(this.prisma, empresaId)).activa) await this.traer(empresaId);
    } catch (e) {
      this.log.error(`Las vacaciones colectivas no se pudieron consultar: ${(e as Error).message}`);
    } finally {
      this.enCurso = false;
    }
  }

  /** Para la pantalla: las colectivas del ERP, lo registrado en la app y la ultima consulta. */
  async resumen(empresaId: number) {
    const [copia, estado, enApp] = await Promise.all([
      leerCopiaColectivas(this.prisma, empresaId),
      leerEstadoColectivas(this.prisma, empresaId),
      this.prisma.client.vacacionColectiva.findMany({
        where: { empresaId, erpId: { not: null } },
        select: { erpId: true, anulada: true, _count: { select: { permisos: { where: { estado: 'aprobado' } } } } },
      }),
    ]);
    const deApp = new Map(enApp.map((c) => [c.erpId!, c]));
    return {
      estado,
      version: copia?.colectivas.version ?? null,
      recibido: copia?.recibido ?? null,
      registrada: copia?.registrada ?? null,
      reglas: copia?.colectivas.reglas ?? null,
      colectivas: (copia?.colectivas.colectivas ?? [])
        .map((c) => ({
          id: c.id,
          nombre: c.nombre,
          detalle: c.detalle,
          desde: c.desde,
          hasta: c.hasta,
          regularizacion: c.regularizacion,
          personas: c.empleados.length,
          conPermiso: deApp.get(c.id)?._count.permisos ?? 0,
          aprobadoPor: c.aprobadoPor,
          aprobadoEn: c.aprobadoEn,
        }))
        .sort((a, b) => b.desde.localeCompare(a.desde)),
    };
  }

  /** Consulta el ERP y registra lo nuevo. `forzar`: vuelve a pasar la lista aunque no haya cambiado. Nunca lanza. */
  async traer(empresaId: number, forzar = false): Promise<EstadoColectivas> {
    let copia = await leerCopiaColectivas(this.prisma, empresaId);
    const previo = await leerEstadoColectivas(this.prisma, empresaId);
    const consultado = new Date().toISOString();
    const version = copia?.colectivas.version ?? null;
    let estado: EstadoColectivas;
    try {
      const r = await this.erp.colectivas(version);
      if (r === null) {
        estado = { consultado, ok: false, error: 'Este ERP todavía no publica las vacaciones colectivas', version, ultimo: previo?.ultimo ?? null };
      } else {
        const leido = leerColectivasErp(r);
        if (!leido.ok) {
          this.log.warn(`Las vacaciones colectivas del ERP no se tomaron: ${leido.error}`);
          estado = { consultado, ok: false, error: `El ERP mandó algo que no se pudo leer: ${leido.error}`, version, ultimo: previo?.ultimo ?? null };
        } else {
          if (!leido.sinCambios) {
            copia = { colectivas: leido.colectivas, recibido: consultado, registrada: null };
            await this.guardarCopia(empresaId, copia);
          }
          let ultimo = previo?.ultimo ?? null;
          if (copia && (forzar || copia.registrada !== copia.colectivas.version)) {
            ultimo = await this.registrar(empresaId, copia.colectivas);
            await this.guardarCopia(empresaId, { ...copia, registrada: copia.colectivas.version });
          }
          estado = { consultado, ok: true, error: null, version: copia?.colectivas.version ?? null, ultimo };
        }
      }
    } catch (e) {
      estado = { consultado, ok: false, error: (e as Error).message, version, ultimo: previo?.ultimo ?? null };
      if (previo?.error !== estado.error) this.log.warn(`Vacaciones colectivas del ERP: ${estado.error}`);
    }
    const valor = JSON.parse(JSON.stringify(estado));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_COLECTIVAS } },
      create: { empresaId, clave: CLAVE_ESTADO_COLECTIVAS, valor },
      update: { valor },
    });
    return estado;
  }

  private async guardarCopia(empresaId: number, copia: CopiaColectivas): Promise<void> {
    const valor = JSON.parse(JSON.stringify(copia));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_COLECTIVAS } },
      create: { empresaId, clave: CLAVE_COPIA_COLECTIVAS, valor },
      update: { valor },
    });
  }

  /** Pasa la lista del ERP a la app: crea lo que falta y anula lo que el ERP ya no publica. */
  private async registrar(empresaId: number, lista: ColectivasErp): Promise<ResultadoColectivas> {
    const db = this.prisma.client;
    const r: ResultadoColectivas = { cuando: new Date().toISOString(), nuevas: 0, anuladas: 0, permisos: 0, permisosAnulados: 0, sinFicha: [] };
    const [vinculos, enApp, autor, cfg] = await Promise.all([
      db.erpVinculo.findMany({
        where: { empresaId, erpEmpleado: { not: null } },
        select: { empleadoId: true, erpEmpleado: true, empleado: { select: { activo: true } } },
        orderBy: { empleadoId: 'asc' },
      }),
      db.vacacionColectiva.findMany({ where: { empresaId, erpId: { not: null } } }),
      // El permiso pide quien lo registro: la primera cuenta admin, como cuando RR.HH. registra una colectiva.
      db.usuario.findFirst({ where: { empresaId, rol: 'admin', activo: true }, orderBy: { id: 'asc' }, select: { id: true } }),
      this.vacaciones.config(empresaId),
    ]);
    if (!autor) throw new Error('La empresa no tiene una cuenta admin activa para registrar las colectivas');
    // Una persona del ERP con varias fichas (una vieja inactiva, otra de otra sucursal): la
    // vacacion va en una sola, la activa; es la que manda sus dias al ERP.
    const empleadoDe = new Map<string, number>();
    for (const v of [...vinculos].sort((a, b) => Number(a.empleado.activo) - Number(b.empleado.activo))) empleadoDe.set(v.erpEmpleado!, v.empleadoId);
    const sinFicha = new Set<string>();
    const ahora = new Date();
    // Las que RR.HH. elimino a mano (2026-12-09) no se vuelven a crear: sus dias cuentan como ya tenidos.
    const eliminados = (
      await db.auditoria.findMany({ where: { empresaId, entidad: 'permiso', accion: 'permiso.eliminar' }, select: { entidadId: true } })
    )
      .map((a) => Number(a.entidadId))
      .filter(Number.isInteger);

    for (const c of lista.colectivas) {
      let colectiva = enApp.find((x) => x.erpId === c.id) ?? null;
      if (colectiva?.anulada) continue;
      if (!colectiva) {
        colectiva = await db.vacacionColectiva.create({
          data: {
            empresaId,
            fechaDesde: new Date(`${c.desde}T00:00:00Z`),
            fechaHasta: new Date(`${c.hasta}T00:00:00Z`),
            medioDia: false,
            motivo: c.nombre,
            comunicado: `${c.id}${c.detalle ? ` · ${c.detalle}` : ''}`.slice(0, 300),
            sucursalIds: [],
            creadoPorId: null,
            erpId: c.id,
          },
        });
        r.nuevas++;
      }
      const ids: number[] = [];
      for (const e of c.empleados) {
        const id = empleadoDe.get(e);
        if (id === undefined) sinFicha.add(e);
        else ids.push(id);
      }
      // Lo que quedo en una ficha que ya no es la de esa persona (se desactivo) se cancela.
      const deMas = await db.permiso.updateMany({
        where: { colectivaId: colectiva.id, estado: 'aprobado', empleadoId: { notIn: ids } },
        data: { estado: 'cancelado' },
      });
      r.permisosAnulados += deMas.count;
      if (!ids.length) continue;
      const [otros, marcas, fichas] = await Promise.all([
        db.permiso.findMany({
          where: {
            empresaId,
            empleadoId: { in: ids },
            OR: [{ estado: { in: [...ACTIVOS] } }, { colectivaId: colectiva.id, id: { in: eliminados } }],
            fechaDesde: { lte: colectiva.fechaHasta },
            fechaHasta: { gte: colectiva.fechaDesde },
          },
          select: { empleadoId: true, fechaDesde: true, fechaHasta: true },
        }),
        db.marcacion.findMany({
          where: { empresaId, empleadoId: { in: ids }, punchLocal: { gte: colectiva.fechaDesde, lt: new Date(colectiva.fechaHasta.getTime() + 86_400_000) } },
          select: { empleadoId: true, punchLocal: true },
        }),
        db.empleadoFicha.findMany({ where: { empleadoId: { in: ids } }, select: { empleadoId: true, fechaIngreso: true } }),
      ]);
      // Antes de su ingreso no trabajaba aca: esos dias no son vacacion (2026-12-09).
      const ingresoDe = new Map(fichas.filter((f) => f.fechaIngreso).map((f) => [f.empleadoId, iso(f.fechaIngreso!)]));
      // Quien marco ese dia trabajo: no se le da vacacion (el ERP rechazaria la licencia sobre su asistencia).
      const marco = new Set(marcas.map((m) => `${m.empleadoId}|${iso(m.punchLocal)}`));
      // Por persona, los dias que todavia no tiene: ni por esta colectiva, ni por otro permiso, ni trabajados.
      const tramos = ids.flatMap((empleadoId) => {
        const suyos = otros.filter((p) => p.empleadoId === empleadoId);
        const ingreso = ingresoDe.get(empleadoId);
        const tiene = (f: string) =>
          (!!ingreso && f < ingreso) || marco.has(`${empleadoId}|${f}`) || suyos.some((p) => iso(p.fechaDesde) <= f && iso(p.fechaHasta) >= f);
        return tramosSinAsueto(c.desde, c.hasta, tiene).map((t) => ({ empleadoId, ...t }));
      });
      if (!tramos.length) continue;
      // Sin dias habiles (todo libre, feriado o asueto) no hace falta permiso.
      const habiles = await this.reportes.diasHabilesLote(empresaId, tramos, cfg.diasHabiles);
      const crear = tramos.filter((_, i) => (habiles[i] ?? 0) > 0);
      if (!crear.length) continue;
      await db.permiso.createMany({
        data: crear.map((t) => ({
          empresaId,
          empleadoId: t.empleadoId,
          tipo: 'vacacion' as const,
          fechaDesde: new Date(`${t.desde}T00:00:00Z`),
          fechaHasta: new Date(`${t.hasta}T00:00:00Z`),
          medioDia: false,
          motivo: `Vacación colectiva: ${c.nombre}`,
          estado: 'aprobado' as const,
          solicitadoPorId: autor.id,
          aprobadoRrhhEn: ahora,
          documento: 'colectiva',
          documentoDetalle: colectiva!.comunicado,
          colectivaId: colectiva!.id,
        })),
      });
      r.permisos += crear.length;
    }

    // La que el ERP ya no publica se anulo alla: sus permisos se cancelan y sus licencias se anulan.
    const vigentes = new Set(lista.colectivas.map((c) => c.id));
    for (const x of enApp.filter((x) => !x.anulada && !vigentes.has(x.erpId!))) {
      const p = await db.$transaction(async (tx) => {
        const n = await tx.permiso.updateMany({ where: { colectivaId: x.id, estado: 'aprobado' }, data: { estado: 'cancelado' } });
        await tx.vacacionColectiva.update({ where: { id: x.id }, data: { anulada: new Date(), anuladaPorId: null } });
        return n.count;
      });
      r.anuladas++;
      r.permisosAnulados += p;
    }
    r.sinFicha = [...sinFicha].sort();

    if (r.nuevas || r.anuladas || r.permisos || r.permisosAnulados) {
      await db.auditoria.create({
        data: {
          empresaId,
          usuarioId: null,
          accion: 'vacaciones.colectiva_erp',
          entidad: 'vacacion_colectiva',
          entidadId: lista.version,
          despues: JSON.parse(JSON.stringify({ ...r, colectivas: lista.colectivas.map((c) => `${c.id} ${c.desde}…${c.hasta} (${c.empleados.length})`) })),
        },
      });
    }
    this.log.log(`Vacaciones colectivas del ERP: version ${lista.version}, ${r.nuevas} nueva(s), ${r.anuladas} anulada(s), ${r.permisos} permiso(s) creados, ${r.permisosAnulados} cancelados, ${r.sinFicha.length} sin ficha`);
    return r;
  }
}
