import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ErpModule } from '../integraciones/erp.module';
import { CelularesService } from './celulares.service';
import { MarcasFueraService } from './marcas-fuera.service';
import { CelularesController, MarcasFueraController } from './movil.controller';

/** Lo de la app del celular (ADR-066): celulares registrados y marcas fuera de la oficina. */
@Module({
  imports: [AuthModule, ConfigModule, ErpModule],
  controllers: [CelularesController, MarcasFueraController],
  providers: [CelularesService, MarcasFueraService],
  exports: [MarcasFueraService],
})
export class MovilModule {}
