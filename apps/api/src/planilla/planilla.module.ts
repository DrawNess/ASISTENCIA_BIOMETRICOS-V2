import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ErpModule } from '../integraciones/erp.module';
import { ReportesModule } from '../reportes/reportes.module';
import { HorasExtraModule } from '../horas-extra/horas-extra.module';
import { DescuentosController } from './descuentos.controller';
import { DescuentosService } from './descuentos.service';
import { CobrosAvisosService } from './cobros-avisos.service';

/** Descuentos del mes para la planilla del ERP (ADR-061) y el control de cobros de cada dia (ADR-064). */
@Module({
  imports: [AuthModule, ErpModule, ReportesModule, HorasExtraModule],
  controllers: [DescuentosController],
  providers: [DescuentosService, CobrosAvisosService],
})
export class PlanillaModule {}
