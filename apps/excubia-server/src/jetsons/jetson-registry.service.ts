import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DetectedDevicesRegistry } from './detected-devices.registry';
import { IngestTargetCache } from '../cache/ingest-target-cache.service';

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
    // Une ligne de flotte qui apparait change ce que l'ingestion resout.
    private readonly targets: IngestTargetCache,
  ) {}

  /**
   * ADOPTION : un matricule detecte (ou annonce a l'instant) entre en base.
   *
   * Seul point de creation d'un boitier a partir d'un appareil reel. Trois
   * chemins y passent : l'adoption par le SUPER_ADMIN, l'enrolement avec le
   * jeton d'une societe, et la reclamation par code d'appairage. Les garder
   * sur un seul code evite qu'une regle (doublon, oubli du detecte) diverge
   * d'un chemin a l'autre.
   *
   * @param fallback ce que l'appelant sait deja quand l'appareil n'est pas
   *   (encore) dans le registre transitoire — cas de l'enrolement avec jeton.
   */
  async adoptDetected(
    matricule: string,
    data: { label?: string | null; companyId?: string | null },
    fallback: { label?: string | null; ip?: string | null; sensors?: string[] } = {},
  ) {
    const trimmed = matricule?.trim();
    if (!trimmed) throw new BadRequestException('Matricule requis');

    const already = await this.prisma.jetson.findUnique({ where: { matricule: trimmed } });
    if (already) {
      await this.detected.forget(trimmed);
      throw new ConflictException('Ce boitier est deja dans la flotte');
    }

    if (data.companyId) {
      const company = await this.prisma.company.findUnique({ where: { id: data.companyId } });
      if (!company) throw new BadRequestException(`Societe ${data.companyId} introuvable`);
    }

    // Le detecte porte l'IP et le libelle remontes par l'appareil : on les
    // reprend plutot que de creer une ligne vide a cote de ce qu'on sait deja.
    const seen = await this.detected.get(trimmed);
    const sensors = seen?.sensors.length ? seen.sensors : (fallback.sensors ?? []);

    const jetson = await this.prisma.jetson.create({
      data: {
        matricule: trimmed,
        label: data.label?.trim() || seen?.label || fallback.label?.trim() || null,
        companyId: data.companyId ?? null,
        lastKnownIp: seen?.ip ?? fallback.ip ?? null,
        lastSeenAt: seen?.lastSeenAt ?? new Date(),
        source: seen?.source ?? 'announce',
        ...(sensors.length ? { raw: { sensors } as never } : {}),
      },
    });
    await this.targets.invalidateAll();

    // Il a quitte le transitoire : le laisser dans les deux listes ferait
    // croire a deux appareils.
    await this.detected.forget(trimmed);
    this.logger.log(
      `[ADOPTE] ${trimmed} -> ${data.companyId ? `societe ${data.companyId}` : 'pool plateforme'}`,
    );
    return jetson;
  }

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

    await this.detected.remember(matricule, { ip, source: 'announce' });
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
