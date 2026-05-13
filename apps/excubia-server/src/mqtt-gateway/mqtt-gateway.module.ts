import { Module } from '@nestjs/common';
import { MqttGatewayService } from './mqtt-gateway.service';
import { EventsGateway } from './events.gateway';
import { EscalationModule } from '../escalation/escalation.module';

@Module({
  imports: [EscalationModule],
  providers: [MqttGatewayService, EventsGateway],
  exports: [MqttGatewayService, EventsGateway],
})
export class MqttGatewayModule {}