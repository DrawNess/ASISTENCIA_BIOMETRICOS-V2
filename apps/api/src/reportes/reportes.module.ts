import { Module } from '@nestjs/common';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';
import { ExcelService } from './excel.service';
import { FirmasService } from './firmas.service';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';

@Module({
  // ConfigModule: el alcance del jefe (AreasService) para acotar los reportes (ADR-086)
  imports: [AuthModule, ConfigModule],
  controllers: [ReportesController],
  providers: [ReportesService, ExcelService, FirmasService],
  exports: [ReportesService],
})
export class ReportesModule {}
