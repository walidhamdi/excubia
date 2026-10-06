import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { EscalationService, type RuleInput, type RuleLevelInput } from './escalation.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { addLevelSchema, createRuleSchema, plannedStopSchema, reinforcementSchema, respondReinforcementSchema, updateLevelSchema, updateRuleSchema, verifyResolutionSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';
import { EscalationCoverageService } from './escalation-coverage.service';
import { EscalationLadderService } from './escalation-ladder.service';
import { NoPermissionRequired } from '../rbac/permissions.guard';

@Controller('escalation')
export class EscalationController {
  constructor(
    private readonly escalationService: EscalationService,
    private readonly coverageService: EscalationCoverageService,
    private readonly ladder: EscalationLadderService,
  ) {}

  // --- Echelle d'un ordre (mobile controleur, panneau du dashboard) ---
  //
  // Sans permission de catalogue, deliberement : ces routes servent a ceux
  // que l'echelle ALERTE, quel que soit leur role. Le service verifie la
  // societe, et qu'on figure bien sur l'echelle de la machine.
  @NoPermissionRequired("destinataires de l'echelle : verifie par le service")
  @Get('tickets/mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.ladder.mine(user);
  }

  /** Mes alertes sans reponse : le mobile les refait sonner a la reconnexion. */
  @NoPermissionRequired("ne lit que les alertes envoyees a l'appelant")
  @Get('tickets/pending')
  pending(@CurrentUser() user: AuthUser) {
    return this.ladder.pendingAlerts(user);
  }

  @NoPermissionRequired("destinataires de l'echelle : verifie par le service")
  @Get('tickets/:id/status')
  status(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.ladder.status(id, user);
  }

  @NoPermissionRequired("destinataires de l'echelle : verifie par le service")
  @Post('tickets/:id/ack')
  acknowledge(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.ladder.acknowledge(id, user);
  }

  @NoPermissionRequired("destinataires de l'echelle : verifie par le service")
  @Post('tickets/:id/relaunch')
  relaunch(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.ladder.relaunch(id, user);
  }

  // --- Règles ---
  @RequirePermission('escalation:manage')
  @Post('rules')
  createRule(
    @ValidatedBody(createRuleSchema) data: RuleInput & { name: string; companyId?: string; levels?: RuleLevelInput[] },
    @CurrentUser() user: AuthUser,
  ) {
    return this.escalationService.createRule(data, user);
  }

  /**
   * Couverture d'escalade du parc — quelles machines n'ont pas de politique.
   *
   * Alimente l'encart des Reglages. Existe parce qu'une machine sans regle
   * cessera bientot de produire des ordres, donc des etiquettes, sans que rien
   * ne le dise.
   */
  @RequirePermission('escalation:read')
  @Get('coverage')
  coverage(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.coverageService.report(user, companyId);
  }

  @RequirePermission('escalation:read')
  @Get('rules')
  getRules(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.escalationService.getRules(user, companyId);
  }

  // --- Niveaux ---
  @RequirePermission('escalation:manage')
  @Post('levels')
  addLevel(@ValidatedBody(addLevelSchema) data: any) {
    return this.escalationService.addLevel(data);
  }

  // --- Déclencher escalade ---
  @RequirePermission('escalation:trigger')
  @Post('trigger/:ticketId/:level')
  trigger(@Param('ticketId') ticketId: string, @Param('level') level: string) {
    return this.escalationService.triggerEscalation(ticketId, parseInt(level));
  }

  // --- Renfort ---
  @RequirePermission('reinforcement:request')
  @Post('reinforcement')
  requestReinforcement(@ValidatedBody(reinforcementSchema) data: any) {
    return this.escalationService.requestReinforcement(data);
  }

  @RequirePermission('reinforcement:respond')
  @Put('reinforcement/:id/respond')
  respondReinforcement(@Param('id') id: string, @ValidatedBody(respondReinforcementSchema) data: { accept: boolean }) {
    return this.escalationService.respondReinforcement(id, data.accept);
  }

  @RequirePermission('escalation:read')
  @Get('reinforcement/ticket/:ticketId')
  getReinforcementsByTicket(@Param('ticketId') ticketId: string) {
    return this.escalationService.getReinforcementsByTicket(ticketId);
  }

  // --- Vérification post-résolution ---
  @RequirePermission('ticket:verify')
  @Post('verify/:ticketId')
  async verify(@Param('ticketId') ticketId: string, @ValidatedBody(verifyResolutionSchema) data: any) {
    const result = await this.escalationService.verifyResolution(ticketId, data);
    // Rouvert : la panne est toujours la, l'echelle repart du niveau 1.
    if (!result.passed) await this.ladder.start(ticketId);
    return result;
  }

  // --- Arrêts planifiés ---
  // `createdBy` vient du JETON, pas du corps. Sans cela cette route ne pouvait
  // JAMAIS reussir : Prisma exige `createdBy`, le schema Joi ne le declare pas,
  // et `unknown(false)` interdit a l'appelant de le fournir. Un 500 a chaque
  // appel, depuis toujours. L'autre chemin de creation
  // (`POST /machines/:id/planned-stops`) fonctionnait parce qu'il le posait
  // deja lui-meme.
  @RequirePermission('plannedstop:create')
  @Post('planned-stops')
  createPlannedStop(
    @ValidatedBody(plannedStopSchema) data: any,
    @CurrentUser() user: AuthUser,
  ) {
    return this.escalationService.createPlannedStop({ ...data, createdBy: user.id });
  }

  @RequirePermission('plannedstop:read')
  @Get('planned-stops')
  getPlannedStops(@Query('machineId') machineId?: string) {
    return this.escalationService.getPlannedStops(machineId);
  }
  @RequirePermission('plannedstop:delete')
  @Delete('planned-stops/:id')
  deletePlannedStop(@Param('id') id: string) {
    return this.escalationService.deletePlannedStop(id);
  }
  @RequirePermission('escalation:manage')
  @Put('rules/:id')
  updateRule(@Param('id') id: string, @ValidatedBody(updateRuleSchema) data: RuleInput & { levels?: RuleLevelInput[] }) {
    return this.escalationService.updateRule(id, data);
  }
  @RequirePermission('escalation:manage')
  @Delete('rules/:id')
  deleteRule(@Param('id') id: string) {
    return this.escalationService.deleteRule(id);
  }
  @RequirePermission('escalation:manage')
  @Put('levels/:id')
  updateLevel(@Param('id') id: string, @ValidatedBody(updateLevelSchema) data: any) {
    return this.escalationService.updateLevel(id, data);
  }
  @RequirePermission('escalation:manage')
  @Delete('levels/:id')
  deleteLevel(@Param('id') id: string) {
    return this.escalationService.deleteLevel(id);
  }

  // --- Historique ---
  @RequirePermission('escalation:read')
  @Get('history/:ticketId')
  getHistory(@Param('ticketId') ticketId: string) {
    return this.escalationService.getEscalationHistory(ticketId);
  }
}