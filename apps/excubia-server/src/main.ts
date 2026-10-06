import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import * as express from 'express';
import { AppModule } from './app.module';
import { buildAppLogger } from './common/app-logger';
import { assertEveryRouteMapped } from './rbac/route-coverage';
import type { AppConfig } from './config/configuration';
import { RedisIoAdapter } from './redis/redis-io.adapter';
import { REDIS_CLIENT, type RedisClient } from './redis/redis.tokens';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  const configService = app.get(ConfigService<AppConfig, true>);
  const logLevel = configService.get('logLevel', { infer: true });
  const port = configService.get('port', { infer: true });
  const corsOrigins = configService.get('cors.origins', { infer: true });
  const nodeEnv = configService.get('nodeEnv', { infer: true });

  app.useLogger(buildAppLogger(logLevel));
  const logger = new Logger('Bootstrap');

  // helmet n'est PAS pose ici : il est enregistre par AppModule (voir
  // `configure()`). Un middleware de securite branche dans `bootstrap()` n'est
  // applique que par CE chemin de demarrage — les tests, qui construisent
  // l'application via `Test.createTestingModule`, tournaient donc sans aucun
  // en-tete de securite, et l'auraient prouve par un test vert. C'est le test
  // e2e de ce lot qui l'a revele.

  // CORS en LISTE BLANCHE.
  //
  // `app.enableCors()` sans argument repondait `Access-Control-Allow-Origin: *`
  // : n'importe quelle page ouverte dans le navigateur d'un utilisateur
  // connecte pouvait appeler l'API et LIRE la reponse. Le jeton etant porte
  // par un en-tete (et non par un cookie), le navigateur ne l'ajoutait pas
  // tout seul — mais tout script deja injecte dans une page, lui, le pouvait.
  //
  // EN DEVELOPPEMENT, la liste blanche est completee par toute origine LOCALE.
  //
  // Pourquoi : les serveurs de developpement changent de port sans prevenir —
  // Vite prend 5174 si 5173 est occupe, Expo sert le web sur 8081 (19006 avant
  // le SDK 49), Storybook sur 6006. Chasser ces ports dans un fichier `.env`
  // est un travail sans fin, et il ne protege de RIEN : sur un poste de
  // developpement, l'attaquant hypothetique est deja sur la machine.
  //
  // Le declencheur concret : l'application mobile servie sur `localhost:8081`
  // recevait un preflight sans `Access-Control-Allow-Origin` et ne pouvait plus
  // se connecter. Avant le lot de durcissement, `app.enableCors()` nu laissait
  // tout passer — c'est donc bien une regression introduite par ce lot.
  //
  // EN PRODUCTION, rien de tout cela : exactement la liste, et le serveur
  // refuse de demarrer si elle est vide.
  const isLocalOrigin = (origin: string): boolean =>
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(
      origin,
    );

  if (corsOrigins.length === 0 && nodeEnv === 'production') {
    throw new Error(
      'CORS_ORIGINS est vide en production. Renseignez les origines autorisees ' +
        "(ex. CORS_ORIGINS=https://dashboard.exemple.com), sinon l'API serait " +
        'ouverte a toute page web.',
    );
  }

  app.enableCors({
    // `origin` en fonction plutot qu'en tableau : c'est ce qui permet la regle
    // « liste blanche OU origine locale en developpement ».
    //
    // `!origin` est ACCEPTE : une requete sans en-tete `Origin` ne vient pas
    // d'une page web (application mobile native, curl, sonde de sante). CORS
    // protege le navigateur contre une page tierce ; il n'a rien a dire d'un
    // client qui n'est pas une page.
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (corsOrigins.includes(origin)) return callback(null, true);
      if (nodeEnv !== 'production' && isLocalOrigin(origin)) return callback(null, true);
      // Refus SILENCIEUX cote CORS (pas d'exception) : renvoyer une erreur
      // produirait un 500 la ou le navigateur attend une absence d'en-tete.
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  if (nodeEnv === 'production') {
    logger.log(`CORS restreint a : ${corsOrigins.join(', ')}`);
  } else {
    logger.log(
      `CORS : ${corsOrigins.length ? corsOrigins.join(', ') + ' + ' : ''}` +
        'toute origine locale (developpement uniquement)',
    );
  }

  // 50 Mo : les rapports d'intervention transportent photos et audio en base64.
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Pour que `req.ip` reflete le client reel derriere un proxy — c'est ce que
  // lisent le verrouillage par IP et le journal d'authentification. Passe par
  // l'instance Express sous-jacente : `INestApplication` n'expose pas `set`.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // Le routage n'existe qu'apres `init()`. La verification precede `listen()` :
  // si une route n'est pas declaree, le serveur ne repond a personne plutot que
  // de servir un trou d'autorisation.
  // socket.io a travers Redis quand il est configure : sans cela, un
  // evenement emis par un replica n'atteint pas les sockets des autres.
  const redis = app.get<RedisClient>(REDIS_CLIENT);
  app.useWebSocketAdapter(new RedisIoAdapter(app, redis));
  if (redis) logger.log('socket.io partage entre replicas via Redis');

  await app.init();
  assertEveryRouteMapped(app);

  await app.listen(port);
  logger.log(`Excubia server running on port ${port}`);
}
bootstrap();
