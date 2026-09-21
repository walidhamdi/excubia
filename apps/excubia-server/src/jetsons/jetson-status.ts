import { LIVENESS_UNKNOWN_CADENCE_MS } from '../common/liveness-registry';
/**
 * Statut d'un boitier — DERIVE, jamais stocke.
 *
 * Une colonne de statut peut contredire les faits dont elle depend (allocation,
 * binding, derniere presence) des qu'une ecriture oublie de la mettre a jour.
 * Un calcul, non.
 */
export const JETSON_STATUSES = ['UNALLOCATED', 'AVAILABLE', 'BOUND'] as const;
export type JetsonStatus = (typeof JETSON_STATUSES)[number];

/**
 * Repli quand la cadence du boitier est inconnue.
 *
 * Le seuil REEL vient de `LivenessRegistry.thresholdFor()`, qui l'adapte a la
 * cadence mesuree de chaque appareil — c'est la source de verite unique. Cette
 * constante ne sert qu'aux appels qui n'ont pas acces au registre (aucun
 * aujourd'hui hors tests) et au cas « jamais entendu parler ».
 */
export const JETSON_OFFLINE_AFTER_MS = Number(
  process.env.JETSON_OFFLINE_AFTER_MS ?? LIVENESS_UNKNOWN_CADENCE_MS,
);

export interface JetsonPresenceInput {
  readonly companyId: string | null;
  readonly machineId: string | null;
  readonly lastHeartbeatAt: Date | null;
  readonly lastSeenAt: Date | null;
}

export const jetsonStatus = (jetson: JetsonPresenceInput): JetsonStatus => {
  if (!jetson.companyId) return 'UNALLOCATED';
  return jetson.machineId ? 'BOUND' : 'AVAILABLE';
};

/**
 * En ligne selon la plus recente des deux presences : le heartbeat MQTT (le
 * boitier publie) et la sonde HTTP de decouverte (le serveur interroge). Un
 * boitier peut repondre a l'une sans l'autre — n'en retenir qu'une le
 * declarerait mort a tort.
 */
export const isJetsonOnline = (
  jetson: JetsonPresenceInput,
  now: number = Date.now(),
  /** Seuil adapte a CE boitier — voir LivenessRegistry.thresholdFor(). */
  thresholdMs: number = JETSON_OFFLINE_AFTER_MS,
): boolean => {
  const lastSignal = Math.max(
    jetson.lastHeartbeatAt?.getTime() ?? 0,
    jetson.lastSeenAt?.getTime() ?? 0,
  );
  return lastSignal > 0 && now - lastSignal < thresholdMs;
};

/** Vue enrichie exposee par l'API : les faits bruts + ce qu'on en deduit. */
export const withDerivedStatus = <T extends JetsonPresenceInput>(
  jetson: T,
  thresholdMs?: number,
) => ({
  ...jetson,
  status: jetsonStatus(jetson),
  online: isJetsonOnline(jetson, Date.now(), thresholdMs),
});
