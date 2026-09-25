import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TZDate } from '@date-fns/tz';
import { PrismaService } from '../prisma/prisma.service';
import { ocurrencias } from './recurrencia';

const PLANTILLA = 'evento_recordatorio';
const CADA_MS = 60_000;
/** Las series se planifican de a poco: solo las ocurrencias de las proximas semanas. */
const VENTANA_SERIES_DIAS = 45;
const REPLANIFICAR_CADA_MS = 6 * 3_600_000;

/**
 * Recordatorios de eventos (ADR-026). Al crear o cambiar un evento se
 * encolan avisos 'pendiente' en el outbox con la hora en que corresponden
 * (un dia antes, quince minutos antes...). Cada minuto, lo pendiente cuya
 * hora llego pasa a 'enviado' y aparece en la campana. La cola vive en la
 * base, asi que un reinicio no pierde nada; y marcar es una sola sentencia,
 * asi que dos instancias no duplican.
 */
@Injectable()
export class RecordatoriosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Recordatorios');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private ultimaReplanificacion = 0;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Lo pendiente cuya hora llego pasa a enviado: es lo que muestra la campana. */
  async tick(): Promise<number> {
    // Cada tantas horas, las series vuelven a planificar su ventana (van avanzando).
    if (Date.now() - this.ultimaReplanificacion > REPLANIFICAR_CADA_MS) {
      this.ultimaReplanificacion = Date.now();
      void this.replanificarSeries();
    }
    try {
      const r = await this.prisma.client.notificacionOutbox.updateMany({
        where: { estado: 'pendiente', canal: 'inapp', programadoPara: { lte: new Date() } },
        data: { estado: 'enviado', enviadoEn: new Date() },
      });
      if (r.count > 0) this.log.log(`${r.count} recordatorio(s) enviados`);
      return r.count;
    } catch (e) {
      this.log.error(`No se pudieron enviar los recordatorios: ${(e as Error).message}`);
      return 0;
    }
  }

  /**
   * Vuelve a armar los recordatorios de un evento para sus invitados (menos
   * los que rechazaron), borrando los pendientes anteriores. Un evento de
   * todo el dia avisa contando desde las 08:00 de la empresa. Una serie
   * planifica sus ocurrencias de las proximas semanas.
   */
  async planificar(eventoId: number): Promise<number> {
    await this.cancelar(eventoId);
    const evento = await this.prisma.client.evento.findUnique({
      where: { id: eventoId },
      include: {
        participantes: { select: { usuarioId: true, respuesta: true } },
        empresa: { select: { timezone: true } },
      },
    });
    if (!evento || evento.cancelado) return 0;
    const ahora = Date.now();
    const inicios: Date[] = evento.recurrencia
      ? ocurrencias(evento, new Date(ahora), new Date(ahora + VENTANA_SERIES_DIAS * 86_400_000)).map((o) => o.inicia)
      : [evento.inicia];
    const filas = [];
    for (const inicia of inicios) {
      const base = evento.todoElDia ? aLasOchoLocal(inicia, evento.empresa.timezone) : inicia.getTime();
      for (const minutos of evento.recordatorios) {
        const cuando = base - minutos * 60_000;
        if (cuando <= ahora) continue; // ya paso: no tiene sentido avisar tarde
        for (const p of evento.participantes) {
          if (p.respuesta === 'rechaza') continue;
          filas.push({
            empresaId: evento.empresaId,
            canal: 'inapp' as const,
            usuarioId: p.usuarioId,
            destinatario: String(p.usuarioId),
            plantilla: PLANTILLA,
            payload: {
              eventoId,
              titulo: evento.titulo,
              inicia: inicia.toISOString(),
              todoElDia: evento.todoElDia,
              minutos,
            },
            estado: 'pendiente' as const,
            programadoPara: new Date(cuando),
          });
        }
      }
    }
    if (filas.length > 0) await this.prisma.client.notificacionOutbox.createMany({ data: filas });
    return filas.length;
  }

  /** Las series activas rearman su ventana de recordatorios. */
  private async replanificarSeries(): Promise<void> {
    try {
      const series = await this.prisma.client.evento.findMany({
        where: { cancelado: false, recurrencia: { not: null } },
        select: { id: true },
      });
      for (const s of series) await this.planificar(s.id);
      if (series.length > 0) this.log.log(`${series.length} serie(s) replanificadas`);
    } catch (e) {
      this.log.error(`No se pudieron replanificar las series: ${(e as Error).message}`);
    }
  }

  /** Borra los recordatorios que todavia no salieron (evento cancelado o reprogramado). */
  async cancelar(eventoId: number): Promise<void> {
    await this.prisma.client.notificacionOutbox.deleteMany({
      where: {
        plantilla: PLANTILLA,
        estado: 'pendiente',
        payload: { path: ['eventoId'], equals: eventoId },
      },
    });
  }
}

/** Las 08:00 de la empresa del dia del evento (inicia viene como 00:00Z del dia). */
function aLasOchoLocal(inicia: Date, tz: string): number {
  const iso = inicia.toISOString();
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return new TZDate(y, m - 1, d, 8, 0, 0, tz).getTime();
}
