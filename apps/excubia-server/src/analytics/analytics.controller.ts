import { Controller, Get, Query } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { RequirePermission } from '../rbac/permissions.guard';

/**
 * `companyId` n'a d'effet que pour un SUPER_ADMIN — c'est le selecteur de
 * societe du dashboard. Les autres roles sont deja bornes par TenantPrisma, et
 * une valeur etrangere y est refusee (403) plutot qu'ignoree.
 */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @RequirePermission('systemhealth:read')
  @Get('health')
  getHealth(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.analyticsService.getSystemHealth(user, companyId);
  }

  @RequirePermission('analytics:read')
  @Get('kpis')
  getKpis(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('zone') zone?: string,
    @Query('machineId') machineId?: string,
    @Query('userId') userId?: string,
    @Query('priority') priority?: string,
    @Query('companyId') companyId?: string,
  ) {
    return this.analyticsService.getKpis(
      { from, to, zone, machineId, userId, priority },
      user,
      companyId,
    );
  }
}
