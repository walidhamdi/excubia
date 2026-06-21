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
  JWT_EXPIRES_IN: Joi.string().default('24h'),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),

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
});
