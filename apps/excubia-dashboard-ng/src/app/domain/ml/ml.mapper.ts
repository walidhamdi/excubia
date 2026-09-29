import type { MlAccuracyDto } from './ml.dto';
import type { CalibrationTone, MlCalibration, MlHealth, MlVersionHealth } from './ml.model';

/** `0,0124` -> « 1,24 % » ; tiret pour une valeur inconnue, jamais « 0 % ». */
export const formatRate = (value: number | null, digits = 2): string =>
  value === null ? '—' : `${(value * 100).toFixed(digits).replace('.', ',')} %`;

/**
 * Vert tant qu'on reste dans le double du budget, orange jusqu'au quintuple,
 * rouge au-dela. Neutre sans budget : sans reference, un taux n'est ni bon ni
 * mauvais, et le colorer serait un jugement invente.
 */
export const calibrationTone = (rate: number | null, expected: number | null): CalibrationTone => {
  if (rate === null || expected === null) return 'neutral';
  if (rate <= expected * 2) return 'success';
  if (rate <= expected * 5) return 'warn';
  return 'danger';
};

/**
 * Trois etats doivent se lire sans mentir, et aucun ne doit ressembler a
 * « tout va bien » : scoring eteint, rien de score, budget inconnu.
 */
export const toCalibration = (
  enabled: boolean,
  main: MlVersionHealth | null,
  expected: number | null,
): MlCalibration => {
  const rate = main?.alertRate ?? null;
  if (!enabled) return { rate: null, expected, tone: 'neutral', hint: 'scoring ML désactivé' };
  if (rate === null)
    return { rate: null, expected, tone: 'neutral', hint: 'aucune fenêtre scorée' };
  const version = main?.modelVersion ?? 'version inconnue';
  return {
    rate,
    expected,
    tone: calibrationTone(rate, expected),
    hint:
      expected === null
        ? `cible inconnue · ${version}`
        : `cible ${formatRate(expected, 1)} · ${version}`,
  };
};

const toVersion = (dto: MlAccuracyDto['versions'][number]): MlVersionHealth => ({
  modelVersion: dto.modelVersion,
  scoredWindows: dto.scoredWindows ?? 0,
  alerts: dto.alerts ?? 0,
  alertRate: dto.alertRate ?? null,
  threshold: dto.threshold ?? null,
  p50: dto.scoreDistribution?.p50 ?? null,
  p90: dto.scoreDistribution?.p90 ?? null,
  p99: dto.scoreDistribution?.p99 ?? null,
  max: dto.scoreDistribution?.max ?? null,
  buckets: dto.scoreDistribution?.buckets ?? [],
});

export const toMlHealth = (dto: MlAccuracyDto): MlHealth => {
  const versions = (dto.versions ?? []).map(toVersion);
  // Le serveur trie deja par volume ; on ne s'en remet pas a cet ordre.
  const main = versions.reduce<MlVersionHealth | null>(
    (best, version) => (!best || version.scoredWindows > best.scoredWindows ? version : best),
    null,
  );
  const expected = dto.model?.expectedAlertRate ?? null;
  return {
    enabled: dto.enabled,
    active: dto.mode === 'active',
    sidecarReachable: dto.sidecarReachable,
    model: dto.model
      ? {
          version: dto.model.version,
          threshold: dto.model.threshold,
          expectedAlertRate: expected,
          trainedOn: dto.model.trainedOn,
          measuredDetection: Object.entries(dto.model.measuredDetection ?? {}).map(
            ([name, result]) => ({ name, result }),
          ),
        }
      : null,
    coverage: {
      scoredRate: dto.coverage?.scoredRate ?? null,
      unscoredWindows: dto.coverage?.unscoredWindows ?? 0,
      bootstrapWindows: dto.coverage?.bootstrapWindows ?? 0,
    },
    main,
    versions,
    calibration: toCalibration(dto.enabled, main, expected),
    episodes: {
      labelled: dto.episodes.labelledEpisodes,
      pending: dto.episodes.pendingEpisodes,
      rule: dto.episodes.rule,
      model: dto.episodes.model,
      notComputable: dto.episodes.notComputable,
      caveat: dto.episodes.caveat,
    },
  };
};
