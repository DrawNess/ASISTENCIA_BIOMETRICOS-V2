import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { AuthModule } from '../auth/auth.module';
import { ReportesModule } from '../reportes/reportes.module';

@Module({
  imports: [AuthModule, ReportesModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
