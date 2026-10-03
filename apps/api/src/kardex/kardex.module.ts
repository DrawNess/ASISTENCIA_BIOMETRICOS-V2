import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ReportesModule } from '../reportes/reportes.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { KardexController } from './kardex.controller';
import { KardexService } from './kardex.service';
import { RequisitosService } from './requisitos.service';
import { FiniquitoController } from './finiquito.controller';
import { FiniquitoService } from './finiquito.service';
import { ErpModule } from '../integraciones/erp.module';

/** Kardex del trabajador (ADR-054), requisitos documentales (ADR-055) y finiquito estimado (ADR-058). */
@Module({
  imports: [AuthModule, ConfigModule, ReportesModule, VacacionesModule, ErpModule],
  controllers: [KardexController, FiniquitoController],
  providers: [KardexService, RequisitosService, FiniquitoService],
  exports: [FiniquitoService],
})
export class KardexModule {}
