import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionGuard } from './session.guard';
import { RolesGuard } from './roles.guard';
import { PermisosAccesoService } from './permisos-acceso.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionGuard, RolesGuard, PermisosAccesoService],
  exports: [AuthService, SessionGuard, RolesGuard, PermisosAccesoService],
})
export class AuthModule {}
