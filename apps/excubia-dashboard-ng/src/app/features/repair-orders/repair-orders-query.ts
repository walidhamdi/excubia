import type { Params } from '@angular/router';
import { PRIORITY, TICKET_STATUS } from '@shared/labels';
import type { GroupedOrdersQuery, RepairOrder } from '@domain/repair-orders/repair-order.model';

export type OrdersView = 'grouped' | 'flat';

export const PAGE_SIZES: readonly number[] = [10, 25, 50];
const DEFAULT_PAGE_SIZE = 25;

/** Etat de la liste tel qu'il vit dans l'URL : rechargement et partage le conservent. */
export interface OrdersListQuery extends GroupedOrdersQuery {
  readonly view: OrdersView;
}

export interface RawListParams {
  readonly view?: string | null;
  readonly status?: string | null;
  readonly priority?: string | null;
  readonly q?: string | null;
  readonly page?: string | null;
  readonly size?: string | null;
}

/**
 * L'URL est une ENTREE UTILISATEUR : on n'y lit que des valeurs connues. Un
 * statut inconnu serait passe tel quel au SQL du serveur et viderait la liste
 * sans explication — il est ignore.
 */
export const parseListQuery = (raw: RawListParams): OrdersListQuery => {
  const page = Number.parseInt(raw.page ?? '', 10);
  const size = Number.parseInt(raw.size ?? '', 10);
  return {
    view: raw.view === 'flat' ? 'flat' : 'grouped',
    status: raw.status && raw.status in TICKET_STATUS ? raw.status : null,
    priority: raw.priority && raw.priority in PRIORITY ? raw.priority : null,
    search: (raw.q ?? '').slice(0, 120),
    page: Number.isFinite(page) && page > 0 ? page : 0,
    pageSize: PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE,
  };
};

/** Parametres d'URL minimaux : les valeurs par defaut n'y figurent pas. */
export const toListParams = (query: OrdersListQuery): Params => ({
  view: query.view === 'flat' ? 'flat' : null,
  status: query.status,
  priority: query.priority,
  q: query.search.trim() || null,
  page: query.page > 0 ? query.page : null,
  size: query.pageSize === DEFAULT_PAGE_SIZE ? null : query.pageSize,
});

/** Les filtres ont-ils change (et pas seulement la page ou la vue) ? */
export const sameFilters = (a: OrdersListQuery, b: OrdersListQuery): boolean =>
  a.status === b.status && a.priority === b.priority && a.search.trim() === b.search.trim();

const includesText = (value: string | null, term: string): boolean =>
  !!value && value.toLocaleLowerCase('fr').includes(term);

/**
 * Meme predicat que `filterClause` du serveur (statut, priorite, ILIKE sur
 * description / code / machine / zone). Sert a deux choses : filtrer les
 * ordres d'une machine depliee pour qu'ils correspondent au compte de la
 * ligne, et filtrer la vue plate cote client avec les MEMES regles.
 */
export const matchesFilters = (order: RepairOrder, query: Pick<GroupedOrdersQuery, 'status' | 'priority' | 'search'>): boolean => {
  if (query.status && order.status !== query.status) return false;
  if (query.priority && order.priority !== query.priority) return false;
  const term = query.search.trim().toLocaleLowerCase('fr');
  if (!term) return true;
  return (
    includesText(order.description, term) ||
    includesText(order.errorCode, term) ||
    includesText(order.machine?.name ?? null, term) ||
    includesText(order.zone, term)
  );
};
