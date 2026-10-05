import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ErpModule } from '../integraciones/erp.module';
import { ReportesModule } from '../reportes/reportes.module';
import { DescuentosController } from './descuentos.controller';
import { DescuentosService } from './descuentos.service';

/** Descuentos del mes para la planilla del ERP (ADR-061): sanciones del articulo 45 y adelantos. */
@Module({
  imports: [AuthModule, ErpModule, ReportesModule],
  controllers: [DescuentosController],
  providers: [DescuentosService],
})
export class PlanillaModule {}
