import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { FichasModule } from '../fichas/fichas.module';
import { ErpModule } from './erp.module';
import { IntegracionesController } from './integraciones.controller';
import { IntegracionesService } from './integraciones.service';

/** Integracion con ERPNext (ADR-047 y 048): apagada salvo que el admin la prenda. */
@Module({
  imports: [AuthModule, ConfigModule, FichasModule, ErpModule],
  controllers: [IntegracionesController],
  providers: [IntegracionesService],
})
export class IntegracionesModule {}
