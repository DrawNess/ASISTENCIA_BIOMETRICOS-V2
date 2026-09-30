import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { FichasModule } from '../fichas/fichas.module';
import { ErpModule } from './erp.module';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpPermisosService } from './erp-permisos.service';
import { ReportesModule } from '../reportes/reportes.module';
import { IntegracionesController } from './integraciones.controller';
import { IntegracionesService } from './integraciones.service';

/**
 * Integracion con ERPNext (ADR-047 a 051): apagada salvo que el admin la
 * prenda. La asistencia y los permisos viven aca y no en ErpModule porque
 * usan el motor de los reportes.
 */
@Module({
  imports: [AuthModule, ConfigModule, FichasModule, ErpModule, ReportesModule],
  controllers: [IntegracionesController],
  providers: [IntegracionesService, ErpAsistenciaService, ErpPermisosService],
})
export class IntegracionesModule {}
