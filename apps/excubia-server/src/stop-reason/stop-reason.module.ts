import { Module } from '@nestjs/common';

import { StopReasonService } from './stop-reason.service';

/**
 * Le déclencheur qui manquait.
 *
 * Aucun `imports` : `ValidationModule` est `@Global` — précisément parce que la
 * passerelle MQTT ouvre une demande à chaque épisode de panne — donc
 * `ValidationRequestsService` est injectable sans l'importer, et sans créer un
 * second cycle avec la passerelle.
 */
@Module({
  providers: [StopReasonService],
  exports: [StopReasonService],
})
export class StopReasonModule {}
