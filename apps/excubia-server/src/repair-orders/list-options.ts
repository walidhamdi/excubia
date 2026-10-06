import type { ListOptions } from './repair-orders.service';

/** Plafond d'une page, le meme que `GET /events`. */
export const MAX_ORDERS_PAGE = 500;

/**
 * Lit `errorCode`, `limit` et `offset` depuis la query. Un `limit` hors bornes
 * est ramene dans [1, 500] ; illisible, il est ignore — la liste reste alors
 * complete, comme sans parametre.
 */
export function parseListOptions(q: {
  errorCode?: string;
  limit?: string;
  offset?: string;
}): ListOptions {
  const limit = q.limit ? parseInt(q.limit, 10) : NaN;
  const offset = q.offset ? parseInt(q.offset, 10) : NaN;
  return {
    ...(q.errorCode ? { errorCode: q.errorCode } : {}),
    ...(Number.isFinite(limit)
      ? { limit: Math.min(Math.max(limit, 1), MAX_ORDERS_PAGE) }
      : {}),
    ...(Number.isFinite(offset) && offset > 0 ? { offset } : {}),
  };
}
