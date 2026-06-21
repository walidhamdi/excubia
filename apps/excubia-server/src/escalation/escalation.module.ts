import { Module } from '@nestjs/common';
import { EscalationController } from './escalation.controller';
import { EscalationService } from './escalation.service';
import { ReinforcementService } from './reinforcement.service';
import { DowntimeAlertsService } from './downtime-alerts.service';
import { PlannedStopsService } from './planned-stops.service';
import { EscalationCronService } from './escalation-cron.service';

@Module({
  controllers: [EscalationController],
  providers: [
    EscalationService,
    ReinforcementService,
    DowntimeAlertsService,
    PlannedStopsService,
    EscalationCronService,
  ],
  exports: [EscalationService],
})
export class EscalationModule {}