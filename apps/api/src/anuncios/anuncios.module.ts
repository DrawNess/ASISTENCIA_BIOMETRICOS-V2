import { Module } from '@nestjs/common';
import { AnunciosController } from './anuncios.controller';
import { AnunciosService } from './anuncios.service';
import { AmigoInvisibleController } from './amigo-invisible.controller';
import { AmigoInvisibleService } from './amigo-invisible.service';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { AgendaModule } from '../agenda/agenda.module';

@Module({
  imports: [AuthModule, ConfigModule, AgendaModule],
  controllers: [AnunciosController, AmigoInvisibleController],
  providers: [AnunciosService, AmigoInvisibleService],
})
export class AnunciosModule {}
