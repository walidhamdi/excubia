import { Global, Module } from '@nestjs/common';
import { CacheService } from './cache.service';
import { IngestTargetCache } from './ingest-target-cache.service';

/** `@Global()` : un seul repli en memoire, sinon deux modules ne s'invalideraient pas. */
@Global()
@Module({
  providers: [CacheService, IngestTargetCache],
  exports: [CacheService, IngestTargetCache],
})
export class CacheModule {}
