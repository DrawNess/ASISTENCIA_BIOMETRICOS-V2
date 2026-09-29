import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { FichasModule } from '../fichas/fichas.module';
import { ErpnextCliente } from './erpnext.cliente';
import { IntegracionesController } from './integraciones.controller';
import { IntegracionesService } from './integraciones.service';

/** Integracion con ERPNext (ADR-047): apagada salvo que el admin la prenda. */
@Module({
  imports: [AuthModule, ConfigModule, FichasModule],
  controllers: [IntegracionesController],
  providers: [ErpnextCliente, IntegracionesService],
})
export class IntegracionesModule {}
