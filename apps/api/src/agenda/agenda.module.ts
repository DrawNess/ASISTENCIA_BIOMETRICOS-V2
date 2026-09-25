import { Module } from '@nestjs/common';
import { AgendaController } from './agenda.controller';
import { TareasService } from './tareas.service';
import { EventosService } from './eventos.service';
import { AgendaService } from './agenda.service';
import { CitasService } from './citas.service';
import { CitasController } from './citas.controller';
import { RecordatoriosService } from './recordatorios.service';
import { IcsService } from './ics.service';
import { IcsController } from './ics.controller';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';

@Module({
  imports: [AuthModule, ConfigModule],
  controllers: [AgendaController, CitasController, IcsController],
  providers: [TareasService, EventosService, AgendaService, CitasService, RecordatoriosService, IcsService],
})
export class AgendaModule {}
