import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { avisar } from '../movil/revisores';

const CADA_MS = 60 * 60_000;
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
/** Los avisos salen de dia: un push a medianoche no sirve. */
const DESDE_HORA = 8;
const HASTA_HORA = 20;

/**
 * El aviso de fin de mes de las marcas fuera del horario (ADR-107): la persona
 * solo marca; RR.HH. decide si esas marcas cuentan como horas extra y ella se
 * entera cuando el mes ya termino, con un solo aviso por mes: que dias cuentan,
 * cuantas horas y que dias no. Lo que RR.HH. decida despues sobre un mes ya
 * cerrado se avisa en la vuelta siguiente. Corre cada hora, de 08:00 a 20:00.
 */
@Injectable()
export class AvisoFueraHorarioService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('HorasExtra');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.primera = setTimeout(() => void this.tick(), 180_000);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<number> {
    if (this.enCurso) return 0;
    this.enCurso = true;
    let avisos = 0;
    try {
      const empresas = await this.prisma.client.empresa.findMany({
        select: { id: true, timezone: true },
      });
      for (const e of empresas)
        avisos += await this.avisarEmpresa(e.id, e.timezone || 'America/La_Paz');
    } catch (err) {
      this.log.warn(`Aviso de las marcas fuera del horario: ${(err as Error).message}`);
    } finally {
      this.enCurso = false;
    }
    return avisos;
  }

  private async avisarEmpresa(empresaId: number, zona: string): Promise<number> {
    const ahora = new Intl.DateTimeFormat('en-CA', {
      timeZone: zona,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const p = (t: Intl.DateTimeFormatPartTypes) => ahora.find((x) => x.type === t)?.value ?? '00';
    const hora = Number(p('hour'));
    if (hora < DESDE_HORA || hora >= HASTA_HORA) return 0;
    const inicioDelMes = `${p('year')}-${p('month')}-01`;
    const filas = await this.prisma.client.horaExtra.findMany({
      where: {
        empresaId,
        origen: 'fuera_horario',
        avisadoEn: null,
        estado: { in: ['aprobada', 'rechazada'] },
        fecha: { lt: new Date(`${inicioDelMes}T00:00:00Z`) },
      },
      select: { id: true, empleadoId: true, fecha: true, estado: true, horasAprobadas: true },
      orderBy: [{ empleadoId: 'asc' }, { fecha: 'asc' }],
    });
    // Un aviso por persona y mes.
    const grupos = new Map<string, typeof filas>();
    for (const f of filas) {
      const k = `${f.empleadoId}|${f.fecha.toISOString().slice(0, 7)}`;
      grupos.set(k, [...(grupos.get(k) ?? []), f]);
    }
    let avisos = 0;
    for (const [k, lista] of grupos) {
      const [empleadoId, mes] = k.split('|') as [string, string];
      const cuentan = lista
        .filter((f) => f.estado === 'aprobada')
        .map((f) => ({
          fecha: f.fecha.toISOString().slice(0, 10),
          horas: Number(f.horasAprobadas ?? 0),
        }));
      const noCuentan = lista
        .filter((f) => f.estado === 'rechazada')
        .map((f) => f.fecha.toISOString().slice(0, 10));
      const usuario = await this.prisma.client.usuario.findFirst({
        where: { empleadoId: Number(empleadoId), activo: true },
        select: { id: true },
      });
      if (usuario) {
        await avisar(this.prisma, empresaId, [usuario.id], 'horas_fuera_horario', {
          mes,
          mesTexto: MESES[Number(mes.slice(5, 7)) - 1],
          horas: Math.round(cuentan.reduce((s, c) => s + c.horas, 0) * 100) / 100,
          cuentan,
          noCuentan,
        });
        avisos++;
      }
      // Sin cuenta en la app no hay a quien avisar: igual queda como avisado, para no repetirlo.
      await this.prisma.client.horaExtra.updateMany({
        where: { id: { in: lista.map((f) => f.id) } },
        data: { avisadoEn: new Date() },
      });
    }
    if (avisos) this.log.log(`Marcas fuera del horario: ${avisos} avisos de fin de mes`);
    return avisos;
  }
}
