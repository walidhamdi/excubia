import { Controller, Get, Post, Put, Delete, Body, Param } from '@nestjs/common';
import { MachinesService } from './machines.service';

@Controller('machines')
export class MachinesController {
  constructor(private readonly machinesService: MachinesService) {}

  @Get()
  findAll() {
    return this.machinesService.findAll();
  }

  @Get('heartbeats')
  getAllHeartbeats() {
    return this.machinesService.getAllHeartbeats();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.machinesService.findOne(id);
  }

  @Get(':id/heartbeat')
  getHeartbeat(@Param('id') id: string) {
    return this.machinesService.getHeartbeat(id);
  }

  @Post()
  create(@Body() data: { name: string; type: string; brand: string; zone: string; line?: string }) {
    return this.machinesService.create(data);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() data: any) {
    return this.machinesService.update(id, data);
  }

  @Delete(':id')
  delete(@Param('id') id: string) {
    return this.machinesService.delete(id);
  }

  @Post('register')
  register(@Body() data: any) {
    return this.machinesService.register(data);
  }
  
  @Post(':id/learning-mode')
  setLearningMode(@Param('id') id: string, @Body() data: { mode: 'SHADOW' | 'VALIDATION' | 'ACTIVE'; durationDays?: number }) {
    return this.machinesService.setLearningMode(id, data.mode, data.durationDays);
  }

  @Post(':id/sleep')
  setSleepMode(
    @Param('id') id: string,
    @Body() data: {
      sleep: boolean;
      reason?: string;
      durationMinutes?: number;
      autoWake?: boolean;
      source?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE';
      userId?: string;
    },
  ) {
    return this.machinesService.setSleepMode(
      id,
      data.sleep,
      data.reason,
      data.durationMinutes,
      data.autoWake,
      data.source,
      data.userId,
    );
  }

  @Post(':id/wake')
  wake(
    @Param('id') id: string,
    @Body() data: {
      method: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE';
      userId?: string;
    },
  ) {
    return this.machinesService.wake(id, data.method, data.userId);
  }

  @Post(':id/wake-extend')
  wakeExtend(
    @Param('id') id: string,
    @Body() data: { additionalMinutes: number; userId?: string },
  ) {
    return this.machinesService.wakeExtend(id, data.additionalMinutes, data.userId);
  }

  @Get(':id/sleep-history')
  getSleepHistory(@Param('id') id: string) {
    return this.machinesService.getSleepHistory(id);
  }

  @Get(':id/learning-status')
  getLearningStatus(@Param('id') id: string) {
    return this.machinesService.getLearningStatus(id);
  }
}