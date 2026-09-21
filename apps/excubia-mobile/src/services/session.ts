import { API } from '../../config'

/**
 * Session mobile — en MÉMOIRE, comme avant ce lot.
 *
 * L'app n'a aucune dépendance de stockage (ni AsyncStorage, ni SecureStore) et
 * le lot n'autorise que `helmet` et `@nestjs/throttler` côté serveur : rien à
 * persister ici, donc, et c'est sans conséquence sur la sécurité — un jeton
 * jamais écrit sur le disque est un jeton qu'on ne peut pas y voler. Le coût
 * est ergonomique : reconnexion à chaque démarrage à froid, exactement comme
 * aujourd'hui.
 *
 * Ce que ce module ajoute, c'est la survie de la session PENDANT l'utilisation.
 * L'access token vit désormais 15 minutes ; sans renouvellement, un technicien
 * serait déconnecté au milieu d'une intervention.
 */

let accessToken = ''
let refreshToken = ''
/** Appelé quand la session est définitivement finie — l'app revient au login. */
let onSessionLost: (() => void) | null = null

export const setSession = (access: string, refresh?: string) => {
  accessToken = access
  if (refresh) refreshToken = refresh
}

export const clearSession = () => {
  accessToken = ''
  refreshToken = ''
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
    if (!r.ok) throw new Error('Session expirée')
    const data = await r.json()
    setSession(data.accessToken, data.refreshToken)
    return data.accessToken as string
  })()

  try {
    return await inFlight
  } catch (e) {
    clearSession()
    onSessionLost?.()
    throw e
  } finally {
    inFlight = null
  }
}
