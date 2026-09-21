import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DetectedDevicesRegistry } from './detected-devices.registry';

/**
 * Resolution d'un boitier a partir de son matricule, pour les chemins SYSTEME
 * (MQTT, crons, decouverte reseau).
 *
 * Client Prisma BRUT : ces chemins s'executent hors de toute requete HTTP,
 * donc hors contexte tenant. Un boitier peut d'ailleurs n'appartenir a aucune
 * societe (pool plateforme) — le scoping n'aurait aucun sens ici.
 */
@Injectable()
export class JetsonRegistryService {
  private readonly logger = new Logger(JetsonRegistryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly detected: DetectedDevicesRegistry,
  ) {}

  /**
   * Trouve le boitier CONFIGURE, ou le range parmi les detectes.
   *
   * Ne cree plus rien. Un boitier qui parle sans etre connu est reel — il faut
   * le voir — mais il n'a pas encore ete decide : il rejoint le registre
   * transitoire au lieu de s'inscrire d'office dans la flotte. L'auto-creation
   * precedente produisait un orphelin a chaque reflash, chaque relance de
   * simulateur, chaque matricule mal recopie.
   *
   * @returns le boitier configure, ou `null` s'il n'est que detecte — auquel
   *          cas l'appelant n'a rien a persister.
   */
  async resolveOrRegister(matricule: string, ip?: string | null) {
    const existing = await this.prisma.jetson.findUnique({
      where: { matricule },
      include: { machine: { select: { id: true, companyId: true, name: true } } },
    });
    if (existing) return existing;

    this.detected.remember(matricule, { ip, source: 'announce' });
    return null;
  }

  /**
   * Simple lecture — ne cree rien.
   *
   * `learningMode` et `sleepMode` font partie de la projection : c'est cet
   * objet que le chemin MQTT transporte jusqu'a `onEpisodeTransition` et
   * `createAutoTicket`, qui les lisent pour taire une machine en rodage ou en
   * sommeil. Absents du select, ils valaient `undefined` et la garde ne se
   * declenchait jamais. Toute reduction de ce select doit verifier ces deux
   * appelants.
   */
  findByMatricule(matricule: string) {
    return this.prisma.jetson.findUnique({
      where: { matricule },
      include: {
        machine: {
          select: {
            id: true,
            companyId: true,
            name: true,
            learningMode: true,
            sleepMode: true,
          },
        },
      },
    });
  }

  /** Marque le boitier vivant. Appele a chaque heartbeat. */
  async touch(jetsonId: string, ip?: string | null) {
    await this.prisma.jetson.update({
      where: { id: jetsonId },
      data: {
        lastHeartbeatAt: new Date(),
        ...(ip ? { lastKnownIp: ip } : {}),
      },
    });
  }
}
