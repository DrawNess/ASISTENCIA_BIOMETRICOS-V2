import { Module, Global } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { ScheduleModule } from '@nestjs/schedule';
import { IclockController } from './iclock/iclock.controller';
import { DispositivosService } from './iclock/dispositivos.service';
import { IngestaService } from './iclock/ingesta.service';
import { ComandosService } from './iclock/comandos.service';
import { WorkersService } from './workers/workers.service';
import { HealthController } from './health.controller';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: 'info',
        transport:
          (process.env.LOG_FORMAT ?? 'json') === 'pretty'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
      },
    }),
    ScheduleModule.forRoot(),
  ],
  controllers: [IclockController, HealthController],
  providers: [PrismaService, DispositivosService, IngestaService, ComandosService, WorkersService],
})
export class AppModule {}
