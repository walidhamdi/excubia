import { Controller, Get, Post, Put, Delete, Body, Param, Query } from '@nestjs/common';
import { KnowledgeService } from './knowledge.service';

@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly knowledgeService: KnowledgeService) {}

  @Get()
  findAll(
    @Query('machineType') machineType?: string,
    @Query('errorCode') errorCode?: string,
    @Query('brand') brand?: string,
  ) {
    return this.knowledgeService.findAll({ machineType, errorCode, brand });
  }

  @Get('machines')
  getMachines() {
    return this.knowledgeService.getDistinctMachines();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.knowledgeService.findOne(id);
  }

  @Get(':id/interventions')
  getInterventions(@Param('id') id: string) {
    return this.knowledgeService.getInterventions(id);
  }

  @Post()
  create(@Body() data: any) {
    return this.knowledgeService.create(data);
  }

  @Post(':id/solutions')
  addSolution(@Param('id') id: string, @Body() body: { solution: string }) {
    return this.knowledgeService.addSolution(id, body.solution);
  }

  @Delete(':id/solutions/:index')
  removeSolution(@Param('id') id: string, @Param('index') index: string) {
    return this.knowledgeService.removeSolution(id, parseInt(index));
  }

  @Post(':id/validate')
  validate(@Param('id') id: string, @Body() body: { validatedBy: string }) {
    return this.knowledgeService.validate(id, body.validatedBy);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() data: any) {
    return this.knowledgeService.update(id, data);
  }

  @Delete(':id')
  delete(@Param('id') id: string) {
    return this.knowledgeService.delete(id);
  }
}