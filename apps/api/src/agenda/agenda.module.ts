import { Module } from '@nestjs/common';
import { AgendaController } from './agenda.controller';
import { TareasService } from './tareas.service';
import { EventosService } from './eventos.service';
import { AgendaService } from './agenda.service';
import { CitasService } from './citas.service';
import { CitasController } from './citas.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [AgendaController, CitasController],
  providers: [TareasService, EventosService, AgendaService, CitasService],
})
export class AgendaModule {}
