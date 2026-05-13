import { Controller, Get, Post, Put, Delete, Param, Body, Query } from '@nestjs/common';
import { TicketsService } from './tickets.service';


@Controller('tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Get()
  findAll(@Query('status') status?: string, @Query('machineId') machineId?: string) {
    if (status) return this.ticketsService.findByStatus(status as any);
    if (machineId) return this.ticketsService.findByMachine(machineId);
    return this.ticketsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ticketsService.findOne(id);
  }

  @Post()
  create(@Body() data: { machineId: string; priority?: any; description?: string; errorCode?: string }) {
    return this.ticketsService.create(data);
  }

  @Put(':id/assign')
  assign(@Param('id') id: string, @Body() data: { userId: string }) {
    return this.ticketsService.assign(id, data.userId);
  }

  @Put(':id/start')
  start(@Param('id') id: string) {
    return this.ticketsService.start(id);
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
    return this.ticketsService.resolve(id, data);
  }

  @Get('feedback/stats')
  getFeedbackStats(@Query('machineId') machineId?: string) {
    return this.ticketsService.getFeedbackStats(machineId);
  }

  @Put(':id/close')
  close(@Param('id') id: string) {
    return this.ticketsService.close(id);
  }
   @Delete(':id')
  delete(@Param('id') id: string) {
    return this.ticketsService.delete(id);
  }
}