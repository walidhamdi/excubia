import { Module } from '@nestjs/common';

import { DowntimeController } from './downtime.controller';
import { DowntimeService } from './downtime.service';

/**
 * Lecture seule sur l'histoire des états. Aucun lien avec l'enregistreur : ce
 * module lit une table, il n'observe rien.
 */
@Module({
  controllers: [DowntimeController],
  providers: [DowntimeService],
  exports: [DowntimeService],
})
export class DowntimeModule {}
