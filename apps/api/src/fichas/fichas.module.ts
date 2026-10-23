import { Module } from '@nestjs/common';
import { FichasController } from './fichas.controller';
import { FichasService } from './fichas.service';
import { CredencialService } from './credencial.service';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { ErpModule } from '../integraciones/erp.module';

@Module({
  imports: [AuthModule, ConfigModule, ErpModule],
  controllers: [FichasController],
  providers: [FichasService, CredencialService],
  exports: [FichasService],
})
export class FichasModule {}
