import { Module } from '@nestjs/common';
import { MachinesController } from './machines.controller';
import { MachinesService } from './machines.service';
import { MachineHeartbeatService } from './machine-heartbeat.service';
import { MachineLearningService } from './machine-learning.service';
import { MachineSleepWakeService } from './machine-sleep-wake.service';

@Module({
  controllers: [MachinesController],
  providers: [
    MachinesService,
    MachineHeartbeatService,
    MachineLearningService,
    MachineSleepWakeService,
  ],
  exports: [MachinesService],
})
export class MachinesModule {}