import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import * as express from 'express';
import { AppModule } from './app.module';
import { buildAppLogger } from './common/app-logger';
import type { AppConfig } from './config/configuration';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  const configService = app.get(ConfigService<AppConfig, true>);
  const logLevel = configService.get('logLevel', { infer: true });
  const port = configService.get('port', { infer: true });

  app.useLogger(buildAppLogger(logLevel));
  app.enableCors();
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  await app.listen(port);
  new Logger('Bootstrap').log(`Excubia server running on port ${port}`);
}
bootstrap();
