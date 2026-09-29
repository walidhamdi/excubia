/**
 * Sante du modele ML, telle que mesuree par le serveur.
 *
 * Pas d'exactitude ici, deliberement : le chiffre hors ligne (93,8 %) est
 * presque entierement fait de vrais negatifs, pour un rappel de 4,3 %. Le
 * domaine expose la CALIBRATION (taux d'alerte observe contre le budget vise)
 * et les episodes etiquetes, avec leurs limites.
 */
export type CalibrationTone = 'success' | 'warn' | 'danger' | 'neutral';

export interface MlCalibration {
  /** Taux d'alerte observe (0–1), null si rien n'a ete score. */
  readonly rate: number | null;
  /** Budget vise par construction du seuil (0–1), null si inconnu. */
  readonly expected: number | null;
  readonly tone: CalibrationTone;
  /** Precision affichable sous la valeur (cible, version, raison du tiret). */
  readonly hint: string;
}

export interface MlScoreBucket {
  readonly from: number;
  readonly to: number;
  readonly count: number;
}

export interface MlVersionHealth {
  /** Null = fenetres ecrites sidecar injoignable : aucune version n'y est attribuable. */
  readonly modelVersion: string | null;
  readonly scoredWindows: number;
  readonly alerts: number;
  readonly alertRate: number | null;
  readonly threshold: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
  readonly p99: number | null;
  readonly max: number | null;
  readonly buckets: readonly MlScoreBucket[];
}

export interface MlModelInfo {
  readonly version: string;
  readonly threshold: number | null;
  readonly expectedAlertRate: number | null;
  readonly trainedOn: string | null;
  readonly measuredDetection: readonly { readonly name: string; readonly result: string }[];
}

export interface MlHealth {
  readonly enabled: boolean;
  /** Mode RENDU par le serveur : `active` ouvre des ordres, `shadow` n'ouvre rien. */
  readonly active: boolean;
  readonly sidecarReachable: boolean;
  readonly model: MlModelInfo | null;
  readonly coverage: {
    readonly scoredRate: number | null;
    readonly unscoredWindows: number;
    readonly bootstrapWindows: number;
  };
  /** Version portant le plus de fenetres : celle qu'on regarde par defaut. */
  readonly main: MlVersionHealth | null;
  readonly versions: readonly MlVersionHealth[];
  readonly calibration: MlCalibration;
  readonly episodes: {
    readonly labelled: number;
    readonly pending: number;
    readonly rule: {
      readonly labelled: number;
      readonly realFaults: number;
      readonly detectedByModel: number;
      readonly recall: number | null;
      readonly medianLeadTimeMin: number | null;
      readonly falseAlarms: number;
      readonly falseAlarmsAlsoFlagged: number;
    };
    readonly model: {
      readonly labelled: number;
      readonly realFaults: number;
      readonly falseAlarms: number;
      readonly precision: number | null;
    };
    readonly notComputable: readonly string[];
    readonly caveat: string;
  };
}
