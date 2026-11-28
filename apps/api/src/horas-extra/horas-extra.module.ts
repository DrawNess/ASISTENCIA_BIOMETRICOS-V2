import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ErpModule } from '../integraciones/erp.module';
import { ReportesModule } from '../reportes/reportes.module';
import { HorasExtraController } from './horas-extra.controller';
import { HorasExtraService } from './horas-extra.service';
import { AvisoFueraHorarioService } from './aviso-fuera-horario.service';
import { AvisoMarcaFueraService } from './aviso-marca-fuera.service';

/** Horas extra (ADR-070): se piden por dia desde las marcas, las aprueba RRHH, y van a la planilla del ERP. */
@Module({
  imports: [AuthModule, ConfigModule, ReportesModule, ErpModule],
  controllers: [HorasExtraController],
  providers: [HorasExtraService, AvisoFueraHorarioService, AvisoMarcaFueraService],
  exports: [HorasExtraService],
})
export class HorasExtraModule {}
