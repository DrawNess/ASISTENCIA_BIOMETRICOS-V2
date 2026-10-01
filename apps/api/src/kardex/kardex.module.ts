import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ReportesModule } from '../reportes/reportes.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { KardexController } from './kardex.controller';
import { KardexService } from './kardex.service';
import { RequisitosService } from './requisitos.service';
import { ErpModule } from '../integraciones/erp.module';

/** Kardex del trabajador (ADR-054) y requisitos documentales (ADR-055). */
@Module({
  imports: [AuthModule, ConfigModule, ReportesModule, VacacionesModule, ErpModule],
  controllers: [KardexController],
  providers: [KardexService, RequisitosService],
})
export class KardexModule {}
