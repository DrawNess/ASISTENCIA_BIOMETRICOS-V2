import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UnionController } from './union.controller';
import { UnionService } from './union.service';

@Module({
  imports: [AuthModule],
  controllers: [UnionController],
  providers: [UnionService],
})
export class UnionModule {}
