/**
 * Ce que le serveur fait du drapeau `alert` rendu par le modele.
 *
 * Type exporte pour que la passerelle et le service de scoring parlent du
 * meme vocabulaire que la colonne `MlWindowScore.mode`.
 */
export type MlScoringMode = 'shadow' | 'active';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  logLevel: 'error' | 'warn' | 'log' | 'debug' | 'verbose';
  jwt: {
    secret: string;
    /**
     * Duree de vie de l'ACCESS token. Courte par construction : il n'est pas
     * revocable (rien n'est consulte a sa verification), donc sa duree EST sa
     * fenetre de compromission.
     */
    accessExpiresIn: string;
    /**
     * Duree de vie d'un REFRESH token. Longue, mais sans risque equivalent :
     * il est stocke hache, revocable a tout instant, et sa reutilisation est
     * detectee.
     */
    refreshExpiresIn: string;
    issuer: string;
    audience: string;
  };
  cors: {
    /** Origines autorisees. Liste vide = aucune origine navigateur admise. */
    origins: string[];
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
  /**
   * Scoring par le modele ML. DESACTIVE PAR DEFAUT, et c'est la propriete
   * principale : une fonctionnalite eteinte ne peut pas casser le detecteur a
   * seuils, qui reste le chemin produit.
   */
  ml: {
    /** `false` = aucune fenetre n'est bufferisee, aucun appel n'est emis. */
    enabled: boolean;
    /**
     * Ce que le drapeau `alert` du modele DECLENCHE.
     *
     * `shadow` — il est enregistre, personne n'est derange. C'est l'etat par
     * defaut, et la promotion doit rester une decision explicite.
     * `active`  — il OUVRE un ordre de reparation, au meme titre qu'un
     * depassement de seuil. Le detecteur a seuils continue exactement comme
     * avant : ce mode ajoute un canal, il n'en remplace aucun.
     *
     * Sans effet tant que `enabled` est faux — `enabled` reste l'interrupteur
     * general, celui-ci ne dit que ce qu'on fait du resultat.
     */
    mode: MlScoringMode;
    /** Resolu par le DNS Docker sur le reseau partage, comme `mqtt://mosquitto`. */
    sidecarUrl: string;
    /**
     * Au-dela, la fenetre est ABANDONNEE, pas mise en file : un score calcule
     * cinq minutes trop tard porte sur une chaine `delta_lag1` perimee et sur
     * un instant qui n'existe plus.
     */
    timeoutMs: number;
  };
}

export const loadAppConfig = (): AppConfig => ({
  nodeEnv: (process.env.NODE_ENV as AppConfig['nodeEnv']) ?? 'development',
  port: parseInt(process.env.PORT ?? '3001', 10),
  logLevel: (process.env.LOG_LEVEL as AppConfig['logLevel']) ?? 'log',
  jwt: {
    secret: process.env.JWT_SECRET as string,
    // JWT_EXPIRES_IN est l'ancien nom, conserve en repli : un `.env` d'avant
    // ce lot continue de demarrer, avec sa valeur, plutot que d'echouer.
    accessExpiresIn:
      process.env.JWT_ACCESS_EXPIRES_IN ?? process.env.JWT_EXPIRES_IN ?? '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
    issuer: process.env.JWT_ISSUER ?? 'excubia',
    audience: process.env.JWT_AUDIENCE ?? 'excubia-api',
  },
  cors: {
    // Une chaine vide donne [] et non [''] : sans variable, aucune origine
    // n'est autorisee plutot qu'une origine vide qui ne correspond a rien.
    origins: (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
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
  ml: {
    // Opt-in EXPLICITE. Le reflexe du fichier serait `!== 'false'` ; ce
    // reglage doit etre l'inverse — rien ne s'allume sans qu'on l'ecrive.
    enabled: process.env.ML_SCORING_ENABLED === 'true',
    // Meme philosophie que `enabled` : on retombe sur `shadow` des que la
    // valeur n'est pas exactement `active`. Un mode mal orthographie doit
    // laisser le systeme muet, jamais le faire ouvrir des ordres.
    mode:
      (process.env.ML_SCORING_MODE ?? '').trim().toLowerCase() === 'active'
        ? 'active'
        : 'shadow',
    sidecarUrl: process.env.ML_SIDECAR_URL ?? 'http://excubia-ml:8000',
    timeoutMs: parseInt(process.env.ML_SIDECAR_TIMEOUT_MS ?? '2000', 10),
  },
});

export default loadAppConfig;
