import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ReportesModule } from '../reportes/reportes.module';
import { EquipoController } from './equipo.controller';
import { EquipoService } from './equipo.service';

/** Equipo / Mi equipo de la app (brief 7.13): la asistencia de la gente a cargo, por rol. */
@Module({
  imports: [AuthModule, ConfigModule, ReportesModule],
  controllers: [EquipoController],
  providers: [EquipoService],
})
export class EquipoModule {}
