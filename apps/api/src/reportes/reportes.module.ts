import { Module } from '@nestjs/common';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';
import { ExcelService } from './excel.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [ReportesController],
  providers: [ReportesService, ExcelService],
  exports: [ReportesService],
})
export class ReportesModule {}
