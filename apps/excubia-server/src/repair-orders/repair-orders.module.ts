import { Module } from '@nestjs/common';
import { RepairOrdersController } from './repair-orders.controller';
import { LegacyTicketsController } from './legacy-tickets.controller';
import { RepairOrdersService } from './repair-orders.service';
import { KnowledgeBaseRecorder } from './knowledge-base-recorder';
import { RepairOrderFeedbackStatsService } from './repair-order-feedback-stats.service';

@Module({
  controllers: [RepairOrdersController, LegacyTicketsController],
  providers: [RepairOrdersService, KnowledgeBaseRecorder, RepairOrderFeedbackStatsService],
  exports: [RepairOrdersService],
})
export class RepairOrdersModule {}
