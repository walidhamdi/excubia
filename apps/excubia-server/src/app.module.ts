import { AuthModule } from './auth/auth.module';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule } from '@nestjs/config';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import helmet from 'helmet';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { MachinesModule } from './machines/machines.module';
import { CompaniesModule } from './companies/companies.module';
import { ZonesModule } from './zones/zones.module';
import { EventsModule } from './events/events.module';
import { RepairOrdersModule } from './repair-orders/repair-orders.module';
import { EscalationModule } from './escalation/escalation.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { PrismaModule } from './prisma/prisma.module';
import { MqttGatewayModule } from './mqtt-gateway/mqtt-gateway.module';
import { UsersModule } from './users/users.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { UploadModule } from './upload/upload.module';
import { WakeModule } from './wake/wake.module';
import { DetectedDevicesModule } from './jetsons/detected-devices.module';
import { LivenessModule } from './common/liveness.module';
import { JetsonsModule } from './jetsons/jetsons.module';
import { SkillsModule } from './skills/skills.module';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { PermissionsGuard } from './rbac/permissions.guard';
import { RbacModule } from './rbac/rbac.module';
import { ValidationModule } from './validation/validation.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { TenantContextInterceptor } from './common/tenant-context.interceptor';
import { loadAppConfig } from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { MachineStateModule } from './machine-state/machine-state.module';
import { StopReasonModule } from './stop-reason/stop-reason.module';
import { DowntimeModule } from './downtime/downtime.module';
import { MlMetricsModule } from './ml-metrics/ml-metrics.module';
import { REDIS_CLIENT, RedisModule, type RedisClient } from './redis/redis.module';
import { ResilientThrottlerStorage } from './redis/resilient-throttler.storage';
import { CacheModule } from './cache/cache.module';
import { QueueModule } from './queue/queue.module';

@Module({
  imports: [
    LivenessModule,
    DetectedDevicesModule,
    ConfigModule.forRoot({
      isGlobal: true,
      load: [loadAppConfig],
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false },
    }),
    ScheduleModule.forRoot(),
    // Redis optionnel (REDIS_URL) : sans lui, cache et compteurs restent en
    // memoire, par processus. Avec lui, les replicas les partagent.
    RedisModule,
    CacheModule,
    // Files BullMQ, optionnelles (QUEUE_REDIS_URL) : sans elles, chaque
    // travail s'execute en ligne, comme avant.
    QueueModule,
    // Plafond de debit GLOBAL, partage via Redis quand il est configure.
    //
    // Deux compartiments nommes, parce qu'ils ne protegent pas la meme chose :
    //   - `default` borne l'API metier. 300/min laisse largement passer un
    //     dashboard qui rafraichit plusieurs listes, et arrete l'aspiration.
    //   - `auth` est resserre sur les routes d'identification, par `@Throttle`
    //     au niveau des handlers (voir `auth.controller.ts` pour le chiffre et
    //     sa justification : le compteur porte sur l'IP, et une usine sort par
    //     une seule adresse publique).
    //
    // Ce plafond ne remplace pas le verrouillage progressif : il borne le
    // DEBIT, la ou le verrou vise UNE cible. Une pulverisation (un essai sur
    // mille comptes) ne declenche aucun verrou par compte — seul le plafond
    // l'arrete.
    //
    // Stocke dans Redis s'il est configure : en memoire, chaque replica
    // compterait seul et le plafond reel serait multiplie par leur nombre.
    ThrottlerModule.forRootAsync({
      inject: [REDIS_CLIENT],
      useFactory: (redis: RedisClient) => ({
        throttlers: [
          { name: 'default', ttl: 60_000, limit: 300 },
          // `@nestjs/throttler` v6 applique CHAQUE compartiment nomme a CHAQUE
          // route. Pose a 60, `auth` bornait donc toute l'API a 60/min, pas
          // seulement l'identification. Il est inerte par defaut (= `default`)
          // et ne se resserre que la ou un `@Throttle({ auth })` le demande.
          { name: 'auth', ttl: 60_000, limit: 300 },
        ],
        storage: new ResilientThrottlerStorage(redis),
      }),
    }),
    PrismaModule,
    CompaniesModule,
    ZonesModule,
    MachinesModule,
    EventsModule,
    RepairOrdersModule,
    EscalationModule,
    AnalyticsModule,
    MqttGatewayModule,
    UsersModule,
    KnowledgeModule,
    AuthModule,
    UploadModule,
    WakeModule,
    JetsonsModule,
    SkillsModule,
    RbacModule,
    ValidationModule,
    // Histoire des etats machine : combien de temps arretee, et pourquoi.
    // `MachineStateModule` enregistre les periodes ; `StopReasonModule` porte
    // le cron qui demande le motif des arrets inexpliques — le declencheur qui
    // manquait a `ValidationKind.STOP_REASON`, construit et inerte jusqu'ici.
    MachineStateModule,
    StopReasonModule,
    DowntimeModule,
    MlMetricsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Order matters: authentication populates request.user, authorization then
    // reads it. Registered globally so the API is fail-closed by default — a
    // new controller is protected the moment it is added, with no opt-in step
    // to forget.
    //
    // Le plafond de debit passe AVANT l'authentification : une salve de
    // requetes non authentifiees doit etre arretee sans couter une
    // verification de jeton ni un acces base.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Autorisation PAR PERMISSION. `RolesGuard` est retire : plus aucune route
    // ne raisonne par nom de role. Un nom de role est une categorie de
    // personnes, une permission est une action — la premiere ne se compose pas.
    { provide: APP_GUARD, useClass: PermissionsGuard },
    // Runs after the guards, so request.user exists: opens the tenant scope
    // that TenantPrisma reads on every query.
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
    // Les filtres s'appliquent du DERNIER au premier : le filtre attrape-tout
    // est declare en premier pour s'executer en dernier, laissant le filtre
    // Prisma traiter ce qu'il connait.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // A write scoped away by TenantPrisma raises P2025; without this it would
    // surface as a 500 instead of the 404 the caller should see.
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  /**
   * En-tetes de securite, poses ICI et non dans `bootstrap()`.
   *
   * `contentSecurityPolicy` est desactive : c'est une API JSON, elle ne sert
   * aucune page — une CSP n'y protegerait rien et casserait les explorateurs
   * d'API. `crossOriginResourcePolicy` est relache pour que le dashboard,
   * servi depuis une autre origine, puisse lire les reponses.
   *
   * Dans `main.ts`, ce middleware n'aurait couvert que le demarrage nominal :
   * tout autre montage de l'application (les tests e2e, notamment) aurait
   * tourne sans aucun en-tete, et le test correspondant serait passe au vert
   * en ne verifiant rien.
   */
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(
        helmet({
          contentSecurityPolicy: false,
          crossOriginResourcePolicy: { policy: 'cross-origin' },
        }),
      )
      .forRoutes('*');
  }
}
