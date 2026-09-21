import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  /**
   * TENANT_PRISMA est `this.$extends(...)` : un proxy qui expose encore
   * `onModuleInit` / `onModuleDestroy`. Nest le voit donc comme un provider a
   * cycle de vie et rappelle les hooks une seconde fois sur la MEME connexion —
   * d'ou un second `$connect()` au demarrage et, plus genant, un
   * `$disconnect()` premature a l'arret pendant que l'autre reference est encore
   * utilisee. Ce garde-fou rend les hooks idempotents.
   */
  private connected = false;

  async onModuleInit() {
    if (this.connected) return;
    this.connected = true;
    await this.$connect();
    this.logger.log('Database connected');
  }

  async onModuleDestroy() {
    if (!this.connected) return;
    this.connected = false;
    await this.$disconnect();
  }
}
