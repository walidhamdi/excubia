import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthAuditService } from './auth-audit.service';
import { TokenService } from './token.service';
import { LoginAttemptRegistry } from './login-attempt.registry';
import { PrincipalService } from './principal.service';
import type { AppConfig } from '../config/configuration';

/**
 * `@Global()` : `LoginAttemptRegistry` est un registre EN MEMOIRE, donc son
 * unicite EST sa correction. Deux instances, ce sont deux compteurs qui
 * ignorent chacun la moitie des echecs — et un verrou qui ne se declenche
 * jamais. Meme raison que pour `LivenessModule` et `DetectedDevicesModule`.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        secret: configService.get('jwt.secret', { infer: true }),
        // Aucune `signOptions` ici : elles sont passees a CHAQUE signature
        // depuis `jwt-options.ts`, avec algorithme, emetteur et audience. Un
        // defaut de module serait silencieusement ecrase par les options
        // d'appel, ce qui laisserait deux endroits ou lire la verite.
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthAuditService, TokenService, LoginAttemptRegistry, PrincipalService],
  // JwtModule is re-exported so AppModule can resolve JwtService when it
  // registers JwtAuthGuard as a global APP_GUARD.
  exports: [
    AuthService,
    AuthAuditService,
    TokenService,
    LoginAttemptRegistry,
    PrincipalService,
    JwtModule,
  ],
})
export class AuthModule {}
