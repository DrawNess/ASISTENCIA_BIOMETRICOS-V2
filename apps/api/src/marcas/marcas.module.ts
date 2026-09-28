import { Module } from '@nestjs/common';
import { MarcasController } from './marcas.controller';
import { MiDiaController } from './mi-dia.controller';
import { MarcasService } from './marcas.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [MarcasController, MiDiaController],
  providers: [MarcasService],
})
export class MarcasModule {}
