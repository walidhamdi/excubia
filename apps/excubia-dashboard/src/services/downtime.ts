import { api } from './apiClient'
import type { DowntimeCurrent, DowntimeSummary, DowntimeSpan } from '../types/domain'

/**
 * Les trois routes `/downtime`, typées.
 *
 * `api.get` rend `Promise<any>` : chaque appelant redéclarait donc la forme de
 * la réponse dans son propre coin, et rien ne signalait une divergence avec le
 * serveur. Ces trois fonctions sont le SEUL endroit où la forme est affirmée.
 *
 * L'authentification, la reprise sur 401 et la mise en forme des erreurs sont
 * déjà faites dans `send()` — il n'y a rien à refaire ici.
 *
 * ═══ DEUX PERMISSIONS, PAS UNE ═══
 *
 * `summary` et `spans` exigent `analytics:read` ; `current` exige
 * `machine:read`. Un rôle peut donc avoir l'une sans l'autre, et l'appelant
 * doit traiter les deux échecs SÉPARÉMENT : un 403 sur l'état courant ne doit
 * pas vider le résumé, qui lui a répondu.
 */
export interface DowntimeQuery {
  machineId?: string
  companyId?: string | null
  from: Date
  to: Date
  limit?: number
}

const qs = (q: DowntimeQuery): string => {
  const p = new URLSearchParams({ from: q.from.toISOString(), to: q.to.toISOString() })
  if (q.machineId) p.set('machineId', q.machineId)
  if (q.companyId) p.set('companyId', q.companyId)
  if (q.limit !== undefined) p.set('limit', String(q.limit))
  return p.toString()
}

export const fetchDowntimeSummary = (q: DowntimeQuery): Promise<DowntimeSummary> =>
  api.get(`/downtime/summary?${qs(q)}`)

export const fetchDowntimeSpans = (q: DowntimeQuery): Promise<DowntimeSpan[]> =>
  api.get(`/downtime/spans?${qs(q)}`)

/** Pas de fenêtre : la route ne prend que l'identifiant. */
export const fetchDowntimeCurrent = (machineId: string): Promise<DowntimeCurrent> =>
  api.get(`/downtime/machines/${machineId}/current`)
