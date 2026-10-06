import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { MlBaselineController } from './ml-baseline.controller';
import { MlBaselineService } from './ml-baseline.service';
import { MlScoringService } from './ml-scoring.service';
import { MlSidecarClient } from './ml-sidecar.client';

/**
 * Le chemin ML, isole dans son propre module.
 *
 * `MlScoringService` est ce dont la passerelle MQTT a besoin : elle ne doit
 * connaitre ni le tampon, ni la baseline. Elle appelle une methode, sans
 * `await`, et ne sait rien du reste.
 *
 * `MlSidecarClient` est exporte EN PLUS, pour `MlMetricsModule` seul : la page
 * de sante du modele doit lire `/v1/meta` (seuil, quantile, provenance) sans
 * refabriquer un second client — donc un second disjoncteur, qui ne verrait
 * pas les echecs du premier.
 *
 * `MlBaselineController` expose le gel de baseline (EXCUBIA-21) : sans lui,
 * aucune machine ne quittait BOOTSTRAP sans SQL a la main.
 *
 * Le module ne depend pas de la passerelle, donc aucun `forwardRef`.
 */
@Module({
  imports: [PrismaModule],
  controllers: [MlBaselineController],
  providers: [MlScoringService, MlBaselineService, MlSidecarClient],
  exports: [MlScoringService, MlBaselineService, MlSidecarClient],
})
export class MlModule {}
