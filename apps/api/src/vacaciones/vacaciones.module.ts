import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ReportesModule } from '../reportes/reportes.module';
import { ConfigModule } from '../config/config.module';
import { VacacionesController } from './vacaciones.controller';
import { VacacionesService } from './vacaciones.service';

/** Vacaciones (ADR-022): saldo, ajustes de RRHH, importacion y brecha salarial. */
@Module({
  imports: [AuthModule, ReportesModule, ConfigModule],
  controllers: [VacacionesController],
  providers: [VacacionesService],
  exports: [VacacionesService],
})
export class VacacionesModule {}
