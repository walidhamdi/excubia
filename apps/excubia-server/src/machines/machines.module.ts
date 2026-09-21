import { Module } from '@nestjs/common';
import { MachinesController } from './machines.controller';
import { MachinesService } from './machines.service';
import { MachineHeartbeatService } from './machine-heartbeat.service';
import { MachineLearningService } from './machine-learning.service';
import { MachineSleepWakeService } from './machine-sleep-wake.service';
import { MachineEnrollmentService } from './machine-enrollment.service';
import { MachineStateModule } from '../machine-state/machine-state.module';

@Module({
  // `MachineStateModule` : le sommeil est un ARRET DECLARE, avec son motif. Il
  // doit apparaitre dans l'histoire des etats, sans quoi une machine endormie
  // deux jours ne laisse aucune trace — `wake()` detruisant `sleepReason` et
  // `sleepStartedAt`, l'information serait alors perdue definitivement.
  imports: [MachineStateModule],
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