import { forwardRef, Module } from '@nestjs/common';
import { MqttGatewayModule } from '../mqtt-gateway/mqtt-gateway.module';
import { RepairOrdersController } from './repair-orders.controller';
import { LegacyTicketsController } from './legacy-tickets.controller';
import { RepairOrdersService } from './repair-orders.service';
import { KnowledgeBaseRecorder } from './knowledge-base-recorder';
import { RepairOrderFeedbackStatsService } from './repair-order-feedback-stats.service';
import { EscalationModule } from '../escalation/escalation.module';

@Module({
  imports: [EscalationModule, forwardRef(() => MqttGatewayModule)],
  controllers: [RepairOrdersController, LegacyTicketsController],
  providers: [RepairOrdersService, KnowledgeBaseRecorder, RepairOrderFeedbackStatsService],
  exports: [RepairOrdersService],
})
export class RepairOrdersModule {}
