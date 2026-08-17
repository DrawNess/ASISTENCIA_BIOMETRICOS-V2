import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { getPrisma, PrismaClient } from '@asistencia/db';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient = getPrisma();

  onModuleDestroy(): Promise<void> {
    return this.client.$disconnect();
  }
}
