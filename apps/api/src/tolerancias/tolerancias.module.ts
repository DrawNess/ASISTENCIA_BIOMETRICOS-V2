import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ToleranciasDiaController } from './tolerancias-dia.controller';
import { ToleranciasDiaService } from './tolerancias-dia.service';

@Module({
  imports: [AuthModule],
  controllers: [ToleranciasDiaController],
  providers: [ToleranciasDiaService],
})
export class ToleranciasModule {}
