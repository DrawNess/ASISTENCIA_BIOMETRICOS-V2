import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { HorasExtraService } from './horas-extra.service';

const CADA_MS = 60_000;

/**
 * Cada minuto mira las marcas nuevas (del reloj, del celular o a mano) y, por cada
 * una fuera del horario, le avisa al jefe directo de la persona (ADR-132). El
 * receptor no sabe el horario de nadie: por eso se mira aca, en la API.
 */
@Injectable()
export class AvisoMarcaFueraService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('HorasExtra');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private enCurso = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly horas: HorasExtraService,
  ) {}

  onModuleInit(): void {
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<number> {
    if (this.enCurso) return 0;
    this.enCurso = true;
    let avisos = 0;
    try {
      const empresas = await this.prisma.client.empresa.findMany({ select: { id: true } });
      for (const e of empresas) avisos += await this.horas.avisarMarcasNuevas(e.id);
      if (avisos) this.log.log(`Avisos de marcas fuera del horario: ${avisos}`);
    } catch (err) {
      this.log.error(`Avisos de marcas fuera del horario: ${(err as Error).message}`);
    } finally {
      this.enCurso = false;
    }
    return avisos;
  }
}
