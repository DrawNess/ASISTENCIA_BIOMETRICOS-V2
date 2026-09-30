import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { FichasModule } from '../fichas/fichas.module';
import { ErpModule } from './erp.module';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ReportesModule } from '../reportes/reportes.module';
import { IntegracionesController } from './integraciones.controller';
import { IntegracionesService } from './integraciones.service';

/**
 * Integracion con ERPNext (ADR-047 a 050): apagada salvo que el admin la
 * prenda. La asistencia vive aca y no en ErpModule porque usa el motor de
 * los reportes.
 */
@Module({
  imports: [AuthModule, ConfigModule, FichasModule, ErpModule, ReportesModule],
  controllers: [IntegracionesController],
  providers: [IntegracionesService, ErpAsistenciaService],
})
export class IntegracionesModule {}
