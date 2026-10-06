import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LivenessRegistry } from '../common/liveness-registry';
import {
  MACHINE_REALTIME_VIEW,
  withJetsonPresence,
} from '../machines/machine-view';
import { EventsGateway } from './events.gateway';

/**
 * Pousse `machine:update` — la machine entiere, dans la projection affichee.
 *
 * UN SEUL chemin pour cette charge utile. Chaque emetteur la construisait a
 * sa facon, et celui de l'ingestion oubliait `withJetsonPresence` : le
 * dashboard Angular lit un `online` absent comme « hors ligne », et comme ce
 * push partait a chaque trame (15 fois plus souvent que le heartbeat), le
 * boitier s'y affichait deconnecte la plupart du temps.
 *
 * La charge reste COMPLETE, jamais un correctif partiel : le dashboard React
 * fusionne, mais l'Angular REMPLACE l'objet (`toMachine`) — une charge
 * partielle y effacerait zone, techniciens, boitier et sommeil.
 */
@Injectable()
export class MachineUpdateBroadcaster {
  private readonly logger = new Logger(MachineUpdateBroadcaster.name);

  constructor(
    // Client BRUT : appele depuis l'ingestion, hors de toute requete.
    private readonly prisma: PrismaService,
    private readonly gateway: EventsGateway,
    private readonly liveness: LivenessRegistry,
  ) {}

  /**
   * Relit et diffuse. Ne leve jamais : une diffusion ratee ne doit pas faire
   * echouer l'ecriture qui l'a declenchee — l'ecran se rattrapera au push
   * suivant ou au prochain chargement.
   */
  async broadcast(machineId: string): Promise<void> {
    try {
      const machine = await this.prisma.machine.findUnique({
        where: { id: machineId },
        include: MACHINE_REALTIME_VIEW,
      });
      if (!machine) return;
      this.gateway.emitMachineUpdate(
        machine.companyId,
        withJetsonPresence(machine, (id) => this.liveness.thresholdFor(id)),
      );
    } catch (err) {
      this.logger.warn(
        `machine:update ${machineId} non diffuse : ${(err as Error).message}`,
      );
    }
  }
}
