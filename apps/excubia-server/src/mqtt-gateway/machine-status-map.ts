import type { MachineStatus } from '@prisma/client';

/**
 * TRADUIT une bande de classifieur en `MachineStatus`.
 *
 * Fonction PURE et exportee, et c'est le point : tant que cette table vivait
 * en `private static` dans la passerelle, aucun test ne pouvait l'atteindre
 * sans monter les douze collaborateurs du service. C'est exactement pour cela
 * que le bug ci-dessous a survecu.
 *
 * ── LE BUG QUE CETTE TABLE A PORTE ────────────────────────────────────────
 *
 * `IDLE` MANQUAIT. `handleFusionEvent` passe pourtant le litteral `'IDLE'`
 * (`data.state` ni ERROR ni RUNNING => 'IDLE'), qui tombait donc dans le repli
 * `|| 'OFF'` : une machine au RALENTI etait enregistree A L'ARRET.
 *
 * Le meme bug avait deja ete corrige une fois cote APPELANT sur le chemin
 * TOWER. La fragilite est ici, dans la table — pas chez les appelants. Les
 * entrees identite (`OFF`, `RUNNING`, `ERROR`, `IDLE`) ne sont donc pas de la
 * redondance : ce sont les cas ou l'appelant a deja fait la traduction, et
 * leur absence est ce qui casse.
 */
export const STATUS_MAP: Readonly<Record<string, MachineStatus>> = {
  OFF: 'OFF',
  STANDBY: 'IDLE',
  IDLE: 'IDLE',
  RUNNING: 'RUNNING',
  PEAK: 'RUNNING',
  OVERCURRENT: 'ERROR',
  ERROR: 'ERROR',
  RED: 'ERROR',
  GREEN: 'RUNNING',
  ORANGE: 'IDLE',
};

export interface MappedStatus {
  readonly status: MachineStatus;
  /** `false` = la bande n'etait pas dans la table, `status` est le repli. */
  readonly known: boolean;
}

/**
 * Le repli reste `OFF` — refuser la trame serait pire que la mal classer.
 *
 * Mais il doit etre BRUYANT chez l'appelant : `handleVisionEvent` et
 * `handleFusionEvent` transmettent `data.state` brut du fil, donc une mise a
 * jour de firmware peut y mettre n'importe quoi, et ce n'importe quoi devenait
 * un ARRET MACHINE enregistre, en silence. D'ou `known`, que l'appelant
 * journalise.
 */
export const machineStatusFor = (state: string): MappedStatus => {
  // `Object.hasOwn` et non `STATUS_MAP[state] !== undefined` : `state` arrive
  // BRUT DU FIL MQTT, et un objet litteral herite de `Object.prototype`. Une
  // trame portant `state: "constructor"` — ou `toString`, ou `valueOf` — aurait
  // resolu une FONCTION, passe le test `!== undefined`, et fait ecrire cette
  // fonction dans `Machine.status` comme une bande legitime.
  if (!Object.hasOwn(STATUS_MAP, state)) return { status: 'OFF', known: false };
  return { status: STATUS_MAP[state], known: true };
};
