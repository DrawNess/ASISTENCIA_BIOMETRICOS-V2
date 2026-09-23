import { Module } from '@nestjs/common';
import { PermisosController } from './permisos.controller';
import { PermisosService } from './permisos.service';
import { AuthModule } from '../auth/auth.module';
import { ReportesModule } from '../reportes/reportes.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';

@Module({
  imports: [AuthModule, ReportesModule, VacacionesModule],
  controllers: [PermisosController],
  providers: [PermisosService],
})
export class PermisosModule {}
