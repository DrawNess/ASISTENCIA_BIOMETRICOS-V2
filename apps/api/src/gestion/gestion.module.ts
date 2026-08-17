import { Module } from '@nestjs/common';
import { GestionController } from './gestion.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [GestionController],
})
export class GestionModule {}
