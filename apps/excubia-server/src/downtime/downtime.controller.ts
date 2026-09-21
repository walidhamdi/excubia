import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';

import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission } from '../rbac/permissions.guard';
import { DowntimeService } from './downtime.service';

/**
 * Temps d'arrêt : combien, et pourquoi.
 *
 * Permission `analytics:read` RÉUTILISÉE et non `downtime:read` : une clé
 * nouvelle renverrait 403 à tout le monde — y compris aux rôles admin
 * existants — tant que le catalogue de permissions ET la resynchronisation des
 * rôles système n'auraient pas été édités tous les deux. On réutilise
 * maintenant ; on séparera le jour où les publics divergeront.
 */
@Controller('downtime')
export class DowntimeController {
  constructor(private readonly downtime: DowntimeService) {}

  @RequirePermission('analytics:read')
  @Get('summary')
  summary(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('machineId') machineId?: string,
    @Query('companyId') companyId?: string,
  ) {
    return this.downtime.summary({ ...this.window(from, to), machineId, companyId }, user);
  }

  @RequirePermission('analytics:read')
  @Get('spans')
  spans(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('machineId') machineId?: string,
    @Query('companyId') companyId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.downtime.spans(
      { ...this.window(from, to), machineId, companyId },
      user,
      limit ? parseInt(limit, 10) : undefined,
    );
  }

  @RequirePermission('machine:read')
  @Get('machines/:id/current')
  current(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.downtime.current(id, user);
  }

  /**
   * Fenêtre par défaut : les 7 derniers jours.
   *
   * Bornes VALIDÉES et non silencieusement corrigées : une date illisible qui
   * deviendrait « maintenant » produirait un total plausible et faux, ce que
   * personne ne remarquerait.
   */
  private window(from?: string, to?: string) {
    const end = to ? new Date(to) : new Date();
    const start = from ? new Date(from) : new Date(end.getTime() - 7 * 86_400_000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Dates `from` / `to` invalides (ISO 8601 attendu)');
    }
    if (end <= start) {
      throw new BadRequestException('`to` doit être postérieur à `from`');
    }
    return { from: start, to: end };
  }
}
