import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { RepairOrdersService } from './repair-orders.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { assignRepairOrderSchema, createRepairOrderSchema, resolveRepairOrderSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';
import { parseListOptions } from './list-options';

/**
 * Backward-compatible alias for the historical /tickets/* surface. Every
 * endpoint delegates to the same RepairOrdersService method the canonical
 * RepairOrdersController calls. Behavior, request shapes and response shapes
 * are byte-identical to the pre-Phase-2 /tickets/* surface.
 *
 * Phased removal: once dashboard + mobile clients have switched to
 * /repair-orders/* and observability confirms zero hits on /tickets/* for one
 * release, this controller can be deleted in a follow-up PR.
 */
@Controller('tickets')
export class LegacyTicketsController {
  constructor(private readonly repairOrdersService: RepairOrdersService) {}

  /**
   * `companyId` n'a d'effet que pour un SUPER_ADMIN — c'est le selecteur de
   * societe du dashboard. Les autres roles sont deja bornes par TenantPrisma,
   * et une valeur etrangere y est refusee (403) plutot qu'ignoree.
   */
  @RequirePermission('ticket:read')
  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('machineId') machineId?: string,
    @Query('companyId') companyId?: string,
    @Query('errorCode') errorCode?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const options = parseListOptions({ errorCode, limit, offset });
    if (status) return this.repairOrdersService.findByStatus(status as any, user, companyId, options);
    // `user` / `companyId` transmis ici aussi, comme sur `/repair-orders` :
    // sans eux, un SUPER_ADMIN lisait une machine hors de la societe choisie.
    if (machineId) return this.repairOrdersService.findByMachine(machineId, user, companyId, options);
    return this.repairOrdersService.findAll(user, companyId, options);
  }

  @RequirePermission('ticket:read')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.repairOrdersService.findOne(id);
  }

  @RequirePermission('ticket:create')
  @Post()
  create(@ValidatedBody(createRepairOrderSchema) data: { machineId: string; priority?: any; description?: string; errorCode?: string }) {
    return this.repairOrdersService.create(data);
  }

  @RequirePermission('ticket:assign')
  @Put(':id/assign')
  assign(@Param('id') id: string, @ValidatedBody(assignRepairOrderSchema) data: { userId: string }) {
    return this.repairOrdersService.assign(id, data.userId);
  }

  @RequirePermission('ticket:update')
  @Post(':id/accept')
  accept(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.repairOrdersService.accept(id, user);
  }

  /** « Je ne peux pas intervenir » : un technicien d'astreinte se retire de l'alerte. */
  @RequirePermission('ticket:update')
  @Post(':id/decline')
  decline(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.repairOrdersService.decline(id, user);
  }

  @RequirePermission('ticket:update')
  @Put(':id/start')
  start(@Param('id') id: string) {
    return this.repairOrdersService.start(id);
  }

  @RequirePermission('ticket:update')
  @Put(':id/resolve')
  resolve(@Param('id') id: string, @CurrentUser() user: AuthUser, @ValidatedBody(resolveRepairOrderSchema) data: {
    // Contrat structure (v2) — voir `common/vocabularies.ts`.
    decision?: any;
    falseAlarmReason?: any;
    actionTaken?: any;
    faultType?: any;
    component?: any;
    rootCause?: any;
    comment?: string;
    // Forme heritee (v1), acceptee le temps que le mobile bascule.
    report?: string;
    feedbackType?: any;
    feedbackSubcategory?: string;
    feedbackComment?: string;
    photos?: string[];
    audioUrl?: string;
  }) {
    return this.repairOrdersService.resolve(id, user, data);
  }

  @RequirePermission('ticket:read')
  @Get('feedback/stats')
  getFeedbackStats(
    @CurrentUser() user: AuthUser,
    @Query('machineId') machineId?: string,
    @Query('companyId') companyId?: string,
  ) {
    return this.repairOrdersService.getFeedbackStats(machineId, user, companyId);
  }

  @RequirePermission('ticket:close')
  @Put(':id/close')
  close(@Param('id') id: string) {
    return this.repairOrdersService.close(id);
  }
}
