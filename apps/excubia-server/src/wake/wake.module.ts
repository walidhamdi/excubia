import { Module } from '@nestjs/common';
import { WakeService } from './wake.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../mqtt-gateway/events.gateway';

@Module({
  providers: [WakeService, PrismaService, EventsGateway],
  exports: [WakeService],
})
export class WakeModule {}