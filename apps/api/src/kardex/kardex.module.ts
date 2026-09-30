import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ReportesModule } from '../reportes/reportes.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { KardexController } from './kardex.controller';
import { KardexService } from './kardex.service';
import { LegajoService } from './legajo.service';

/** Kardex del trabajador y legajo digital (ADR-054). */
@Module({
  imports: [AuthModule, ConfigModule, ReportesModule, VacacionesModule],
  controllers: [KardexController],
  providers: [KardexService, LegajoService],
})
export class KardexModule {}
