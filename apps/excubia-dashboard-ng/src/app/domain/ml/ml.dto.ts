/** Reponse brute de `GET /ml/accuracy` (ml-metrics.service.ts#accuracy). */
export interface MlAccuracyDto {
  readonly enabled: boolean;
  readonly mode: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly model: {
    readonly version: string;
    readonly algorithm: string | null;
    readonly sensor: string | null;
    readonly threshold: number | null;
    readonly alertQuantile: number | null;
    readonly expectedAlertRate: number | null;
    readonly trainedOn: string | null;
    readonly provenanceWarning: string | null;
    readonly measuredDetection: Readonly<Record<string, string>> | null;
    readonly nTrainWindows: number | null;
    readonly nEvalWindows: number | null;
  } | null;
  readonly sidecarReachable: boolean;
  readonly coverage: {
    readonly totalWindows: number;
    readonly scoredWindows: number;
    readonly bootstrapWindows: number;
    readonly unscoredWindows: number;
    readonly scoredRate: number | null;
    readonly byMode: readonly { readonly mode: string; readonly windows: number }[];
  };
  readonly versions: readonly {
    readonly modelVersion: string | null;
    readonly scoredWindows: number;
    readonly alerts: number;
    readonly alertRate: number | null;
    readonly threshold: number | null;
    readonly machines: number;
    readonly firstWindow: string | null;
    readonly lastWindow: string | null;
    readonly scoreDistribution: {
      readonly p50: number | null;
      readonly p90: number | null;
      readonly p99: number | null;
      readonly min: number | null;
      readonly max: number | null;
      readonly buckets: readonly {
        readonly from: number;
        readonly to: number;
        readonly count: number;
      }[];
    };
  }[];
  readonly alertRateByDay: readonly {
    readonly day: string;
    readonly scored: number;
    readonly alerts: number;
    readonly alertRate: number | null;
  }[];
  readonly episodes: {
    readonly labelledEpisodes: number;
    readonly pendingEpisodes: number;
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
