import { API } from '../config'

/**
 * Session : les deux jetons, et l'unique chemin de rafraîchissement.
 *
 * Deux jetons, deux rôles :
 *   - l'ACCESS token accompagne chaque requête. Il vit 15 minutes, n'est pas
 *     révocable, et c'est pourquoi il est court.
 *   - le REFRESH token ne sert qu'à en obtenir un nouveau. Il vit 7 jours,
 *     est révocable, et **change à chaque usage**.
 *
 * Le stockage reste `localStorage` : décision assumée du lot. Un cookie
 * httpOnly protégerait du XSS mais ouvrirait le CSRF, imposerait une liste
 * blanche CORS avec `credentials`, casserait le handshake socket.io en
 * cross-origin, et laisserait le mobile en Bearer — soit deux flux d'auth à
 * maintenir. Avec 15 minutes de validité et une réutilisation détectée côté
 * serveur, la fenêtre passe de 24 h à 15 min et un vol se **voit**.
 */

const ACCESS_KEY = 'excubia_token'
const REFRESH_KEY = 'excubia_refresh'

export const getAccessToken = (): string => localStorage.getItem(ACCESS_KEY) || ''
export const getRefreshToken = (): string => localStorage.getItem(REFRESH_KEY) || ''

export const setSession = (accessToken: string, refreshToken?: string) => {
  localStorage.setItem(ACCESS_KEY, accessToken)
  // Un refresh absent ne doit pas EFFACER celui qu'on a : le serveur peut
  // renvoyer un access seul, et perdre le refresh déconnecterait au bout de
  // 15 minutes.
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken)
}

export const clearSession = () => {
  localStorage.removeItem(ACCESS_KEY)
  localStorage.removeItem(REFRESH_KEY)
}

/** Prévient les abonnés (le socket) qu'un nouveau jeton est disponible. */
type TokenListener = (accessToken: string) => void
const listeners = new Set<TokenListener>()
export const onTokenRefreshed = (fn: TokenListener) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Rafraîchissement **à vol unique**.
 *
 * Sans cette promesse partagée, cinq requêtes qui se heurtent à un 401
 * simultanément lanceraient cinq rafraîchissements. Le premier consommerait le
 * refresh token, les quatre autres le représenteraient — et le serveur, qui ne
 * peut pas distinguer un client maladroit d'un voleur, révoquerait la famille
 * entière. La file d'attente n'est donc pas une optimisation : elle est ce qui
 * empêche l'application de se déconnecter toute seule.
 */
let inFlight: Promise<string> | null = null

export const refreshAccessToken = async (): Promise<string> => {
  if (inFlight) return inFlight

  inFlight = (async () => {
    const refreshToken = getRefreshToken()
    if (!refreshToken) throw new Error('Aucune session à renouveler')

    const r = await fetch(`${API}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
    if (!r.ok) throw new Error('Session expirée')

    const data = await r.json()
    setSession(data.accessToken, data.refreshToken)
    listeners.forEach(fn => fn(data.accessToken))
    return data.accessToken as string
  })()

  try {
    return await inFlight
  } finally {
    // Libéré dans tous les cas : sur échec, la tentative suivante doit pouvoir
    // repartir plutôt que de rejouer éternellement la promesse rejetée.
    inFlight = null
  }
}
