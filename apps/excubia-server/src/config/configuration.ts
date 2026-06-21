export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  logLevel: 'error' | 'warn' | 'log' | 'debug' | 'verbose';
  jwt: {
    secret: string;
    expiresIn: string;
  };
  database: {
    url: string;
  };
  mqtt: {
    brokerUrl: string;
  };
  minio: {
    endpoint: string;
    port: number;
    useSsl: boolean;
    accessKey: string;
    secretKey: string;
    publicUrl: string;
    bucket: string;
  };
  wake: {
    cronEnabled: boolean;
  };
}

export const loadAppConfig = (): AppConfig => ({
  nodeEnv: (process.env.NODE_ENV as AppConfig['nodeEnv']) ?? 'development',
  port: parseInt(process.env.PORT ?? '3001', 10),
  logLevel: (process.env.LOG_LEVEL as AppConfig['logLevel']) ?? 'log',
  jwt: {
    secret: process.env.JWT_SECRET as string,
    expiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
  },
  database: {
    url: process.env.DATABASE_URL as string,
  },
  mqtt: {
    brokerUrl: process.env.MQTT_BROKER_URL ?? 'mqtt://localhost:1885',
  },
  minio: {
    endpoint: process.env.MINIO_ENDPOINT ?? 'localhost',
    port: parseInt(process.env.MINIO_PORT ?? '9000', 10),
    useSsl: process.env.MINIO_USE_SSL === 'true',
    accessKey: process.env.MINIO_ACCESS_KEY ?? 'excubia',
    secretKey: process.env.MINIO_SECRET_KEY as string,
    publicUrl: process.env.MINIO_PUBLIC_URL ?? 'http://localhost:9000',
    bucket: process.env.MINIO_BUCKET ?? 'excubia',
  },
  wake: {
    cronEnabled: process.env.WAKE_CRON_ENABLED === 'true',
  },
});

export default loadAppConfig;
