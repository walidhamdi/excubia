import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from './events.gateway';
import { JetsonRegistryService } from '../jetsons/jetson-registry.service';
import { MACHINE_REALTIME_VIEW, withJetsonPresence } from '../machines/machine-view';
import { LivenessRegistry } from '../common/liveness-registry';
import { MachineStateRecorderService } from '../machine-state/machine-state-recorder.service';

/**
 * Sante des boitiers edge.
 *
 * Le heartbeat appartient au BOITIER, plus a la machine : CPU, temperature et
 * uptime decrivent le materiel, et doivent le suivre quand on le remonte
 * ailleurs. Un boitier NON LIE reste donc suivi — c'est meme ainsi qu'il
 * apparait « disponible et vivant » dans l'inventaire de flotte.
 *
 * Chemin systeme : Prisma BRUT, hors contexte tenant (le boitier peut
 * n'appartenir a aucune societe).
 */
@Injectable()
export class JetsonHeartbeatService {
  private readonly logger = new Logger(JetsonHeartbeatService.name);

  constructor(
    private prisma: PrismaService,
    private wsGateway: EventsGateway,
    private jetsons: JetsonRegistryService,
    private liveness: LivenessRegistry,
    private readonly stateRecorder: MachineStateRecorderService,
  ) {}

  /**
   * @param matricule identite publiee par le boitier sur
   *   `excubia/jetsons/{matricule}/heartbeat`. Pour les appareils en service
   *   c'est l'ancien `Machine.id`, devenu leur matricule a la migration —
   *   d'ou la continuite sans reflash.
   */
  async handleHeartbeat(matricule: string, data: any) {
    try {
      // Boitier CONFIGURE seulement. Un inconnu est range dans le registre
      // transitoire par `resolveOrRegister` et ressort `null` : sa presence est
      // visible dans « Detectes », mais on n'ecrit ni heartbeat ni ligne de
      // flotte pour un appareil que personne n'a encore adopte.
      const jetson = await this.jetsons.resolveOrRegister(matricule, data?.ip ?? null);
      if (!jetson) return;

      await this.prisma.jetsonHeartbeat.upsert({
        where: { jetsonId: jetson.id },
        create: {
          jetsonId: jetson.id,
          uptimeSeconds: data.uptime_seconds || 0,
          cpuTempC: data.cpu_temp_c || null,
          cpuPercent: data.cpu_percent || null,
          memoryPercent: data.memory_percent || null,
          camerasConfigured: data.cameras_configured || 0,
          ocrActive: Boolean(data.ocr_active),
          status: 'online',
          lastSeenAt: new Date(),
        },
        update: {
          uptimeSeconds: data.uptime_seconds || 0,
          cpuTempC: data.cpu_temp_c || null,
          cpuPercent: data.cpu_percent || null,
          memoryPercent: data.memory_percent || null,
          camerasConfigured: data.cameras_configured || 0,
          ocrActive: Boolean(data.ocr_active),
          status: 'online',
          lastSeenAt: new Date(),
        },
      });

      await this.jetsons.touch(jetson.id, data?.ip ?? null);
      // Signe de vie UNIQUE : le boitier, et la machine qu'il supervise. C'est
      // ce couple qui basculera ensemble si le silence s'installe.
      this.liveness.touch(jetson.id, jetson.machine?.id ?? null);

      // Retour en ligne : pousse a la Flotte, lie ou non. Une fois par front —
      // apres l'ecriture de `lastHeartbeatAt`, pour que la relecture concorde.
      if (this.liveness.claimOnlineAnnouncement(jetson.id)) {
        this.wsGateway.emitJetsonPresence(jetson.companyId, {
          id: jetson.id,
          matricule: jetson.matricule,
          online: true,
          lastSignalAt: new Date().toISOString(),
        });
      }

      // LE BOITIER REPARLE. Necessaire parce qu'il n'existe AUCUN evenement de
      // retour en ligne : `LivenessRegistry` detecte le front descendant mais
      // pas le montant. Une trame capteur refermerait la periode de perte de
      // telemetrie, mais un boitier qui revient avec des battements SANS
      // capteur — le cas d'un capteur debranche — la laisserait ouverte
      // indefiniment, et cette machine compterait comme muette pour toujours.
      if (jetson.machine) {
        void this.stateRecorder.record(
          jetson.machine.id,
          'LIVENESS',
          { active: false },
          'liveness',
        );
      }

      // Pas de machine liee : le boitier est vivant mais ne surveille rien.
      // On ne remonte donc aucun etat machine — il n'y en a pas.
      if (!jetson.machine) return;



      // Meme projection que la lecture HTTP — voir machine-view.ts.
      const updated = await this.prisma.machine.findUnique({
        where: { id: jetson.machine.id },
        include: MACHINE_REALTIME_VIEW,
      });
      if (updated)
        this.wsGateway.emitMachineUpdate(
          updated.companyId,
        withJetsonPresence(updated, (id) => this.liveness.thresholdFor(id)),
      );
    } catch (err) {
      this.logger.error(`[HEARTBEAT] ${matricule}: ${(err as Error).message}`);
    }
  }

}
