import { Global, Module } from '@nestjs/common';
import { QueueService } from './queue.service';

/** `@Global()` : une seule connexion et un seul jeu de workers par processus. */
@Global()
@Module({
  providers: [QueueService],
  exports: [QueueService],
})
export class QueueModule {}
