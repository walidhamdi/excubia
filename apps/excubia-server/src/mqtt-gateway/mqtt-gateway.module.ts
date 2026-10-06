import { Module, forwardRef } from '@nestjs/common';
import { MqttGatewayService } from './mqtt-gateway.service';
import { EventsGateway } from './events.gateway';
import { MachineUpdateBroadcaster } from './machine-update-broadcaster';
import { FaultEpisodeRegistry } from './fault-episode-registry';
import { LivenessService } from './liveness.service';
import { SensorSnapshotBuilder } from './sensor-snapshot-builder';
import { KnowledgeBaseHintProvider } from './knowledge-base-hint-provider';
import { JetsonHeartbeatService } from './jetson-heartbeat.service';
import { MachineResetController } from './machine-reset.controller';
import { EscalationModule } from '../escalation/escalation.module';
import { AuthModule } from '../auth/auth.module';
import { JetsonRegistryModule } from '../jetsons/jetson-registry.module';
import { ValidationModule } from '../validation/validation.module';
import { MlModule } from '../ml/ml.module';
import { MachineStateModule } from '../machine-state/machine-state.module';

@Module({
  // AuthModule pour le JwtService : la passerelle verifie desormais le token
  // presente dans le handshake socket.
  // JetsonRegistryModule : resolution de l'emetteur d'une trame par matricule.
  // `forwardRef` sur ValidationModule : la dependance est VRAIMENT
  // bidirectionnelle et le dire vaut mieux que la contourner. La passerelle
  // ouvre une demande de validation a chaque episode de panne ; le service de
  // validation emet sa notification PAR la passerelle. Deux responsabilites
  // distinctes qui se parlent — la seule alternative serait un bus
  // d'evenements interne, c'est-a-dire de l'indirection pour cacher un cycle
  // qui existe quand meme.
  // MlModule : pas de `forwardRef`, la dependance est a sens unique — le
  // module ML ne connait pas la passerelle.
  imports: [
    EscalationModule,
    AuthModule,
    JetsonRegistryModule,
    forwardRef(() => ValidationModule),
    MlModule,
    // `forwardRef` depuis ce lot : le module d'état nous importe en retour pour
    // diffuser `machine:state` via `EventsGateway`. Enregistrer et annoncer
    // sont deux moitiés du même geste, d'où le cycle.
    forwardRef(() => MachineStateModule),
  ],
  controllers: [MachineResetController],
  providers: [
    MqttGatewayService,
    EventsGateway,
    FaultEpisodeRegistry,
    LivenessService,
    SensorSnapshotBuilder,
    KnowledgeBaseHintProvider,
    JetsonHeartbeatService,
    MachineUpdateBroadcaster,
  ],
  exports: [MqttGatewayService, EventsGateway, MachineUpdateBroadcaster],
})
export class MqttGatewayModule {}