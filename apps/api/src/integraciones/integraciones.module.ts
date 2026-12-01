import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ErpModule } from './erp.module';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpPermisosService } from './erp-permisos.service';
import { ErpVacacionesService } from './erp-vacaciones.service';
import { ErpControlService } from './erp-control.service';
import { ErpRealinearService } from './erp-realinear.service';
import { ErpDiarioService } from './erp-diario.service';
import { ErpAjustesService } from './erp-ajustes.service';
import { ErpAsuetosService } from './erp-asuetos.service';
import { ErpToleranciasService } from './erp-tolerancias.service';
import { ErpCorreccionesService } from './erp-correcciones.service';
import { HorasExtraModule } from '../horas-extra/horas-extra.module';
import { ErpColectivasService } from './erp-colectivas.service';
import { ErpDocumentosService } from './erp-documentos.service';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { ReportesModule } from '../reportes/reportes.module';
import { PermisosModule } from '../permisos/permisos.module';
import { AdelantosModule } from '../adelantos/adelantos.module';
import { MovilModule } from '../movil/movil.module';
import { IntegracionesController } from './integraciones.controller';
import { LlavesController } from './llaves.controller';
import { LecturaController } from './lectura.controller';
import { LlavesService } from './llaves.service';
import { LlaveGuard } from './llave.guard';
import { IntegracionesService } from './integraciones.service';

/**
 * Integracion con ERPNext (ADR-047 a 056): apagada salvo que el admin la
 * prenda. La asistencia, el control diario, los permisos y los saldos de
 * vacaciones viven aca y no en ErpModule porque usan el motor de los reportes
 * y las vacaciones. Aca estan tambien las llaves con las que el ERP lee la
 * app y las rutas de /integracion (ADR-118).
 */
@Module({
  imports: [AuthModule, ConfigModule, ErpModule, ReportesModule, VacacionesModule, PermisosModule, AdelantosModule, MovilModule, HorasExtraModule],
  controllers: [IntegracionesController, LlavesController, LecturaController],
  providers: [IntegracionesService, LlavesService, LlaveGuard, ErpAsistenciaService, ErpDiarioService, ErpAjustesService, ErpAsuetosService, ErpToleranciasService, ErpCorreccionesService, ErpColectivasService,
    ErpDocumentosService, ErpPermisosService, ErpVacacionesService, ErpControlService, ErpRealinearService],
})
export class IntegracionesModule {}
