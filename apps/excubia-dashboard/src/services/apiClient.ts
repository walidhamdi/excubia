import { API } from '../config'
import { getAccessToken, refreshAccessToken } from './session'

/**
 * Le serveur est fail-closed : toute route hors `/auth/login`, `/auth/refresh`
 * et du health check exige un `Authorization: Bearer <token>`. Le token est
 * relu à chaque requête (et non capturé au chargement du module) pour suivre
 * les login / logout sans rechargement de page.
 */
const authHeaders = (): Record<string, string> => {
  const token = getAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/**
 * Une réponse HTTP non-2xx.
 *
 * Avant le multi-tenant, `api.*` faisait `r.json()` sans regarder le statut :
 * un 403 revenait donc comme une *donnée* et la page appelait `.map()` dessus
 * → écran blanc. Depuis que le serveur refuse les accès inter-sociétés, ce cas
 * est courant (403 / 404 sur un id d'une autre usine), d'où une erreur typée
 * que les pages peuvent afficher proprement.
 */
export class ApiError extends Error {
  // Champ déclaré puis affecté : `erasableSyntaxOnly` (tsconfig) interdit les
  // propriétés de paramètre de constructeur, qui ne sont pas effaçables.
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Appelé sur 401 — App.tsx y branche son logout. */
let onUnauthorized: (() => void) | null = null
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn }

/** Message lisible pour l'utilisateur, à partir du statut et du corps renvoyé. */
export const apiErrorMessage = (e: unknown): string => {
  if (e instanceof ApiError) {
    if (e.status === 401) return 'Session expirée — reconnectez-vous.'
    if (e.status === 403) return e.message || "Vous n'avez pas les droits pour cette action."
    if (e.status === 404) return e.message || 'Ressource introuvable dans votre société.'
    // 503 : le serveur tourne mais sa base n'a pas le schéma qu'il attend
    // (migration en retard). Ce n'est pas une donnée absente — le distinguer
    // évite de lire « aucun élément » là où il faut lire « rien n'a pu être lu ».
    if (e.status === 503) return e.message || 'Service indisponible — base de données non migrée.'
    return e.message || `Erreur ${e.status}`
  }
  return e instanceof Error ? e.message : 'Erreur inconnue'
}

const parse = async (r: Response) => {
  // 204 et corps vide : rien à parser.
  const text = await r.text()
  const body = text ? (() => { try { return JSON.parse(text) } catch { return text } })() : null

  if (!r.ok) {
    const message =
      body && typeof body === 'object' && 'message' in body
        ? String(Array.isArray(body.message) ? body.message.join(', ') : body.message)
        : `Erreur ${r.status}`
    throw new ApiError(r.status, message)
  }
  return body
}

/**
 * Envoie la requête ; sur 401, renouvelle le jeton et **rejoue une fois**.
 *
 * Une seule reprise, jamais deux : si la requête rejouée échoue encore en 401,
 * le problème n'est pas l'expiration et réessayer bouclerait. On déconnecte
 * alors proprement.
 *
 * `refreshAccessToken()` est à vol unique (voir `session.ts`) : dix requêtes
 * qui expirent ensemble déclenchent UN rafraîchissement et attendent le même
 * résultat. Sans cela, elles rejoueraient toutes le même refresh token — que
 * le serveur, incapable de distinguer un client maladroit d'un voleur,
 * traiterait comme un vol en révoquant toute la famille.
 */
const send = async (path: string, init: RequestInit, retry = true): Promise<any> => {
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), ...authHeaders() },
  })

  if (r.status === 401 && retry && !path.startsWith('/auth/')) {
    try {
      await refreshAccessToken()
      return send(path, init, false)
    } catch {
      // La session est réellement finie : on le signale une seule fois, à
      // l'endroit qui sait déconnecter, plutôt que dans chaque page.
      onUnauthorized?.()
      throw new ApiError(401, 'Session expirée — reconnectez-vous.')
    }
  }
  if (r.status === 401) onUnauthorized?.()
  return parse(r)
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

// Patcher les URLs localhost vers l'IP du serveur pour accessibilité
const patchUrls = (obj: any) => {
  const serverHost = API.replace('http://', '').replace(':3001', '')
  const walk = (o: any) => {
    if (Array.isArray(o)) {
      o.forEach(walk)
    } else if (o && typeof o === 'object') {
      if (Array.isArray(o.reportImages)) {
        o.reportImages = o.reportImages.map((p: string) => typeof p === 'string' ? p.replace('localhost:9000', `${serverHost}:9000`) : p)
      }
      if (typeof o.reportAudio === 'string') {
        o.reportAudio = o.reportAudio.replace('localhost:9000', `${serverHost}:9000`)
      }
      Object.values(o).forEach(walk)
    }
  }
  walk(obj)
  return obj
}

export const api = {
  get: async (path: string) => patchUrls(await send(path, {})),
  post: (path: string, data?: any) =>
    send(path, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(data ?? {}) }),
  put: (path: string, data: any) =>
    send(path, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data) }),
  patch: (path: string, data: any) =>
    send(path, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(data) }),
  del: (path: string) => send(path, { method: 'DELETE' }),
}

/**
 * Ajoute `?companyId=…` quand une société est sélectionnée.
 *
 * Le paramètre n'a d'effet que pour un SUPER_ADMIN (le serveur l'ignore — ou
 * le refuse en 403 — pour les autres rôles), d'où l'appel systématiquement
 * conditionné à la présence d'une sélection.
 */
export const withCompany = (path: string, companyId?: string | null): string => {
  if (!companyId) return path
  return `${path}${path.includes('?') ? '&' : '?'}companyId=${encodeURIComponent(companyId)}`
}
