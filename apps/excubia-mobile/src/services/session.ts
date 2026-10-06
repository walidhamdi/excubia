import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { API } from '../../config'

/**
 * Session mobile.
 *
 * L'access token (15 min) reste en mémoire. Le refresh token est PERSISTÉ —
 * trousseau chiffré du téléphone (SecureStore), localStorage sur Expo web —
 * pour qu'un redémarrage de l'app ne renvoie pas le technicien au login.
 * `restoreSession()` l'échange au démarrage contre une session neuve.
 */
const REFRESH_KEY = 'excubia.refreshToken'

const store = {
  get: async (): Promise<string | null> => {
    try {
      return Platform.OS === 'web' ? localStorage.getItem(REFRESH_KEY) : await SecureStore.getItemAsync(REFRESH_KEY)
    } catch { return null }
  },
  set: async (value: string | null) => {
    try {
      if (Platform.OS === 'web') {
        if (value) localStorage.setItem(REFRESH_KEY, value)
        else localStorage.removeItem(REFRESH_KEY)
      } else if (value) await SecureStore.setItemAsync(REFRESH_KEY, value)
      else await SecureStore.deleteItemAsync(REFRESH_KEY)
    } catch { /* stockage indisponible : la session reste valable en mémoire */ }
  },
}

let accessToken = ''
/** Profil renvoyé par le dernier `/auth/refresh`, pour la restauration. */
let lastUser: any = null
let refreshToken = ''
/** Appelé quand la session est définitivement finie — l'app revient au login. */
let onSessionLost: (() => void) | null = null

export const setSession = (access: string, refresh?: string) => {
  accessToken = access
  if (refresh) {
    refreshToken = refresh
    void store.set(refresh)
  }
}

export const clearSession = () => {
  accessToken = ''
  refreshToken = ''
  lastUser = null
  void store.set(null)
}

export const getAccessToken = () => accessToken
export const getRefreshToken = () => refreshToken
export const setSessionLostHandler = (fn: (() => void) | null) => { onSessionLost = fn }

/**
 * Renouvellement à vol unique — même raison que sur le dashboard.
 *
 * Un écran mobile lance volontiers plusieurs requêtes d'un coup (tickets +
 * machines + profil). Si toutes expiraient ensemble et rejouaient le même
 * refresh token, le serveur y verrait une réutilisation — ce qu'il ne peut pas
 * distinguer d'un vol — et révoquerait toute la famille. Le technicien serait
 * déconnecté par le mécanisme censé le maintenir connecté.
 */
let inFlight: Promise<string> | null = null

export const refreshAccessToken = async (): Promise<string> => {
  if (inFlight) return inFlight

  inFlight = (async () => {
    if (!refreshToken) throw new Error('Aucune session à renouveler')
    const r = await fetch(`${API}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
    if (!r.ok) throw Object.assign(new Error('Session expirée'), { rejected: true })
    const data = await r.json()
    setSession(data.accessToken, data.refreshToken)
    lastUser = data.user ?? lastUser
    return data.accessToken as string
  })()

  try {
    return await inFlight
  } catch (e) {
    // Hors réseau, la session reste valable : on ne la jette que si le
    // serveur a REFUSÉ le jeton.
    if ((e as { rejected?: boolean }).rejected || !refreshToken) {
      clearSession()
      onSessionLost?.()
    }
    throw e
  } finally {
    inFlight = null
  }
}

/**
 * Démarrage à froid : relit le refresh token persisté et rouvre la session.
 * Renvoie le profil, ou `null` s'il faut se reconnecter. Un refus du serveur
 * (jeton révoqué, expiré) efface le jeton stocké via `clearSession`.
 */
export const restoreSession = async (): Promise<{ token: string; user: any } | null> => {
  const stored = await store.get()
  if (!stored) return null
  refreshToken = stored
  try {
    const token = await refreshAccessToken()
    const user = lastUser ?? (await (await fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).json())
    return { token, user }
  } catch {
    return null
  }
}
