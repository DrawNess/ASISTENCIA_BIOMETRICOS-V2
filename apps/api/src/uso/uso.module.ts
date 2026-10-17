import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsoController } from './uso.controller';
import { UsoService } from './uso.service';

/** Medicion de uso de la app y la web (ADR-072): recibe los eventos y arma los indicadores. */
@Module({
  imports: [AuthModule],
  controllers: [UsoController],
  providers: [UsoService],
})
export class UsoModule {}
