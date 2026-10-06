import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(3001),
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'log', 'debug', 'verbose')
    .default('log'),

  // JWT_SECRET hardening (Phase 1):
  //  - minimum length 32 chars
  //  - the historical leaked value is explicitly disallowed so the server
  //    refuses to boot if a stale .env still references it
  JWT_SECRET: Joi.string()
    .min(32)
    .disallow('excubia-secret-key-2026')
    .required(),
  // Ancien nom, conserve en repli pour l'access token. Un `.env` d'avant le
  // lot « durcissement auth » demarre donc encore.
  JWT_EXPIRES_IN: Joi.string().optional(),

  // ---- Cycle de vie des jetons ---------------------------------------------
  // L'access token n'est PAS revocable : rien n'est consulte a sa
  // verification, c'est le prix de sa rapidite. Sa duree est donc exactement
  // la fenetre pendant laquelle un jeton vole reste utilisable — d'ou une
  // borne haute, refusee au demarrage plutot que decouverte plus tard.
  JWT_ACCESS_EXPIRES_IN: Joi.string()
    .pattern(/^(\d+)(s|m)$/)
    .default('15m')
    .messages({
      'string.pattern.base':
        "JWT_ACCESS_EXPIRES_IN doit s'exprimer en secondes ou en minutes (ex. 15m). " +
        "Un access token n'etant pas revocable, une duree en heures ou en jours " +
        'rend le refresh token inutile.',
    }),
  JWT_REFRESH_EXPIRES_IN: Joi.string().pattern(/^(\d+)(m|h|d)$/).default('7d'),
  JWT_ISSUER: Joi.string().default('excubia'),
  JWT_AUDIENCE: Joi.string().default('excubia-api'),

  // ---- CORS ----------------------------------------------------------------
  // Liste blanche d'origines, separees par des virgules. Absente, aucune
  // origine navigateur n'est admise : le defaut refuse, il n'ouvre pas.
  CORS_ORIGINS: Joi.string().allow('').default(''),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),

  // Optional throwaway database for the tenant-isolation e2e suite. The suite
  // skips itself when this is unset; validated here so a malformed value fails
  // fast instead of at test time.
  DATABASE_URL_TEST: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .optional(),

  // Seed-only (prisma/seed.ts). Declared so a typo is caught at boot rather
  // than silently falling back to the dev default during a production seed.
  // tlds:false — the project's own accounts live on `.local`
  // (admin@excubia.local), which is not in the IANA TLD list Joi checks
  // against by default.
  SUPER_ADMIN_EMAIL: Joi.string().email({ tlds: { allow: false } }).optional(),
  SUPER_ADMIN_PASSWORD: Joi.string().min(8).optional(),
  CLIENT_ADMIN_EMAIL: Joi.string().email({ tlds: { allow: false } }).optional(),
  CLIENT_ADMIN_PASSWORD: Joi.string().min(8).optional(),
  DEFAULT_COMPANY_NAME: Joi.string().optional(),

  // Secret plateforme d'enrolement des boitiers edge. Optionnel au demarrage :
  // son absence desactive l'enrolement (fail-closed) plutot que d'empecher le
  // serveur de booter.
  DEVICE_ENROLLMENT_SECRET: Joi.string().min(12).optional(),

  MQTT_BROKER_URL: Joi.string()
    .uri({ scheme: ['mqtt', 'mqtts', 'tcp', 'ws', 'wss'] })
    .default('mqtt://localhost:1885'),

  MINIO_ENDPOINT: Joi.string().default('localhost'),
  MINIO_PORT: Joi.number().integer().min(1).max(65535).default(9000),
  MINIO_USE_SSL: Joi.boolean().default(false),
  MINIO_ACCESS_KEY: Joi.string().default('excubia'),
  MINIO_SECRET_KEY: Joi.string().min(8).required(),
  MINIO_PUBLIC_URL: Joi.string().uri().default('http://localhost:9000'),
  MINIO_BUCKET: Joi.string().default('excubia'),

  WAKE_CRON_ENABLED: Joi.boolean().default(false),

  // ---- Scoring ML -------------------------------------------------------
  //
  // Declares ici et pas seulement lues dans `process.env` : ce schema valide
  // TOUT l'environnement au demarrage, et une variable non declaree devient
  // une surprise au boot plutot qu'une erreur de configuration lisible.
  //
  // Defaut `false`. Le detecteur a seuils reste le chemin produit ; le modele
  // s'ajoute, il ne remplace rien.
  ML_SCORING_ENABLED: Joi.boolean().default(false),
  // Ce que le drapeau `alert` DECLENCHE, une fois le scoring allume.
  //
  // `shadow` (defaut) enregistre et se tait. `active` ouvre un ordre de
  // reparation sur front montant, comme un depassement de seuil. La liste est
  // FERMEE : une valeur inattendue arrete le serveur au boot, plutot que de
  // laisser croire a une promotion qui n'a pas eu lieu.
  ML_SCORING_MODE: Joi.string().valid('shadow', 'active').default('shadow'),
  ML_SIDECAR_URL: Joi.string().uri().default('http://excubia-ml:8000'),
  // 2 s. Plus long serialiserait l'ingestion MQTT derriere le sidecar ; plus
  // court abandonnerait des fenetres que le service allait rendre.
  ML_SIDECAR_TIMEOUT_MS: Joi.number().integer().min(100).max(30000).default(2000),

  // ---- Redis (optionnel) ------------------------------------------------
  // Absent : cache, plafond de debit et verrouillage restent en memoire. A
  // poser des qu'il y a plus d'un replica, sinon chaque instance compte seule.
  REDIS_URL: Joi.string().uri({ scheme: ['redis', 'rediss'] }).optional(),
  REDIS_KEY_PREFIX: Joi.string().default('excubia:'),
  // Duree de vie du principal en cache. Les ecritures via l'API l'invalident
  // immediatement ; ce plafond ne couvre que les ecritures faites hors API.
  AUTH_CACHE_TTL_SECONDS: Joi.number().integer().min(0).max(300).default(60),

  // ---- Role du processus ---------------------------------------------------
  // `false` sur tous les replicas SAUF UN : l'ingestion MQTT tient en memoire
  // un etat qui ne se partage pas (episodes, series d'etat, fenetres ML).
  INGESTION_ENABLED: Joi.boolean().default(true),

  // ---- Files de travaux BullMQ (optionnel) ------------------------------
  // Absent : chaque travail s'execute en ligne, comme avant les files. Une
  // instance Redis DISTINCTE du cache (`noeviction`, persistance AOF).
  QUEUE_REDIS_URL: Joi.string().uri({ scheme: ['redis', 'rediss'] }).optional(),
  // Sans `:` — BullMQ le refuse dans les noms.
  QUEUE_PREFIX: Joi.string().pattern(/^[^:]+$/).default('excubia'),
  // Appels simultanes au sidecar ML ; au-dela, FAIL CLOSED (voir configuration).
  ML_SIDECAR_MAX_CONCURRENT: Joi.number().integer().min(1).max(256).default(8),
});
