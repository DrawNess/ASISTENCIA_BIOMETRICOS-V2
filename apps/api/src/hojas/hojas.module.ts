import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PermisosModule } from '../permisos/permisos.module';
import { AdelantosModule } from '../adelantos/adelantos.module';
import { VacacionesModule } from '../vacaciones/vacaciones.module';
import { HojasController } from './hojas.controller';
import { HojasDescargaController } from './descarga.controller';
import { HojasService } from './hojas.service';

/** Las hojas de las solicitudes en PDF y su descarga por enlace (ADR-109). */
@Module({
  imports: [AuthModule, PermisosModule, AdelantosModule, VacacionesModule],
  controllers: [HojasDescargaController, HojasController],
  providers: [HojasService],
})
export class HojasModule {}
