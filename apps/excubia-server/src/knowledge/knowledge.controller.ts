import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { KnowledgeService } from './knowledge.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth-user';
import { ValidatedBody } from '../common/validation.pipe';
import { addSolutionSchema, createKnowledgeSchema, updateKnowledgeSchema, validateKnowledgeSchema } from '../common/schemas';
import { RequirePermission } from '../rbac/permissions.guard';

@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly knowledgeService: KnowledgeService) {}

  @RequirePermission('knowledge:read')
  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query('machineType') machineType?: string,
    @Query('errorCode') errorCode?: string,
    @Query('brand') brand?: string,
    @Query('companyId') companyId?: string,
  ) {
    return this.knowledgeService.findAll({ machineType, errorCode, brand }, user, companyId);
  }

  @RequirePermission('knowledge:read')
  @Get('machines')
  getMachines(@CurrentUser() user: AuthUser, @Query('companyId') companyId?: string) {
    return this.knowledgeService.getDistinctMachines(user, companyId);
  }

  @RequirePermission('knowledge:read')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.knowledgeService.findOne(id);
  }

  @RequirePermission('knowledge:read')
  @Get(':id/interventions')
  getInterventions(@Param('id') id: string) {
    return this.knowledgeService.getInterventions(id);
  }

  @RequirePermission('knowledge:create')
  @Post()
  create(@ValidatedBody(createKnowledgeSchema) data: any) {
    return this.knowledgeService.create(data);
  }

  @RequirePermission('knowledge:update')
  @Post(':id/solutions')
  addSolution(@Param('id') id: string, @ValidatedBody(addSolutionSchema) body: { solution: string }) {
    return this.knowledgeService.addSolution(id, body.solution);
  }

  @RequirePermission('knowledge:update')
  @Delete(':id/solutions/:index')
  removeSolution(@Param('id') id: string, @Param('index') index: string) {
    return this.knowledgeService.removeSolution(id, parseInt(index));
  }

  @RequirePermission('knowledge:validate')
  @Post(':id/validate')
  validate(@Param('id') id: string, @ValidatedBody(validateKnowledgeSchema) body: { validatedBy: string }) {
    return this.knowledgeService.validate(id, body.validatedBy);
  }

  @RequirePermission('knowledge:update')
  @Put(':id')
  update(@Param('id') id: string, @ValidatedBody(updateKnowledgeSchema) data: any) {
    return this.knowledgeService.update(id, data);
  }

  @RequirePermission('knowledge:delete')
  @Delete(':id')
  delete(@Param('id') id: string) {
    return this.knowledgeService.delete(id);
  }
}