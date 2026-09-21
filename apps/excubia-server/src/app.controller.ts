import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { Public } from './auth/public.decorator';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  // Health check — must stay reachable without a token (probes, compose
  // healthchecks, and the Jetson's "server reachable?" indicator).
  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
