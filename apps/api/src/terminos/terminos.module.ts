import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TerminosController } from './terminos.controller';
import { TerminosService } from './terminos.service';

/** Términos de uso y aviso de privacidad (ADR-084): el texto vigente y la aceptación de cada persona. */
@Module({
  imports: [AuthModule],
  controllers: [TerminosController],
  providers: [TerminosService],
  exports: [TerminosService],
})
export class TerminosModule {}
