import { Module } from '@nestjs/common';
import { JetsonsController } from './jetsons.controller';
import { JetsonsService } from './jetsons.service';
import { DeviceDiscoveryService } from './device-discovery.service';
import { MqttGatewayModule } from '../mqtt-gateway/mqtt-gateway.module';
import { MachinesModule } from '../machines/machines.module';
import { JetsonRegistryModule } from './jetson-registry.module';

/**
 * Flotte de boitiers edge.
 *
 * Absorbe l'ancien module `devices` : la decouverte reseau ecrit desormais
 * directement dans `Jetson`, un appareil « en attente » n'etant qu'un boitier
 * sans societe.
 *
 * Le registre vit dans son propre module (`JetsonRegistryModule`) : le gateway
 * MQTT en depend, et l'y declarer aurait cree un cycle entre les deux modules.
 */
@Module({
  imports: [MqttGatewayModule, JetsonRegistryModule, MachinesModule],
  controllers: [JetsonsController],
  providers: [JetsonsService, DeviceDiscoveryService],
})
export class JetsonsModule {}
