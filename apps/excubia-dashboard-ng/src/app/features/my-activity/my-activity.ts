import type { RepairOrder } from '@domain/repair-orders/repair-order.model';

export interface MyActivity {
  readonly mine: readonly RepairOrder[];
  /** A traiter : affectes, pris en charge ou en cours. */
  readonly inProgress: readonly RepairOrder[];
  readonly resolved: readonly RepairOrder[];
  readonly reopened: readonly RepairOrder[];
  /** Temps moyen creation -> resolution, en secondes ; null sans ordre resolu. */
  readonly averageResolutionSeconds: number | null;
}

const IN_PROGRESS = ['OPEN', 'ASSIGNED', 'IN_PROGRESS'];
const RESOLVED = ['RESOLVED', 'VERIFIED', 'CLOSED'];

const byRecent = (a: RepairOrder, b: RepairOrder) =>
  Date.parse(b.resolvedAt ?? b.createdAt) - Date.parse(a.resolvedAt ?? a.createdAt);

/**
 * « Mes » ordres : affectes a moi, OU pris en charge par moi, OU resolus par
 * moi. `userId` seul manquait les releves d'equipe — celui qui cloture n'est
 * pas toujours celui qui a pris.
 *
 * Le serveur n'offre aucun filtre par technicien : la liste de la societe est
 * lue une fois et partitionnee ici.
 */
export const myActivity = (orders: readonly RepairOrder[], userId: string | null): MyActivity => {
  const mine = userId
    ? orders.filter((o) => o.assignee?.id === userId || o.acceptedById === userId || o.resolvedById === userId)
    : [];
  const resolved = mine.filter((o) => RESOLVED.includes(o.status)).sort(byRecent);
  const timed = resolved.filter((o) => o.resolvedAt);
  const total = timed.reduce((sum, o) => sum + (Date.parse(o.resolvedAt!) - Date.parse(o.createdAt)) / 1000, 0);
  return {
    mine,
    inProgress: mine.filter((o) => IN_PROGRESS.includes(o.status)).sort(byRecent),
    resolved,
    reopened: mine.filter((o) => o.status === 'REOPENED').sort(byRecent),
    averageResolutionSeconds: timed.length ? total / timed.length : null,
  };
};
