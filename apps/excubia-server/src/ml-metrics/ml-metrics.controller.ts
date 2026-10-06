import { BadRequestException, Controller, Get, Query } from '@nestjs/common';

import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../rbac/permissions.guard';
import { MlMetricsService } from './ml-metrics.service';

/**
 * Ce que le modele ML fait, mesure sur ce qui est REELLEMENT en base.
 *
 * Tout ce qui decrit le modele IA est reserve a l'exploitant : les deux routes
 * exigent `systemhealth:read`, permission de portee PLATEFORME (SUPER_ADMIN
 * seul). `analytics:read`, detenu par tous les roles, l'ouvrait aux societes.
 *
 * `companyId` n'a d'effet que pour un SUPER_ADMIN : c'est le selecteur de
 * societe du dashboard, comme sur `/analytics` et `/downtime`.
 */
@Controller('ml')
export class MlMetricsController {
  constructor(private readonly metrics: MlMetricsService) {}

  @RequirePermission('systemhealth:read')
  @Get('accuracy')
  accuracy(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('machineId') machineId?: string,
    @Query('companyId') companyId?: string,
  ) {
    return this.metrics.accuracy(
      { ...this.window(from, to), machineId, companyId },
      user,
    );
  }

  /**
   * Lie ? Repond ? — sondee toutes les 10 s par la page Sante systeme, d'ou
   * `systemhealth:read` et non `analytics:read`. Route separee de
   * `/analytics/health` : un sidecar lent (delai de 2 s) ne doit pas retarder
   * le reste de la page.
   */
  @RequirePermission('systemhealth:read')
  @Get('status')
  status(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.metrics.status(user, companyId);
  }

  /**
   * Fenetre par defaut : les 30 derniers jours, pour coller a la carte du
   * dashboard qui demande deja 30 jours de KPI.
   *
   * Bornes VALIDEES et non silencieusement corrigees, comme pour le temps
   * d'arret : une date illisible qui deviendrait « maintenant » produirait un
   * taux d'alerte plausible et faux — le pire resultat possible sur un ecran
   * dont tout l'objet est de dire la verite sur un modele.
   */
  private window(from?: string, to?: string) {
    const end = to ? new Date(to) : new Date();
    const start = from ? new Date(from) : new Date(end.getTime() - 30 * 86_400_000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Dates `from` / `to` invalides (ISO 8601 attendu)');
    }
    if (end <= start) {
      throw new BadRequestException('`to` doit être postérieur à `from`');
    }
    return { from: start, to: end };
  }
}
