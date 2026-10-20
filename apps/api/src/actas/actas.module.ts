import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HorasExtraModule } from '../horas-extra/horas-extra.module';
import { ReportesModule } from '../reportes/reportes.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { ActasController } from './actas.controller';
import { ActasService } from './actas.service';

/** Las actas de RR.HH. (2026-10-20): horas extra y kardex de vacaciones, para imprimir o en Word. */
@Module({
  imports: [AuthModule, HorasExtraModule, VacacionesModule, ReportesModule],
  controllers: [ActasController],
  providers: [ActasService],
})
export class ActasModule {}
