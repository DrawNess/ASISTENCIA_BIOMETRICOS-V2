import { Module } from '@nestjs/common';
import { PushService } from './push.service';

/** Push al celular con Firebase (ADR-077): el planificador que manda cada aviso de la campanita. */
@Module({
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}
