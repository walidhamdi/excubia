import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // CORS ouvert : outil local, l'UI Angular tourne sur un autre port.
  app.enableCors();
  const port = Number(process.env.PORT ?? 3100);
  await app.listen(port);
  new Logger('Bootstrap').log(`Simulateur de Jetson sur le port ${port}`);
}
void bootstrap();
