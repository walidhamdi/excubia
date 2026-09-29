import type { Machine } from '@domain/machines/machine.model';
import type { PresentationKind } from '@shared/labels';

/**
 * Ce qu'affiche l'etiquette d'etat d'une machine.
 *
 * L'etat MESURE (periode ouverte) prime sur `status`, qui ne connait ni la
 * veille ni la perte de telemetrie ; la veille declaree prime sur tout.
 */
export const displayState = (
  machine: Machine,
): { readonly kind: PresentationKind; readonly value: string } => {
  if (machine.sleep) return { kind: 'state', value: 'SLEEP' };
  if (machine.state) return { kind: 'state', value: machine.state.category };
  return { kind: 'machine', value: machine.status };
};
