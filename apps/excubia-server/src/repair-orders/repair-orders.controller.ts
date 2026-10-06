import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { RepairOrdersService } from './repair-orders.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { assignRepairOrderSchema, createRepairOrderSchema, resolveRepairOrderSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';
import { parseListOptions } from './list-options';


@Controller('repair-orders')
export class RepairOrdersController {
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
    // `user` / `companyId` sont desormais transmis : sans eux, un SUPER_ADMIN
    // pouvait deplier une machine hors de la societe selectionnee (le chemin
    // `machineId` ne reposait que sur TenantPrisma, qui ne le borne pas).
    if (machineId) return this.repairOrdersService.findByMachine(machineId, user, companyId, options);
    return this.repairOrdersService.findAll(user, companyId, options);
  }

  /**
   * Vue GROUPEE PAR MACHINE — une ligne par machine, avec ses agregats.
   *
   * DECLAREE AVANT `@Get(':id')`, et ce n'est pas un detail de style : Nest
   * resout dans l'ordre de declaration, donc placee apres, `/grouped` serait
   * capturee par `:id` et traitee comme un identifiant d'ordre.
   *
   * ADDITIVE : `GET /repair-orders` et la vue plate ne changent pas. Cette
   * route AGREGE et ne fusionne rien — chaque episode garde sa ligne. La
   * reponse porte `totalOrders` pour que la reconciliation avec la vue plate
   * soit verifiable a chaque appel.
   */
  @RequirePermission('ticket:read')
  @Get('grouped')
  findGrouped(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('priority') priority?: string,
    @Query('search') search?: string,
    @Query('companyId') companyId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.repairOrdersService.findGrouped(
      user,
      {
        status,
        priority,
        search,
        // Bornes appliquees ici : une pagination arrive de la barre d'adresse,
        // donc `pageSize=100000` est une requete legitime a refuser plutot
        // qu'a servir.
        page: Math.max(0, Number.parseInt(page ?? '0', 10) || 0),
        pageSize: Math.min(100, Math.max(1, Number.parseInt(pageSize ?? '25', 10) || 25)),
      },
      companyId,
    );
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

  /**
   * Prendre la responsabilite. `ticket:update`, et non `ticket:assign` :
   * accepter n'est pas affecter quelqu'un d'autre, c'est se designer soi-meme.
   * Tout technicien prevenu par l'escalade doit pouvoir le faire.
   */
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
