import { Module } from '@nestjs/common';
import { MachinesController } from './machines.controller';
import { MachinesService } from './machines.service';
import { MachineHeartbeatService } from './machine-heartbeat.service';
import { MachineLearningService } from './machine-learning.service';
import { MachineSleepWakeService } from './machine-sleep-wake.service';
import { MachineEnrollmentService } from './machine-enrollment.service';
import { MachineStateModule } from '../machine-state/machine-state.module';
import { MqttGatewayModule } from '../mqtt-gateway/mqtt-gateway.module';
import { JetsonRegistryModule } from '../jetsons/jetson-registry.module';

@Module({
  // `MachineStateModule` : le sommeil est un ARRET DECLARE, avec son motif. Il
  // doit apparaitre dans l'histoire des etats, sans quoi une machine endormie
  // deux jours ne laisse aucune trace — `wake()` detruisant `sleepReason` et
  // `sleepStartedAt`, l'information serait alors perdue definitivement.
  // MqttGatewayModule : pour `MachineUpdateBroadcaster`. Pas de cycle — la
  // passerelle n'importe pas ce module.
  // JetsonRegistryModule : l'enrolement avec jeton de societe adopte le
  // boitier par le meme chemin que l'adoption manuelle.
  imports: [MachineStateModule, MqttGatewayModule, JetsonRegistryModule],
  controllers: [MachinesController],
  providers: [
    MachinesService,
    MachineHeartbeatService,
    MachineLearningService,
    MachineSleepWakeService,
    MachineEnrollmentService,
  ],
  exports: [MachinesService, MachineEnrollmentService],
})
export class MachinesModule {}