import { Module } from '@nestjs/common';
import { PermisosController } from './permisos.controller';
import { PermisosService } from './permisos.service';
import { AuthModule } from '../auth/auth.module';
import { ReportesModule } from '../reportes/reportes.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { ConfigModule } from '../config/config.module';

@Module({
  imports: [AuthModule, ReportesModule, VacacionesModule, ConfigModule],
  controllers: [PermisosController],
  providers: [PermisosService],
  exports: [PermisosService],
})
export class PermisosModule {}
