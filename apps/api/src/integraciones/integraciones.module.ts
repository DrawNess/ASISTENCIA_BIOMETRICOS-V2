import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ErpModule } from './erp.module';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpPermisosService } from './erp-permisos.service';
import { ErpVacacionesService } from './erp-vacaciones.service';
import { ErpControlService } from './erp-control.service';
import { ErpDiarioService } from './erp-diario.service';
import { ErpAjustesService } from './erp-ajustes.service';
import { ErpDocumentosService } from './erp-documentos.service';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { ReportesModule } from '../reportes/reportes.module';
import { IntegracionesController } from './integraciones.controller';
import { IntegracionesService } from './integraciones.service';

/**
 * Integracion con ERPNext (ADR-047 a 056): apagada salvo que el admin la
 * prenda. La asistencia, el control diario, los permisos y los saldos de
 * vacaciones viven aca y no en ErpModule porque usan el motor de los reportes
 * y las vacaciones.
 */
@Module({
  imports: [AuthModule, ConfigModule, ErpModule, ReportesModule, VacacionesModule],
  controllers: [IntegracionesController],
  providers: [IntegracionesService, ErpAsistenciaService, ErpDiarioService, ErpAjustesService,
    ErpDocumentosService, ErpPermisosService, ErpVacacionesService, ErpControlService],
})
export class IntegracionesModule {}
