import type { EpisodeTransition } from './fault-episode-registry';

/**
 * Ce qu'il faut faire d'une fenetre jugee par le modele, en mode ACTIF.
 *
 * Fonction PURE, dans son propre fichier, pour la meme raison que
 * `sensor-thresholds.ts` et `machine-status-map.ts` : c'est la regle produit,
 * et une regle produit doit etre lisible et testable sans monter un graphe
 * d'injection. `mqtt-gateway.service.spec.ts` ne compile pas son service (13
 * dependances non simulees) ; sortir la decision ici est ce qui la met sous
 * test aujourd'hui plutot qu'apres une remise en etat de cette suite.
 */
export type MlAlertDecision =
  /** Front montant, et le detecteur a seuils n'a rien vu : on ouvre. */
  | 'open'
  /**
   * Front montant, mais le seuil couvrait deja la fenetre. Le modele CONFIRME
   * un defaut deja pris en charge — information reelle, deuxieme ordre inutile.
   */
  | 'suppressed-by-threshold'
  /** Front descendant : l'episode du modele se termine. */
  | 'close'
  /** Rien a faire : meme episode, ou toujours normal. */
  | 'none';

/**
 * PRECEDENCE : LE SEUIL GAGNE.
 *
 * Ce n'est pas une preference esthetique, c'est une consequence des horloges.
 * Le seuil tranche sur une trame (~2 s), le modele sur une fenetre de 60 s
 * qu'il faut d'abord finir de remplir. Quand les deux voient le meme defaut,
 * le seuil a toujours parle en premier et son ordre existe deja.
 *
 * La couverture est evaluee SUR LA DUREE DE LA FENETRE, pas a l'instant du
 * verdict — voir `FaultEpisodeRegistry.wasFaultedSince`.
 *
 * Portee volontairement limitee a `CURRENT` chez l'appelant, et non a
 * `anyFaulted` : une tour rouge sans rapport ne doit pas faire taire le
 * modele. Et aucun verrou « un seul ordre ouvert par machine » — celui-la a
 * ete retire deliberement (voir `createAutoTicket`), parce qu'il supprimait la
 * deuxieme panne de la journee au lieu de dedupliquer la premiere.
 */
export function decideMlAlert(
  transition: EpisodeTransition,
  thresholdCoveredWindow: boolean,
): MlAlertDecision {
  if (transition === 'opened') {
    return thresholdCoveredWindow ? 'suppressed-by-threshold' : 'open';
  }
  if (transition === 'cleared') return 'close';
  return 'none';
}
