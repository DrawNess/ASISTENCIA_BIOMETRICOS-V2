import { Module } from '@nestjs/common';
import { AgendaController } from './agenda.controller';
import { TareasService } from './tareas.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [AgendaController],
  providers: [TareasService],
})
export class AgendaModule {}
