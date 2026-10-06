/**
 * LE CONTRAT DEVICE — seul endroit du simulateur qui décide de ce qui part sur
 * le réseau.
 *
 * Tout est centralisé ici pour une raison : c'est ce fichier que le test de
 * contrat compare aux fixtures golden. Si un payload était construit ailleurs,
 * il pourrait dériver sans que rien ne s'en aperçoive.
 *
 * Toute modification ici DOIT être justifiée par une capture du vrai appareil
 * (voir test/fixtures/README.md).
 */
import { SENSOR_THRESHOLDS } from './sensor-thresholds';

/** `excubia/jetsons/{matricule}/heartbeat` */
export const heartbeatTopic = (matricule: string): string =>
  `excubia/jetsons/${matricule}/heartbeat`;

/**
 * `excubia/machines/{matricule}/{type}`
 *
 * Le vrai edge publie la vision par NOM de machine. On utilise le matricule :
 * depuis le lot flotte, c'est la clé de résolution d'Excubia, et deux sociétés
 * peuvent nommer une machine à l'identique. Divergence assumée et documentée.
 */
export const sensorTopic = (matricule: string, type: string): string =>
  `excubia/machines/${matricule}/${type}`;

export interface HeartbeatInput {
  readonly matricule: string;
  readonly label: string;
  readonly uptimeSeconds: number;
  readonly cpuTempC: number | null;
  readonly cpuPercent: number | null;
  readonly memoryPercent: number | null;
  readonly camerasConfigured: number;
  readonly ocrActive: boolean;
}

/**
 * Le champ s'appelle `machine_id` et porte le matricule — c'est exactement ce
 * que fait le vrai edge, dont le `machine_id` local EST devenu le matricule à
 * la migration flotte. Le renommer en `matricule` serait plus lisible et
 * casserait la fidélité : Excubia lit `parts[2]` du topic, mais un futur
 * consommateur du payload attendrait le nom d'origine.
 *
 * `timestamp` est un epoch en SECONDES flottantes (`time.time()` de Python),
 * pas des millisecondes.
 */
export const buildHeartbeat = (input: HeartbeatInput, now: number = Date.now()) => ({
  machine_id: input.matricule,
  machine_name: input.label,
  timestamp: now / 1000,
  uptime_seconds: input.uptimeSeconds,
  cpu_temp_c: input.cpuTempC,
  cpu_percent: input.cpuPercent,
  memory_percent: input.memoryPercent,
  cameras_configured: input.camerasConfigured,
  ocr_active: input.ocrActive,
  status: 'online' as const,
});

/**
 * Payload capteur, dans la forme attendue par le handler d'Excubia
 * correspondant. Chaque branche lit des champs différents — publier une forme
 * générique ferait ignorer la mesure en silence.
 */
export const buildSensorPayload = (
  type: string,
  value: number,
  unit: string | null,
  now: number = Date.now(),
): Record<string, unknown> => {
  const timestamp = now / 1000;

  switch (type) {
    // `rms` est ce que lit le handler ; `value` est son repli. On envoie les
    // deux, comme le fait le payload réel de la tour pour son code erreur.
    case 'current':
      return { rms: value, value, unit: unit ?? 'A', timestamp };

    // Score normalisé : le serveur déclenche une anomalie au-delà de 0.8.
    case 'vibration':
      return { anomaly_score: Math.min(Math.max(value, 0), 1), unit: unit ?? 'g', timestamp };

    // Feu tricolore : le serveur en déduit l'état machine. On dérive la couleur
    // de la valeur pour qu'une anomalie injectée bascule réellement au rouge.
    case 'tower':
      return {
        red: value > SENSOR_THRESHOLDS.tower.orangeMax,
        orange:
          value > SENSOR_THRESHOLDS.tower.greenMax &&
          value <= SENSOR_THRESHOLDS.tower.orangeMax,
        green: value <= SENSOR_THRESHOLDS.tower.greenMax,
        timestamp,
      };

    // Le seul payload dont on possède la forme réelle (fixture vision).
    case 'vision': {
      const code = String(Math.round(value)).padStart(3, '0');
      return {
        errorCode: code,
        error_code: code,
        error_text: `ERROR #${code}`,
        error_description: 'Anomalie simulee',
        source: 'ocr_screen',
        priority: 70,
        state: 'ERROR',
      };
    }

    // Type libre : Excubia l'enregistre tel quel sous `sensorType` majuscule.
    default:
      return { value, unit, timestamp };
  }
};

export interface EnrollRequest {
  readonly matricule?: string;
  readonly name: string;
  readonly jetsonIp: string;
  readonly sensors: string[];
}

/**
 * Corps d'enrôlement.
 *
 * `matricule` absent = premier démarrage, Excubia en attribue un. Présent =
 * le boîtier se represente, Excubia rafraîchit sans toucher à son allocation
 * ni à son affectation.
 */
export const buildEnrollRequest = (input: EnrollRequest) => ({
  ...(input.matricule ? { matricule: input.matricule } : {}),
  name: input.name,
  jetsonIp: input.jetsonIp,
  sensors: input.sensors,
});

export const ENROLL_PATH = '/jetsons/enroll';
export const ENROLL_SECRET_HEADER = 'x-enrollment-secret';
/** Optionnel : rattache le boitier a la societe qui a remis ce jeton. */
export const COMPANY_TOKEN_HEADER = 'x-company-token';

/**
 * Ce que le boitier lit de la reponse d'enrolement.
 *
 * `pairingCode` n'est present que pour un boitier DETECTE (ni jeton, ni deja
 * dans la flotte) : c'est le code que l'admin d'une usine saisit pour le
 * reclamer et le lier a une machine.
 */
export interface EnrollResponse {
  readonly matricule: string;
  readonly status: 'DETECTED' | 'UNALLOCATED' | 'AVAILABLE' | 'BOUND';
  readonly pairingCode?: string | null;
}
