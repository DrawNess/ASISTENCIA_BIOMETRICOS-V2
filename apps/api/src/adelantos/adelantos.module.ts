import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ErpModule } from '../integraciones/erp.module';
import { KardexModule } from '../kardex/kardex.module';
import { AdelantosController } from './adelantos.controller';
import { AdelantosService } from './adelantos.service';

/** Adelantos de sueldo (fase 7b, ADR-059): el tope sale del finiquito estimado (ADR-058). */
@Module({
  imports: [AuthModule, ErpModule, KardexModule],
  controllers: [AdelantosController],
  providers: [AdelantosService],
})
export class AdelantosModule {}
