import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { EventsService } from './events.service';

@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post()
  create(@Body() data: {
    machineId: string;
    sensorType: string;
    state: string;
    priority?: number;
    imageUrl?: string;
    data: any;
  }) {
    return this.eventsService.create(data);
  }

  @Get()
  findAll(
    @Query('machineId') machineId?: string,
    @Query('sensorType') sensorType?: string,
    @Query('state') state?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    return this.eventsService.findAll({
      machineId,
      sensorType,
      state,
      from,
      to,
      limit: limit ? parseInt(limit) : undefined,
    });
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.eventsService.findOne(id);
  }

  @Get('machine/:machineId/latest')
  getLatest(@Param('machineId') machineId: string) {
    return this.eventsService.getLatestByMachine(machineId);
  }

  @Get('machine/:machineId/sensor/:sensorType')
  getBySensor(
    @Param('machineId') machineId: string,
    @Param('sensorType') sensorType: string,
  ) {
    return this.eventsService.getLatestBySensor(machineId, sensorType);
  }

  @Get('machine/:machineId/sensor/:sensorType/stats')
  getStats(
    @Param('machineId') machineId: string,
    @Param('sensorType') sensorType: string,
    @Query('hours') hours?: string,
  ) {
    return this.eventsService.getStats(machineId, sensorType, hours ? parseInt(hours) : 24);
  }
}