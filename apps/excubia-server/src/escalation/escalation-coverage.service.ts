import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { resolveCompanyFilter } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';

/**
 * Quelles machines n'ont PAS de politique d'escalade.
 *
 * POURQUOI CE SERVICE EXISTE. L'escalade devient le seul chemin de
 * notification, et une machine sans regle ne pourra plus ouvrir d'ordre de
 * reparation. Comme l'etiquette d'apprentissage nait desormais a la
 * RESOLUTION d'un ordre, une machine mal configuree cesse silencieusement de
 * produire des etiquettes — la telemetrie continue d'arriver, et rien ne le
 * signale.
 *
 * C'est exactement le genre de panne qu'on ne decouvre qu'en cherchant
 * pourquoi le modele n'apprend rien, six semaines plus tard. Ce service la
 * rend visible AVANT qu'elle ne coute quelque chose.
 *
 * Client BRUT : le calcul croise machines et regles sans filtre tenant propre —
 * le scoping societe est applique explicitement ci-dessous, et il doit
 * fonctionner aussi pour un SUPER_ADMIN qui regarde tout.
 */
@Injectable()
export class EscalationCoverageService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `resolveCompanyFilter` seul ne suffit PAS ici : il renvoie `{}` pour un
   * role tenant, en comptant sur TenantPrisma — que ce client brut n'applique
   * pas. Un CLIENT_ADMIN recevait donc les machines et regles de TOUTES les societes.
   * Meme regle que `AnalyticsService.rawCompanyId` : un role tenant est borne a
   * sa propre societe, et sans societe on refuse plutot que de tout montrer.
   */
  private companyScope(user: AuthUser, companyId?: string): { companyId?: string } {
    const filter = resolveCompanyFilter(user, companyId); // 403 si societe etrangere
    if (user.role === 'SUPER_ADMIN') {
      return 'companyId' in filter ? { companyId: filter.companyId as string } : {};
    }
    if (!user.companyId) throw new ForbiddenException('Compte sans societe rattachee');
    return { companyId: user.companyId };
  }

  async report(user: AuthUser, companyId?: string) {
    const scope = this.companyScope(user, companyId);

    const machines = await this.prisma.machine.findMany({
      where: scope,
      select: {
        id: true, name: true, zone: true, companyId: true,
        company: { select: { name: true } },
        _count: { select: { events: true } },
      },
      orderBy: { name: 'asc' },
    });

    // Les regles ACTIVES visant explicitement une machine, plus l'existence
    // d'un repli par societe. On ne rejoue pas ici la chaine complete de
    // `findMatchingRule` : ce qui interesse l'exploitant, c'est « cette machine
    // a-t-elle SA politique », pas « par quel detour finit-elle par en trouver
    // une ». Une machine qui ne survit que grace a `isDefault` est signalee
    // comme telle, parce qu'elle tombera au moment ou le repli disparaitra.
    const rules = await this.prisma.escalationRule.findMany({
      where: { isActive: true, ...scope },
      select: { machineId: true, companyId: true, isDefault: true, name: true },
    });
    const byMachine = new Map(rules.filter((r) => r.machineId).map((r) => [r.machineId!, r.name]));
    const defaultsByCompany = new Set(
      rules.filter((r) => r.isDefault).map((r) => r.companyId),
    );

    const rows = machines.map((m) => {
      const own = byMachine.get(m.id) ?? null;
      const fallback = !own && defaultsByCompany.has(m.companyId);
      return {
        machineId: m.id,
        machine: m.name,
        zone: m.zone,
        company: m.company?.name ?? null,
        /** Nombre de releves : une machine SILENCIEUSE est moins urgente. */
        eventCount: m._count.events,
        rule: own,
        status: own ? 'ok' : fallback ? 'fallback' : 'missing',
      };
    });

    const missing = rows.filter((r) => r.status === 'missing');
    return {
      machines: rows,
      total: rows.length,
      missing: missing.length,
      /** Machines SANS politique ET qui emettent : le cas reellement urgent. */
      missingAndActive: missing.filter((r) => r.eventCount > 0).length,
      fallbackOnly: rows.filter((r) => r.status === 'fallback').length,
    };
  }
}
