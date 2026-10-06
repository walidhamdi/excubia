import { API } from '../../config'
import { getAccessToken, refreshAccessToken } from './session'

/**
 * Client HTTP du mobile.
 *
 * Le paramètre `token` de chaque méthode est CONSERVÉ — tous les écrans le
 * passent — mais il n'est plus la source de vérité : le jeton courant vient de
 * `session.ts`. Un jeton capturé dans la closure d'un écran devient périmé dès
 * le premier renouvellement, et c'est précisément le cas que ce module doit
 * absorber sans que les écrans aient à s'en occuper.
 *
 * `r.json()` est renvoyé tel quel, sans contrôle de statut : c'est le
 * comportement d'origine, et le changer ferait remonter des exceptions dans
 * des écrans qui attendent tous une donnée. Seul le 401 est traité — en
 * renouvelant, puis en rejouant UNE fois.
 */
const send = async (
  path: string,
  init: RequestInit,
  fallbackToken?: string,
  retry = true,
): Promise<any> => {
  const token = getAccessToken() || fallbackToken
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })

  if (r.status === 401 && retry && !path.startsWith('/auth/')) {
    try {
      await refreshAccessToken()
      return send(path, init, undefined, false)
    } catch {
      // Session réellement finie. `session.ts` a déjà prévenu l'app ; on
      // renvoie le corps du 401 pour ne pas changer le contrat des écrans.
      return r.json().catch(() => null)
    }
  }
  return r.json().catch(() => null)
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

export const api = {
  post: (path: string, data: any, token?: string) =>
    send(path, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(data) }, token),
  get: (path: string, token?: string) => send(path, {}, token),
  put: (path: string, data: any, token?: string) =>
    send(path, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data) }, token),
  del: (path: string, token?: string) => send(path, { method: 'DELETE' }, token),
}
