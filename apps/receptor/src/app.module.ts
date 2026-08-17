import { Module, Global } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { IclockController } from './iclock/iclock.controller';
import { DispositivosService } from './iclock/dispositivos.service';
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
  ],
  controllers: [IclockController, HealthController],
  providers: [PrismaService, DispositivosService],
})
export class AppModule {}
