import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { AvisosController } from './avisos.controller';
import { AvisosService } from './avisos.service';
import { CumpleanosService } from './cumpleanos.service';
import { PushService } from './push.service';

/**
 * Push al celular con Firebase (ADR-077): el planificador que manda cada
 * aviso de la campanita; las preferencias de avisos de cada persona y el
 * aviso de cumpleaños del equipo (ADR-092).
 */
@Module({
  imports: [AuthModule, ConfigModule],
  controllers: [AvisosController],
  providers: [PushService, AvisosService, CumpleanosService],
  exports: [PushService, AvisosService],
})
export class PushModule {}
