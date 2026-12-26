import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';
import { AuthGuard } from '../../auth/auth.guard';
import { RolesGuard } from '../../auth/roles.guard';

@Module({
  controllers: [TicketsController],
  providers: [PrismaService, TicketsService],
  exports: [TicketsService],
})
export class TicketsModule {}