import { Module, forwardRef } from '@nestjs/common';

import { EscalationModule } from '../escalation/escalation.module';
import { MqttGatewayModule } from '../mqtt-gateway/mqtt-gateway.module';
import { MachineStateRecorderService } from './machine-state-recorder.service';
import { MachineStateRegistry } from './machine-state-registry';

/**
 * L'histoire des états machine : quand, combien de temps, et pourquoi.
 *
 * `EscalationModule` pour `PlannedStopsService` — le calendrier des arrêts
 * planifiés est la première source de motif, et le réécrire ici en dupliquerait
 * la requête. Aucun `forwardRef` : `EscalationModule` n'importe rien, donc
 * aucun cycle n'est possible.
 *
 * Seul `MachineStateRecorderService` est exporté : la passerelle MQTT appelle
 * une méthode et n'a pas à connaître le registre.
 *
 * `forwardRef` sur `MqttGatewayModule` : celui-ci nous importe pour ÉCRIRE les
 * périodes, et nous l'importons pour les DIFFUSER via `EventsGateway`. Le cycle
 * est réel — il reflète le fait qu'enregistrer et annoncer sont deux moitiés du
 * même geste.
 *
 * `LivenessRegistry` n'est pas importé : `LivenessModule` est `@Global`, et
 * l'état étant en mémoire il FAUT la même instance que celle que nourrit la
 * passerelle. Un provider local en fabriquerait une seconde, vide, et toutes
 * les cadences retomberaient sur le repli.
 */
@Module({
  imports: [EscalationModule, forwardRef(() => MqttGatewayModule)],
  providers: [MachineStateRegistry, MachineStateRecorderService],
  exports: [MachineStateRecorderService, MachineStateRegistry],
})
export class MachineStateModule {}
