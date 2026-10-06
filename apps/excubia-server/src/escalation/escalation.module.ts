import { Module } from '@nestjs/common';
import { EscalationController } from './escalation.controller';
import { EscalationService } from './escalation.service';
import { EscalationDeliveryService } from './escalation-delivery.service';
import { EscalationCoverageService } from './escalation-coverage.service';
import { ReinforcementService } from './reinforcement.service';
import { PlannedStopsService } from './planned-stops.service';
import { EscalationCronService } from './escalation-cron.service';
import { EscalationLadderService } from './escalation-ladder.service';

@Module({
  controllers: [EscalationController],
  providers: [
    EscalationDeliveryService,
    EscalationCoverageService,
    EscalationService,
    ReinforcementService,
    PlannedStopsService,
    EscalationCronService,
    EscalationLadderService,
  ],
  // `PlannedStopsService` exporte pour l'enregistreur de periodes d'etat : le
  // calendrier est la premiere source de motif d'un arret, et le dupliquer
  // ailleurs ferait diverger deux definitions de « arret planifie en cours ».
  exports: [EscalationService, EscalationDeliveryService, PlannedStopsService, EscalationLadderService],
})
export class EscalationModule {}