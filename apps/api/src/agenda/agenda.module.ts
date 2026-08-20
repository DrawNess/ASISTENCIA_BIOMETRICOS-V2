import { Module } from '@nestjs/common';
import { AgendaController } from './agenda.controller';
import { TareasService } from './tareas.service';
import { EventosService } from './eventos.service';
import { AgendaService } from './agenda.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [AgendaController],
  providers: [TareasService, EventosService, AgendaService],
})
export class AgendaModule {}
