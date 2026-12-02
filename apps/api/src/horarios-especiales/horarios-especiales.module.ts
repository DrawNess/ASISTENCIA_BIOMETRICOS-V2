import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HorariosEspecialesController } from './horarios-especiales.controller';
import { HorariosEspecialesService } from './horarios-especiales.service';

@Module({
  imports: [AuthModule],
  controllers: [HorariosEspecialesController],
  providers: [HorariosEspecialesService],
})
export class HorariosEspecialesModule {}
