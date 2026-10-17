import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import type { SesionActual } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';

export interface EventoUsoInput {
  tipo: 'pantalla' | 'accion' | 'error';
  nombre: string;
  detalle?: string | null;
  duracionMs?: number | null;
  en?: string | null;
}

/** Los eventos se guardan un anio; lo mas viejo se borra una vez por dia. */
const GUARDAR_DIAS = 365;
const LIMPIAR_CADA_MS = 24 * 60 * 60 * 1000;
const TOPE_LISTAS = 30;

/**
 * Medicion de uso (ADR-072): la app y la web mandan por lotes que pantalla
 * abrio cada persona, que hizo y que error vio. De ahi salen los indicadores
 * de Configuracion → Uso: personas activas, pantallas mas visitadas, acciones,
 * errores, por area, por version de la app y persona por persona.
 */
@Injectable()
export class UsoService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(UsoService.name);
  private limpieza?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.limpieza = setInterval(() => void this.borrarViejos(), LIMPIAR_CADA_MS);
    this.limpieza.unref?.();
  }

  onModuleDestroy(): void {
    if (this.limpieza) clearInterval(this.limpieza);
  }

  async registrar(u: UsuarioSesion, s: SesionActual, eventos: EventoUsoInput[], versionApp: string | null) {
    if (eventos.length === 0) return { recibidos: 0 };
    const ahora = Date.now();
    await this.prisma.client.usoEvento.createMany({
      data: eventos.map((e) => {
        // La hora del celular puede estar mal: si es rara, vale la de llegada.
        let en = e.en ? new Date(e.en) : new Date(ahora);
        if (Number.isNaN(en.getTime()) || en.getTime() > ahora + 5 * 60_000 || en.getTime() < ahora - 30 * 86_400_000) {
          en = new Date(ahora);
        }
        return {
          empresaId: u.empresaId,
          usuarioId: u.id,
          cliente: s.cliente,
          versionApp: s.cliente === 'movil' ? versionApp : null,
          tipo: e.tipo,
          nombre: e.nombre.slice(0, 120),
          detalle: e.detalle?.slice(0, 300) ?? null,
          duracionMs: e.duracionMs ?? null,
          en,
        };
      }),
    });
    return { recibidos: eventos.length };
  }

  /** Los indicadores de los ultimos `dias` dias (hasta ahora), en la zona de la empresa. */
  async resumen(u: UsuarioSesion, dias: number) {
    const p = this.prisma.client;
    const emp = u.empresaId;
    const zona = await this.zona(emp);
    const { desde, hoy, hace7, hace30 } = this.limites(dias, zona);
    const [porDia, activos, activosTodos, pantallas, acciones, errores, versiones, porArea, personal, conApp] = await Promise.all([
      p.$queryRaw<Array<{ dia: Date; cliente: string; personas: bigint; eventos: bigint; errores: bigint }>>`
        SELECT (en AT TIME ZONE ${zona})::date AS dia, cliente::text AS cliente,
               COUNT(DISTINCT usuario_id) AS personas,
               COUNT(*) FILTER (WHERE tipo <> 'error') AS eventos,
               COUNT(*) FILTER (WHERE tipo = 'error') AS errores
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${desde}
        GROUP BY 1, 2
        ORDER BY 1`,
      p.$queryRaw<Array<{ cliente: string; hoy: bigint; semana: bigint; mes: bigint }>>`
        SELECT cliente::text AS cliente,
               COUNT(DISTINCT usuario_id) FILTER (WHERE en >= ${hoy}) AS hoy,
               COUNT(DISTINCT usuario_id) FILTER (WHERE en >= ${hace7}) AS semana,
               COUNT(DISTINCT usuario_id) FILTER (WHERE en >= ${hace30}) AS mes
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${hace30}
        GROUP BY 1`,
      p.$queryRaw<Array<{ hoy: bigint; semana: bigint; mes: bigint }>>`
        SELECT COUNT(DISTINCT usuario_id) FILTER (WHERE en >= ${hoy}) AS hoy,
               COUNT(DISTINCT usuario_id) FILTER (WHERE en >= ${hace7}) AS semana,
               COUNT(DISTINCT usuario_id) FILTER (WHERE en >= ${hace30}) AS mes
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${hace30}`,
      p.$queryRaw<Array<{ nombre: string; cliente: string; veces: bigint; personas: bigint }>>`
        SELECT nombre, cliente::text AS cliente, COUNT(*) AS veces, COUNT(DISTINCT usuario_id) AS personas
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${desde} AND tipo = 'pantalla'
        GROUP BY 1, 2
        ORDER BY veces DESC
        LIMIT ${TOPE_LISTAS}`,
      p.$queryRaw<Array<{ nombre: string; cliente: string; veces: bigint; personas: bigint }>>`
        SELECT nombre, cliente::text AS cliente, COUNT(*) AS veces, COUNT(DISTINCT usuario_id) AS personas
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${desde} AND tipo = 'accion'
        GROUP BY 1, 2
        ORDER BY veces DESC
        LIMIT ${TOPE_LISTAS}`,
      p.$queryRaw<Array<{ nombre: string; detalle: string | null; cliente: string; veces: bigint; ultimo: Date }>>`
        SELECT nombre, detalle, cliente::text AS cliente, COUNT(*) AS veces, MAX(en) AS ultimo
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${desde} AND tipo = 'error'
        GROUP BY 1, 2, 3
        ORDER BY veces DESC
        LIMIT ${TOPE_LISTAS}`,
      p.$queryRaw<Array<{ version: string | null; personas: bigint }>>`
        SELECT version_app AS version, COUNT(DISTINCT usuario_id) AS personas
        FROM uso_evento
        WHERE empresa_id = ${emp} AND en >= ${hace30} AND cliente = 'movil'
        GROUP BY 1
        ORDER BY 2 DESC`,
      p.$queryRaw<Array<{ area: string; personal: bigint; activos: bigint; app: bigint }>>`
        SELECT COALESCE(a.nombre, 'Sin área') AS area,
               COUNT(DISTINCT us.id) AS personal,
               COUNT(DISTINCT ue.usuario_id) AS activos,
               COUNT(DISTINCT ue.usuario_id) FILTER (WHERE ue.cliente = 'movil') AS app
        FROM usuario us
        LEFT JOIN empleado e ON e.id = us.empleado_id
        LEFT JOIN area a ON a.id = e.area_id
        LEFT JOIN uso_evento ue ON ue.usuario_id = us.id AND ue.en >= ${desde}
        WHERE us.empresa_id = ${emp} AND us.activo
        GROUP BY 1
        ORDER BY 2 DESC, 1`,
      p.usuario.count({ where: { empresaId: emp, activo: true } }),
      p.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(DISTINCT c.usuario_id) AS n
        FROM celular c JOIN usuario us ON us.id = c.usuario_id
        WHERE c.empresa_id = ${emp} AND us.activo`,
    ]);
    const act = (cliente: string) => activos.find((a) => a.cliente === cliente);
    return {
      dias,
      desde: this.fechaEn(desde, zona),
      personal,
      conApp: n(conApp[0]?.n),
      activos: {
        todos: { hoy: n(activosTodos[0]?.hoy), semana: n(activosTodos[0]?.semana), mes: n(activosTodos[0]?.mes) },
        app: { hoy: n(act('movil')?.hoy), semana: n(act('movil')?.semana), mes: n(act('movil')?.mes) },
        web: { hoy: n(act('web')?.hoy), semana: n(act('web')?.semana), mes: n(act('web')?.mes) },
      },
      porDia: this.diasDelPeriodo(desde, dias, zona).map((fecha) => {
        const app = porDia.find((d) => this.fechaEn(d.dia, 'UTC') === fecha && d.cliente === 'movil');
        const web = porDia.find((d) => this.fechaEn(d.dia, 'UTC') === fecha && d.cliente === 'web');
        return {
          fecha,
          app: n(app?.personas),
          web: n(web?.personas),
          eventos: n(app?.eventos) + n(web?.eventos),
          errores: n(app?.errores) + n(web?.errores),
        };
      }),
      pantallas: pantallas.map((x) => ({ nombre: x.nombre, cliente: x.cliente, veces: n(x.veces), personas: n(x.personas) })),
      acciones: acciones.map((x) => ({ nombre: x.nombre, cliente: x.cliente, veces: n(x.veces), personas: n(x.personas) })),
      errores: errores.map((x) => ({ nombre: x.nombre, detalle: x.detalle, cliente: x.cliente, veces: n(x.veces), ultimo: x.ultimo })),
      versiones: versiones.map((x) => ({ version: x.version ?? 'sin versión', personas: n(x.personas) })),
      porArea: porArea.map((x) => ({ area: x.area, personal: n(x.personal), activos: n(x.activos), app: n(x.app) })),
    };
  }

  /** Persona por persona en el periodo: ultimo acceso desde la app y la web, dias activos, que abre mas, version y celular. */
  async personas(u: UsuarioSesion, dias: number) {
    const p = this.prisma.client;
    const emp = u.empresaId;
    const zona = await this.zona(emp);
    const { desde } = this.limites(dias, zona);
    const filas = await p.$queryRaw<
      Array<{
        id: number;
        nombre: string;
        area: string | null;
        ultimo_login: Date | null;
        ultimo_app: Date | null;
        ultimo_web: Date | null;
        dias_activos: bigint;
        pantallas: bigint;
        acciones: bigint;
        errores: bigint;
        version_app: string | null;
        celular: string | null;
        pantalla_top: string | null;
      }>
    >`
      SELECT us.id, COALESCE(us.nombre_completo, us.email) AS nombre, a.nombre AS area, us.ultimo_login,
             MAX(ue.en) FILTER (WHERE ue.cliente = 'movil') AS ultimo_app,
             MAX(ue.en) FILTER (WHERE ue.cliente = 'web') AS ultimo_web,
             COUNT(DISTINCT (ue.en AT TIME ZONE ${zona})::date) AS dias_activos,
             COUNT(ue.id) FILTER (WHERE ue.tipo = 'pantalla') AS pantallas,
             COUNT(ue.id) FILTER (WHERE ue.tipo = 'accion') AS acciones,
             COUNT(ue.id) FILTER (WHERE ue.tipo = 'error') AS errores,
             (SELECT x.version_app FROM uso_evento x
               WHERE x.usuario_id = us.id AND x.cliente = 'movil' AND x.version_app IS NOT NULL
               ORDER BY x.en DESC LIMIT 1) AS version_app,
             (SELECT c.nombre FROM celular c WHERE c.usuario_id = us.id
               ORDER BY c.ultimo_uso DESC NULLS LAST LIMIT 1) AS celular,
             (SELECT y.nombre FROM uso_evento y
               WHERE y.usuario_id = us.id AND y.tipo = 'pantalla' AND y.en >= ${desde}
               GROUP BY y.nombre ORDER BY COUNT(*) DESC LIMIT 1) AS pantalla_top
      FROM usuario us
      LEFT JOIN empleado e ON e.id = us.empleado_id
      LEFT JOIN area a ON a.id = e.area_id
      LEFT JOIN uso_evento ue ON ue.usuario_id = us.id AND ue.en >= ${desde}
      WHERE us.empresa_id = ${emp} AND us.activo
      GROUP BY us.id, a.nombre
      ORDER BY dias_activos DESC, nombre`;
    return filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      area: f.area,
      ultimoLogin: f.ultimo_login,
      ultimoApp: f.ultimo_app,
      ultimoWeb: f.ultimo_web,
      diasActivos: n(f.dias_activos),
      pantallas: n(f.pantallas),
      acciones: n(f.acciones),
      errores: n(f.errores),
      versionApp: f.version_app,
      celular: f.celular,
      pantallaTop: f.pantalla_top,
    }));
  }

  private async borrarViejos(): Promise<void> {
    try {
      const r = await this.prisma.client.usoEvento.deleteMany({
        where: { en: { lt: new Date(Date.now() - GUARDAR_DIAS * 86_400_000) } },
      });
      if (r.count > 0) this.log.log(`Uso: ${r.count} eventos de más de un año borrados`);
    } catch (e) {
      this.log.warn(`Uso: no se pudo limpiar lo viejo: ${String(e)}`);
    }
  }

  private async zona(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return e?.timezone ?? 'America/La_Paz';
  }

  /** Medianoche (en la zona) de hoy, de hace 7 dias, de hace 30 y del inicio del periodo. */
  private limites(dias: number, zona: string) {
    const inicioDeHoy = this.medianoche(new Date(), zona);
    const dia = 86_400_000;
    return {
      hoy: inicioDeHoy,
      hace7: new Date(inicioDeHoy.getTime() - 6 * dia),
      hace30: new Date(inicioDeHoy.getTime() - 29 * dia),
      desde: new Date(inicioDeHoy.getTime() - (dias - 1) * dia),
    };
  }

  /** La medianoche de la fecha local (en la zona) de un instante. */
  private medianoche(instante: Date, zona: string): Date {
    const fecha = this.fechaEn(instante, zona);
    // Diferencia entre la zona y UTC en ese momento, para volver a UTC.
    const local = new Date(`${fecha}T00:00:00Z`);
    const offsetMin = this.offsetMinutos(local, zona);
    return new Date(local.getTime() - offsetMin * 60_000);
  }

  private offsetMinutos(instante: Date, zona: string): number {
    const partes = new Intl.DateTimeFormat('en-US', {
      timeZone: zona,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(instante);
    const v = (t: string) => Number(partes.find((x) => x.type === t)?.value ?? 0);
    const comoUtc = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'));
    return Math.round((comoUtc - instante.getTime()) / 60_000);
  }

  /** "2026-10-17" de un instante en la zona. */
  private fechaEn(instante: Date, zona: string): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instante);
  }

  private diasDelPeriodo(desde: Date, dias: number, zona: string): string[] {
    const out: string[] = [];
    for (let i = 0; i < dias; i++) out.push(this.fechaEn(new Date(desde.getTime() + i * 86_400_000 + 12 * 3_600_000), zona));
    return out;
  }
}

function n(v: bigint | number | null | undefined): number {
  return v == null ? 0 : Number(v);
}
