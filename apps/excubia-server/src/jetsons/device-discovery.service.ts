import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { DetectedDevicesRegistry } from './detected-devices.registry';
import { JETSON_OFFLINE_AFTER_MS } from './jetson-status';
import { DEVICE_NOTIFICATIONS_ENABLED } from '../common/feature-flags';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { QueueService } from '../queue/queue.service';

/**
 * Jetson auto-onboarding — detection (SLICE 1).
 *
 * Interroge l'API HTTP edge de chaque IP candidate et, pour tout Jetson trouve,
 * upsert une ligne `Jetson` puis (a la premiere detection) emet
 * `device:detected` pour que le dashboard propose l'onboarding a un admin.
 *
 * Depuis le lot flotte, la detection ecrit directement dans `Jetson` : un
 * boitier vu mais non attribue est simplement `companyId = null`
 * (`UNALLOCATED`). L'ancienne table `PendingDevice` a disparu — « en attente »
 * n'etait pas un objet different, c'etait le meme boitier a un autre stade.
 *
 * C'est volontairement un POLL, sans aucune modif de l'appareil — la slice 2
 * remplacera ce poll par un announce emis par le Jetson lui-meme
 * (source = "announce"), sans changer ni PendingDevice ni l'evenement.
 *
 * Les IP candidates viennent de DEVICE_DISCOVERY_IPS (separees par des virgules) ;
 * par defaut le Jetson walid-01 connu, pour que le flux soit demontrable tel quel.
 */
@Injectable()
export class DeviceDiscoveryService {
  private readonly logger = new Logger(DeviceDiscoveryService.name);
  private static readonly PROBE_TIMEOUT_MS = 4000;
  private static readonly EDGE_PORT = 8080;
  // Un appareil silencieux plus longtemps que ceci puis revu = « (re)branche ».
  // On reste au-dessus d'un tick de sonde (30 s) : avec le seuil de presence a
  // 10 s, chaque tick verrait tous les boitiers « revenir » et re-emettrait la
  // notification a chaque tour. Detecter un retour et declarer une absence
  // n'ont pas les memes exigences.
  private static readonly PRESENCE_STALE_MS = Math.max(60_000, JETSON_OFFLINE_AFTER_MS);

  private readonly probeIps = (process.env.DEVICE_DISCOVERY_IPS ?? '192.168.1.40')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: EventsGateway,
    private readonly detected: DetectedDevicesRegistry,
    private readonly queue: QueueService,
  ) {}

  /**
   * Sonde des boitiers du reseau, toutes les 30 s. Sur deux replicas, chaque boitier etait sonde deux fois.
   *
   * AVEC BullMQ : travail periodique UNIQUE pour tout le cluster — un `@Cron`
   * tournerait sur chaque replica. SANS : le `@Cron` ci-dessous, gate par
   * `queue.enabled`, fait le travail sur ce seul processus, comme avant.
   */
  async onModuleInit() {
    await this.queue.schedule('device-discovery', () => this.discover(), { every: 30_000 });
  }

  @Cron('*/30 * * * * *')
  async onDiscoverTick() {
    if (this.queue.enabled) return;
    await this.discover();
  }

  async discover() {
    if (this.probeIps.length > 0) {
      await Promise.all(this.probeIps.map((ip) => this.probe(ip)));
    }
    // Sweep de presence a la fin des sondes. Un SEUL @Cron dans ce service :
    // deux jobs a expression identique se marchaient dessus a l'enregistrement.
    await this.markStaleOffline();
  }

  // Passe hors ligne les Jetson detectes qui ne repondent plus, et notifie le
  // dashboard (`device:offline`) pour qu'il bascule leur statut. Miroir du sweep
  // heartbeat des machines enrolees.
  private async markStaleOffline() {
    // NOTIF-DISABLED: ce balayage n'existe QUE pour notifier — il ne modifie
    // aucun etat, la presence etant calculee a la lecture. Sans notifications,
    // il ne produirait qu'une ligne de journal toutes les 30 s par boitier
    // muet, dans le terminal de qui fait tourner le serveur.
    if (!DEVICE_NOTIFICATIONS_ENABLED) return;

    const cutoff = new Date(Date.now() - DeviceDiscoveryService.PRESENCE_STALE_MS);
    // Les boitiers vus recemment par la sonde ET silencieux depuis. Le
    // heartbeat MQTT compte comme signe de vie : un boitier qui publie mais
    // dont l'API HTTP est injoignable n'est pas hors ligne.
    const stale = await this.prisma.jetson.findMany({
      where: {
        lastSeenAt: { not: null, lt: cutoff },
        OR: [{ lastHeartbeatAt: null }, { lastHeartbeatAt: { lt: cutoff } }],
      },
      select: { id: true, matricule: true, label: true, lastKnownIp: true, companyId: true },
    });
    for (const d of stale) {
      try {
        this.gateway.emitDeviceOffline(
          { id: d.id, deviceId: d.matricule, name: d.label, ip: d.lastKnownIp, online: false },
          d.companyId,
        );
        this.logger.log(`[DISCOVERY] Jetson hors ligne: ${d.label ?? d.matricule}`);
      } catch (err) {
        this.logger.error(
          `[DISCOVERY] sweep error ${d.matricule}: ${(err as Error).message}`,
        );
      }
    }
  }

  private async probe(ip: string) {
    let cfg: any;
    try {
      cfg = await this.fetchJson(
        `http://${ip}:${DeviceDiscoveryService.EDGE_PORT}/api/config`,
      );
    } catch (err) {
      // Injoignable = non branche / eteint : bruit attendu, on reste en debug.
      this.logger.debug(`[DISCOVERY] ${ip} injoignable: ${(err as Error).message}`);
      return;
    }
    if (!cfg || typeof cfg !== 'object') return;

    // Identite auto-declaree du boitier. Aujourd'hui `machine_id` cote edge —
    // qui EST le matricule des boitiers migres, l'ancien `Machine.id`. A
    // defaut, l'IP sert d'identite provisoire.
    const declared: string | null = cfg.machine_id ? String(cfg.machine_id) : null;
    const matricule = declared ?? `ip:${ip}`;
    const label: string | null = cfg.name ?? null;

    const existing = await this.prisma.jetson.findUnique({
      where: { matricule },
      select: { id: true, companyId: true, machineId: true, lastSeenAt: true },
    });

    // Etait silencieux = deja connu mais plus vu depuis un moment. Son retour
    // est le front montant « (re)branche » (power-cycle inclus).
    const wasOffline =
      existing != null &&
      (existing.lastSeenAt === null ||
        Date.now() - existing.lastSeenAt.getTime() > DeviceDiscoveryService.PRESENCE_STALE_MS);

    // Boitier NON CONFIGURE : rien en base. La sonde le fait exister a
    // l'ecran, pas dans l'inventaire — l'adoption seule persiste.
    if (!existing) {
      const first = await this.detected.remember(matricule, {
        label,
        ip,
        source: 'probe',
        sensors: Array.isArray(cfg.sensors) ? cfg.sensors.map(String) : [],
      });
      if (first) {
        this.gateway.emitDetectedChanged();
        this.gateway.emitDeviceDetected({
          id: matricule,
          deviceId: matricule,
          name: label,
          ip,
          online: true,
          source: 'probe',
          detectedAt: new Date().toISOString(),
        });
      }
      return;
    }

    const record = await this.prisma.jetson.update({
      where: { matricule },
      data: {
        // `label` seulement s'il est renseigne : ne pas effacer un libelle
        // saisi par un admin parce que le boitier renvoie un champ vide.
        ...(label ? { label } : {}),
        lastKnownIp: ip,
        lastSeenAt: new Date(),
        raw: cfg,
      },
      select: { id: true, companyId: true, machineId: true, firstSeenAt: true },
    });

    // On notifie a la premiere detection ET a chaque re-apparition apres
    // coupure — mais pas a chaque tick de 30 s, ni pour un boitier deja
    // alloue a une societe (son onboarding est termine).
    if (!record.companyId && wasOffline) {
      this.gateway.emitDeviceDetected(
        {
          id: record.id,
          deviceId: matricule,
          name: label,
          ip,
          machineId: record.machineId,
          linked: record.machineId !== null,
          linkedCompanyId: record.companyId,
          online: true,
          source: 'probe',
          detectedAt: record.firstSeenAt,
        },
        record.companyId,
      );
      this.logger.log(
        `[DISCOVERY] Jetson ${existing ? 're-detecte' : 'detecte'}: ${label ?? matricule} @ ${ip}`,
      );
    }
  }

  private async fetchJson(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      DeviceDiscoveryService.PROBE_TIMEOUT_MS,
    );
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as unknown;
    } finally {
      clearTimeout(timer);
    }
  }
}
