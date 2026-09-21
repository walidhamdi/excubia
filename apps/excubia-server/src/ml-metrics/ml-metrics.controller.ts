import { BadRequestException, Controller, Get, Query } from '@nestjs/common';

import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../rbac/permissions.guard';
import { MlMetricsService } from './ml-metrics.service';

/**
 * Ce que le modele ML fait, mesure sur ce qui est REELLEMENT en base.
 *
 * Permission `analytics:read` REUTILISEE et non `ml:read`, pour la raison deja
 * ecrite dans `downtime.controller.ts` : une cle nouvelle renverrait 403 a tout
 * le monde — y compris aux roles admin existants — tant que
 * `rbac/permissions.catalog.ts` ET la resynchronisation des roles systeme
 * n'auraient pas ete edites tous les deux.
 *
 * `companyId` n'a d'effet que pour un SUPER_ADMIN : c'est le selecteur de
 * societe du dashboard, comme sur `/analytics` et `/downtime`.
 */
@Controller('ml')
export class MlMetricsController {
  constructor(private readonly metrics: MlMetricsService) {}

  @RequirePermission('analytics:read')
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
