import { Module } from '@nestjs/common';

import { MlModule } from '../ml/ml.module';
import { MlMetricsController } from './ml-metrics.controller';
import { MlMetricsService } from './ml-metrics.service';

/**
 * La LECTURE du flux de scores, separee du chemin qui l'ecrit.
 *
 * `MlModule` n'est atteint aujourd'hui que par la passerelle MQTT et n'expose
 * aucune route. Le brancher directement sur un controleur melangerait deux
 * cycles de vie : l'un tourne hors requete, sans contexte tenant, et ne doit
 * jamais dependre d'un guard ; l'autre est une route de dashboard. On importe
 * `MlModule` pour son `MlSidecarClient` seul — les modules Nest etant des
 * singletons, `MlScoringService.onModuleInit` n'est pas rejoue.
 */
@Module({
  imports: [MlModule],
  controllers: [MlMetricsController],
  providers: [MlMetricsService],
})
export class MlMetricsModule {}
