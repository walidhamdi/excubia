import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { EventsService } from './events.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { createEventSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

/**
 * Plafond de `limit` sur la liste brute. Sans lui, `?limit=10000000` fait
 * charger la table Event entiere (JSON compris) en une requete : un seul appel
 * authentifie suffisait a saturer la base et la memoire du serveur.
 */
const MAX_EVENTS_LIMIT = 500;

@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @RequirePermission('event:create')
  @Post()
  create(@ValidatedBody(createEventSchema) data: {
    machineId: string;
    sensorType: string;
    state: string;
    priority?: number;
    imageUrl?: string;
    data: any;
  }) {
    return this.eventsService.create(data);
  }

  @RequirePermission('event:read')
  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('machineId') machineId?: string,
    @Query('sensorType') sensorType?: string,
    @Query('state') state?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('companyId') companyId?: string,
  ) {
    return this.eventsService.findAll({
      machineId,
      sensorType,
      state,
      from,
      to,
      limit: limit ? Math.min(parseInt(limit, 10) || MAX_EVENTS_LIMIT, MAX_EVENTS_LIMIT) : undefined,
    }, user, companyId);
  }

  @RequirePermission('event:read')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.eventsService.findOne(id);
  }

  @RequirePermission('event:read')
  @Get('machine/:machineId/latest')
  getLatest(@Param('machineId') machineId: string) {
    return this.eventsService.getLatestByMachine(machineId);
  }

  @RequirePermission('event:read')
  @Get('machine/:machineId/sensor/:sensorType')
  getBySensor(
    @Param('machineId') machineId: string,
    @Param('sensorType') sensorType: string,
  ) {
    return this.eventsService.getLatestBySensor(machineId, sensorType);
  }

  @RequirePermission('event:read')
  @Get('machine/:machineId/sensor/:sensorType/stats')
  getStats(
    @Param('machineId') machineId: string,
    @Param('sensorType') sensorType: string,
    @Query('hours') hours?: string,
    @Query('includeEvents') includeEvents?: string,
  ) {
    return this.eventsService.getStats(
      machineId,
      sensorType,
      hours ? parseInt(hours) : 24,
      includeEvents === 'true',
    );
  }
}