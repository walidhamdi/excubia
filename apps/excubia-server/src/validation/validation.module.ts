import { Global, Module, forwardRef } from '@nestjs/common';
import { ValidationRequestsController } from './validation-requests.controller';
import { ValidationRequestsService } from './validation-requests.service';
import { PushService } from './push.service';
import { PushTokensController } from './push-tokens.controller';
import { MqttGatewayModule } from '../mqtt-gateway/mqtt-gateway.module';

/**
 * `@Global()` : la passerelle MQTT ouvre une demande a chaque episode de panne
 * sans avoir a importer ce module — la dependance va deja dans l'autre sens
 * (ce service a besoin de `EventsGateway`), et l'importer des deux cotes
 * ferait un cycle.
 */
@Global()
@Module({
  imports: [forwardRef(() => MqttGatewayModule)],
  controllers: [ValidationRequestsController, PushTokensController],
  providers: [ValidationRequestsService, PushService],
  exports: [ValidationRequestsService, PushService],
})
export class ValidationModule {}
