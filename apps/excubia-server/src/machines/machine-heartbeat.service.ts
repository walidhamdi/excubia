import { Inject, Injectable } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { isJetsonOnline } from '../jetsons/jetson-status';
import { LivenessRegistry } from '../common/liveness-registry';
import { companyIdScope } from '../auth/company-read-scope';
import type { AuthUser } from '../auth/auth-user';

/** L'age brut ; la presence, elle, vient du registre de vivacite. */
const decorate = <T extends { lastSeenAt: Date }>(hb: T, online: boolean) => {
  const ageSeconds = Math.floor((Date.now() - new Date(hb.lastSeenAt).getTime()) / 1000);
  return { ...hb, ageSeconds, online, status: online ? 'online' : 'offline' };
};

/**
 * Sante du boitier VU DEPUIS UNE MACHINE.
 *
 * Depuis le lot flotte, le heartbeat appartient au Jetson et non a la machine :
 * on passe donc par le boitier qui lui est actuellement lie. Une machine sans
 * boitier n'a pas de heartbeat — ce n'est pas une panne, c'est un equipement
 * non equipe, et la reponse le dit explicitement.
 */
@Injectable()
export class MachineHeartbeatService {
  constructor(
    @Inject(TENANT_PRISMA) private prisma: TenantPrisma,
    private readonly liveness: LivenessRegistry,
  ) {}

  async getHeartbeat(machineId: string) {
    const jetson = await this.prisma.jetson.findUnique({
      where: { machineId },
      include: { heartbeat: true },
    });
    if (!jetson) return { online: false, reason: 'no_jetson_bound' };
    if (!jetson.heartbeat) return { online: false, reason: 'no_heartbeat' };

    // La PRESENCE se calcule sur les deux signaux du boitier (heartbeat MQTT et
    // sonde HTTP), exactement comme dans la table Flotte. `decorate` ne
    // regardait que le heartbeat : un boitier vu par la sonde mais entre deux
    // battements s'affichait « en ligne » dans la table et « hors ligne » dans
    // cette modale, pour la meme seconde. Deux definitions, deux verdicts.
    const online = isJetsonOnline(jetson, Date.now(), this.liveness.thresholdFor(jetson.id));
    return {
      ...decorate(jetson.heartbeat, online),
      online,
      matricule: jetson.matricule,
      lastKnownIp: jetson.lastKnownIp,
      lastHeartbeatAt: jetson.lastHeartbeatAt,
      lastProbedAt: jetson.lastSeenAt,
    };
  }

  /**
   * Heartbeats des boitiers actuellement lies a une machine.
   *
   * Le filtre porte sur la societe du BOITIER, qui est celle de la machine
   * qu'il surveille : un boitier ne peut etre lie qu'a une machine de sa
   * propre societe (invariant verifie au bind).
   */
  async getAllHeartbeats(user?: AuthUser, companyId?: string) {
    const jetsons = await this.prisma.jetson.findMany({
      where: { machineId: { not: null }, ...companyIdScope(user, companyId) },
      include: { heartbeat: true, machine: true },
    });
    return jetsons
      .filter((jetson) => jetson.heartbeat !== null)
      .map((jetson) => ({
        ...decorate(
          jetson.heartbeat!,
          isJetsonOnline(jetson, Date.now(), this.liveness.thresholdFor(jetson.id)),
        ),
        matricule: jetson.matricule,
        lastKnownIp: jetson.lastKnownIp,
        machine: jetson.machine,
      }));
  }
}
