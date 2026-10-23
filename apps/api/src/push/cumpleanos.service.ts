import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import type { Rol } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { avisosDesde, PLANTILLA_CUMPLE } from './avisos.service';

/** Cada cuanto se mira si ya son las nueve en alguna empresa. */
const CADA_MS = 5 * 60_000;
const HORA_AVISO = 9;

function fechaLocal(d: TZDate): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function esBisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

/**
 * "Cumpleaños del equipo" (ADR-092): a las 09:00 de la empresa, un aviso en
 * la campana (y por push, si la persona no lo apago) con quienes cumplen
 * años ese dia entre su gente cercana: su area, su equipo si es jefe
 * (ADR-024) y toda la empresa para quien ve toda la agenda, igual que los
 * cumpleaños del Inicio y la Agenda. Nadie recibe el aviso de su propio
 * cumpleaños. Lo ya avisado queda en el outbox, asi que un reinicio
 * despues de las nueve no lo repite.
 */
@Injectable()
export class CumpleanosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Cumpleanos');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private corriendo = false;
  /** Por empresa, el ultimo dia local ya revisado: no se consulta la base cada cinco minutos. */
  private readonly revisado = new Map<number, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
    private readonly accesos: PermisosAccesoService,
  ) {}

  onModuleInit(): void {
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<number> {
    if (this.corriendo) return 0;
    this.corriendo = true;
    try {
      const empresas = await this.prisma.client.empresa.findMany({ select: { id: true, timezone: true } });
      let total = 0;
      for (const e of empresas) {
        const ahora = new TZDate(Date.now(), e.timezone);
        const hoy = fechaLocal(ahora);
        if (ahora.getHours() < HORA_AVISO || this.revisado.get(e.id) === hoy) continue;
        const ya = await this.prisma.client.notificacionOutbox.count({
          where: { empresaId: e.id, plantilla: PLANTILLA_CUMPLE, payload: { path: ['fecha'], equals: hoy } },
        });
        if (ya === 0) total += await this.avisar(e.id, hoy);
        this.revisado.set(e.id, hoy);
      }
      return total;
    } catch (err) {
      this.log.error(`Cumpleaños: ${(err as Error).message}`);
      return 0;
    } finally {
      this.corriendo = false;
    }
  }

  /** Quien cumple hoy y a quien le toca enterarse. */
  async avisar(empresaId: number, hoy: string): Promise<number> {
    const db = this.prisma.client;
    const [anio = 0, mes = 0, dia = 0] = hoy.split('-').map(Number);
    const gente = await db.empleado.findMany({
      where: { empresaId, activo: true, ficha: { fechaNacimiento: { not: null } } },
      select: { id: true, nombre: true, areaId: true, ficha: { select: { fechaNacimiento: true } } },
    });
    const cumplen = gente.filter((e) => {
      const n = e.ficha!.fechaNacimiento!;
      let d = n.getUTCDate();
      const m = n.getUTCMonth() + 1;
      // 29 de febrero en año no bisiesto: se festeja el 28.
      if (m === 2 && d === 29 && !esBisiesto(anio)) d = 28;
      return m === mes && d === dia;
    });
    if (cumplen.length === 0) return 0;
    const usuarios = await db.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, rol: true, canEditMarks: true, avisosPush: true, empleado: { select: { id: true, areaId: true } } },
    });
    const filas = [];
    for (const u of usuarios) {
      if (!avisosDesde(u.avisosPush).cumpleanos) continue;
      const permisos = await this.accesos.efectivos({ id: u.id, empresaId, rol: u.rol as Rol, canEditMarks: u.canEditMarks });
      const todos = permisos.includes('agenda.todos');
      const equipo = !todos && permisos.includes('agenda.equipo') ? (await this.areas.equipoDe(empresaId, u.id)).empleadoIds : [];
      const miArea = u.empleado?.areaId ?? null;
      const suyos = cumplen.filter(
        (c) => c.id !== u.empleado?.id && (todos || (miArea !== null && c.areaId === miArea) || equipo.includes(c.id)),
      );
      if (suyos.length === 0) continue;
      filas.push({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: u.id,
        destinatario: String(u.id),
        plantilla: PLANTILLA_CUMPLE,
        estado: 'enviado' as const,
        enviadoEn: new Date(),
        payload: { fecha: hoy, cantidad: suyos.length, nombres: suyos.map((c) => c.nombre), empleadoIds: suyos.map((c) => c.id) },
      });
    }
    if (filas.length > 0) await db.notificacionOutbox.createMany({ data: filas });
    this.log.log(`${cumplen.length} cumpleaños hoy en la empresa ${empresaId}: ${filas.length} aviso(s)`);
    return filas.length;
  }
}
