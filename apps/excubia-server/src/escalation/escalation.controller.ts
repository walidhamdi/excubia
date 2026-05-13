import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { EscalationService } from './escalation.service';

@Controller('escalation')
export class EscalationController {
  constructor(private readonly escalationService: EscalationService) {}

  // --- Règles ---
  @Post('rules')
  createRule(@Body() data: any) {
    return this.escalationService.createRule(data);
  }

  @Get('rules')
  getRules() {
    return this.escalationService.getRules();
  }

  // --- Niveaux ---
  @Post('levels')
  addLevel(@Body() data: any) {
    return this.escalationService.addLevel(data);
  }

  // --- Déclencher escalade ---
  @Post('trigger/:ticketId/:level')
  trigger(@Param('ticketId') ticketId: string, @Param('level') level: string) {
    return this.escalationService.triggerEscalation(ticketId, parseInt(level));
  }

  // --- Downtime ---
  @Get('downtime/:ticketId')
  checkDowntime(@Param('ticketId') ticketId: string) {
    return this.escalationService.checkDowntime(ticketId);
  }

  // --- Renfort ---
  @Post('reinforcement')
  requestReinforcement(@Body() data: any) {
    return this.escalationService.requestReinforcement(data);
  }

  @Put('reinforcement/:id/respond')
  respondReinforcement(@Param('id') id: string, @Body() data: { accept: boolean }) {
    return this.escalationService.respondReinforcement(id, data.accept);
  }

  @Get('reinforcement/ticket/:ticketId')
  getReinforcementsByTicket(@Param('ticketId') ticketId: string) {
    return this.escalationService.getReinforcementsByTicket(ticketId);
  }

  // --- Vérification post-résolution ---
  @Post('verify/:ticketId')
  verify(@Param('ticketId') ticketId: string, @Body() data: any) {
    return this.escalationService.verifyResolution(ticketId, data);
  }

  // --- Arrêts planifiés ---
  @Post('planned-stops')
  createPlannedStop(@Body() data: any) {
    return this.escalationService.createPlannedStop(data);
  }

  @Get('planned-stops')
  getPlannedStops(@Query('machineId') machineId?: string) {
    return this.escalationService.getPlannedStops(machineId);
  }
  @Delete('planned-stops/:id')
  deletePlannedStop(@Param('id') id: string) {
    return this.escalationService.deletePlannedStop(id);
  }
  @Put('rules/:id')
  updateRule(@Param('id') id: string, @Body() data: any) {
    return this.escalationService.updateRule(id, data);
  }
  @Delete('rules/:id')
  deleteRule(@Param('id') id: string) {
    return this.escalationService.deleteRule(id);
  }
  @Put('levels/:id')
  updateLevel(@Param('id') id: string, @Body() data: any) {
    return this.escalationService.updateLevel(id, data);
  }
  @Delete('levels/:id')
  deleteLevel(@Param('id') id: string) {
    return this.escalationService.deleteLevel(id);
  }

  // --- Historique ---
  @Get('history/:ticketId')
  getHistory(@Param('ticketId') ticketId: string) {
    return this.escalationService.getEscalationHistory(ticketId);
  }
}