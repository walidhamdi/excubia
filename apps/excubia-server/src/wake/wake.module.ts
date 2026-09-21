import { Module } from '@nestjs/common';
import { WakeService } from './wake.service';
import { MqttGatewayModule } from '../mqtt-gateway/mqtt-gateway.module';

/**
 * EventsGateway est IMPORTE, plus re-declare ici.
 *
 * Le declarer en `providers` en creait une seconde instance : deux passerelles
 * distinctes attachees au meme serveur socket.io, donc un `handleConnection`
 * execute deux fois par connexion depuis que l'authentification y vit.
 * PrismaService disparait aussi de la liste — PrismaModule est @Global.
 */
@Module({
  imports: [MqttGatewayModule],
  providers: [WakeService],
  exports: [WakeService],
})
export class WakeModule {}
