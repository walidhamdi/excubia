import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { RepairOrdersService } from './repair-orders.service';


@Controller('repair-orders')
export class RepairOrdersController {
  constructor(private readonly repairOrdersService: RepairOrdersService) {}

  @Get()
  findAll(@Query('status') status?: string, @Query('machineId') machineId?: string) {
    if (status) return this.repairOrdersService.findByStatus(status as any);
    if (machineId) return this.repairOrdersService.findByMachine(machineId);
    return this.repairOrdersService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.repairOrdersService.findOne(id);
  }

  @Post()
  create(@Body() data: { machineId: string; priority?: any; description?: string; errorCode?: string }) {
    return this.repairOrdersService.create(data);
  }

  @Put(':id/assign')
  assign(@Param('id') id: string, @Body() data: { userId: string }) {
    return this.repairOrdersService.assign(id, data.userId);
  }

  @Put(':id/start')
  start(@Param('id') id: string) {
    return this.repairOrdersService.start(id);
  }

  @Put(':id/resolve')
  resolve(@Param('id') id: string, @Body() data: {
    report: string;
    photos?: string[];
    audioUrl?: string;
    feedbackType?: 'TRUE_POSITIVE' | 'FALSE_POSITIVE_SENSOR' | 'FALSE_POSITIVE_STOP' | 'FALSE_POSITIVE_ENV' | 'FALSE_POSITIVE_OTHER' | 'PREVENTIVE';
    feedbackSubcategory?: string;
    feedbackComment?: string;
    feedbackBy?: string;
  }) {
    return this.repairOrdersService.resolve(id, data);
  }

  @Get('feedback/stats')
  getFeedbackStats(@Query('machineId') machineId?: string) {
    return this.repairOrdersService.getFeedbackStats(machineId);
  }

  @Put(':id/close')
  close(@Param('id') id: string) {
    return this.repairOrdersService.close(id);
  }
   @Delete(':id')
  delete(@Param('id') id: string) {
    return this.repairOrdersService.delete(id);
  }
}
