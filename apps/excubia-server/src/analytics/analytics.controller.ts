import { Controller, Get, Query } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('health')
  getHealth() {
    return this.analyticsService.getSystemHealth();
  }

  @Get('kpis')
  getKpis(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('zone') zone?: string,
    @Query('machineId') machineId?: string,
    @Query('userId') userId?: string,
    @Query('priority') priority?: string,
  ) {
    return this.analyticsService.getKpis({ from, to, zone, machineId, userId, priority });
  }
}