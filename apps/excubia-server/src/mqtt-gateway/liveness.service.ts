import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from './events.gateway';
import { LivenessRegistry } from '../common/liveness-registry';
import { MACHINE_REALTIME_VIEW, withJetsonPresence } from '../machines/machine-view';
import { MachineStateRecorderService } from '../machine-state/machine-state-recorder.service';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

/**
 * LE balayage de vivacite — un seul, pour le boitier ET sa machine.
 *
 * Regle metier : le boitier SUPERVISE la machine. Tant qu'il parle, l'etat
 * machine suit les lectures (RUNNING / STANDBY / ERROR). Des qu'il se tait,
 * plus personne ne regarde la machine — elle passe OFF, et son boitier passe
 * hors ligne. Les deux dans le MEME tick : ils decrivent le meme fait.
 *
 * Remplace deux balayages qui se contredisaient : celui des boitiers (75 s,
 * toutes les 10 s) et celui des machines (adaptatif, toutes les 2 s). Pendant
 * la fenetre entre les deux, l'ecran montrait une machine OFF avec un boitier
 * « en ligne », ou l'inverse.
 *
 * CE QU'IL NE FAIT PAS : clore un ordre de reparation. Le silence n'est pas un
 * retour a la normale — c'est meme le cas le plus courant, on coupe la machine
 * PARCE QU'elle est en panne. Les episodes de panne ne sont pas touches non
 * plus : au retour, une lecture toujours hors seuil retombe dans l'episode
 * ouvert et ne cree pas un second ordre pour le meme incident.
 *
 * Chemin systeme : Prisma BRUT, hors contexte tenant.
 */
@Injectable()
export class LivenessService {
  private readonly logger = new Logger(LivenessService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: EventsGateway,
    private readonly liveness: LivenessRegistry,
    private readonly stateRecorder: MachineStateRecorderService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.ingests = config.get('ingestion', { infer: true }).enabled;
  }

  /**
   * Le registre de vivacite n'est nourri que par l'ingestion. Ailleurs il est
   * vide, et ce balayage n'aurait rien a dire — on ne le fait pas tourner.
   */
  private readonly ingests: boolean;

  /**
   * Toutes les 2 s. Avec une cadence appareil de 2 s le seuil vaut 5 s : une
   * extinction est vue en 5 a 7 s, la borne haute etant le tour de balayage
   * qui suit le franchissement.
   *
   * Cout negligeable : le registre ne signale un boitier QU'UNE FOIS par
   * extinction, la boucle est donc vide en regime normal.
   */
  @Cron('*/2 * * * * *')
  async sweep() {
    if (!this.ingests) return;
    for (const { jetsonId, silentForMs } of this.liveness.takeNewlyOffline()) {
      try {
        const jetson = await this.prisma.jetson.findUnique({
          where: { id: jetsonId },
          include: { machine: { select: { id: true, name: true, status: true, sleepMode: true } } },
        });
        if (!jetson) {
          this.liveness.forget(jetsonId);
          continue;
        }

        // 1. Le boitier. `JetsonHeartbeat.status` est la trace ecrite ; la
        //    presence affichee, elle, se recalcule a la lecture avec le meme
        //    seuil — les deux disent donc la meme chose.
        await this.prisma.jetsonHeartbeat
          .updateMany({ where: { jetsonId }, data: { status: 'offline' } })
          .catch(() => undefined);

        this.logger.warn(
          `[VIVACITE] ${jetson.label ?? jetson.matricule} silencieux depuis ` +
            `${Math.round(silentForMs / 1000)} s (seuil ${Math.round(this.liveness.thresholdFor(jetsonId) / 1000)} s)`,
        );

        // La Flotte bascule le boitier, qu'il surveille une machine ou non.
        const lastSignal = Math.max(
          jetson.lastHeartbeatAt?.getTime() ?? 0,
          jetson.lastSeenAt?.getTime() ?? 0,
        );
        this.gateway.emitJetsonPresence(jetson.companyId, {
          id: jetson.id,
          matricule: jetson.matricule,
          online: false,
          lastSignalAt: lastSignal > 0 ? new Date(lastSignal).toISOString() : null,
        });

        // 2. Sa machine, dans le meme tour.
        const machine = jetson.machine;
        if (!machine) continue;

        // PERTE DE TELEMETRIE, enregistree INCONDITIONNELLEMENT — au-dessus du
        // garde ci-dessous, et c'est deliberе.
        //
        // Le garde saute l'ecriture de `Machine.status` quand la machine est
        // deja declaree a l'arret, ce qui est correct : on n'ecrase pas une
        // declaration. Mais si l'enregistrement passait sous ce garde, une
        // machine legitimement eteinte dont le boitier meurt ensuite ne
        // laisserait AUCUNE trace. C'est la difference entre « on a perdu de
        // vue 18 fenetres » et « on n'a rien vu ».
        //
        // `void` : hors du chemin critique du balayage.
        void this.stateRecorder.record(machine.id, 'LIVENESS', { active: true }, 'liveness');

        // Un arret DECLARE n'est pas une extinction subie : l'ecraser
        // effacerait l'information qui evite les fausses alertes.
        if (
          machine.status === 'OFF' ||
          machine.status === 'PLANNED_STOP' ||
          machine.sleepMode === true
        ) {
          continue;
        }

        const updated = await this.prisma.machine.update({
          where: { id: machine.id },
          data: { status: 'OFF' },
          include: MACHINE_REALTIME_VIEW,
        });

        // 3. UN seul push. La charge porte la machine ET son boitier (avec ses
        //    dates de presence) : table Machines, colonne BOITIER et Config
        //    machine basculent ensemble, sans rechargement.
        this.gateway.emitMachineUpdate(
          updated.companyId,
          withJetsonPresence(updated, (id) => this.liveness.thresholdFor(id)),
        );
        this.logger.log(`[VIVACITE] ${machine.name} → OFF (son boitier ne repond plus)`);
      } catch (err) {
        this.logger.error(`[VIVACITE] ${jetsonId}: ${(err as Error).message}`);
      }
    }
  }
}
