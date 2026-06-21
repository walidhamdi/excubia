import { Module } from '@nestjs/common';
import { MqttGatewayService } from './mqtt-gateway.service';
import { EventsGateway } from './events.gateway';
import { RepairOrderDedupRegistry } from './repair-order-dedup-registry';
import { SensorSnapshotBuilder } from './sensor-snapshot-builder';
import { KnowledgeBaseHintProvider } from './knowledge-base-hint-provider';
import { JetsonHeartbeatService } from './jetson-heartbeat.service';
import { EscalationModule } from '../escalation/escalation.module';

@Module({
  imports: [EscalationModule],
  providers: [
    MqttGatewayService,
    EventsGateway,
    RepairOrderDedupRegistry,
    SensorSnapshotBuilder,
    KnowledgeBaseHintProvider,
    JetsonHeartbeatService,
  ],
  exports: [MqttGatewayService, EventsGateway],
})
export class MqttGatewayModule {}