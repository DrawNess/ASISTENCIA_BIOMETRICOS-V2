import { Module } from '@nestjs/common';
import { GestionController } from './gestion.controller';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';

@Module({
  imports: [AuthModule, ConfigModule],
  controllers: [GestionController],
})
export class GestionModule {}
