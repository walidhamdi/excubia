import { useEffect, useState } from 'react'
import { api } from '../services/apiClient'
import { clearSession, getRefreshToken, restoreSession, setSession, setSessionLostHandler } from '../services/session'
import { socket } from '../services/socket'
import type { User } from '../types/domain'

export type LoginForm = { email: string; password: string }

export type LoginResult =
  | { ok: true; token: string; user: User }
  | { ok: false; error: string }

/**
 * Owns the authenticated-session state: JWT token, current user, login form
 * inputs and last error. Preserves the exact storage strategy (in-memory
 * useState — audit MO-4 / C9) as the original App.tsx; replacing this with
 * expo-secure-store is canonical Phase 1 work and is intentionally not done
 * here.
 *
 * `login()` returns the freshly-issued token so callers can use it without
 * waiting for the React state commit (matching the original
 * `loadTickets(data.token)` race-free pattern from App.tsx).
 */
export function useAuth() {
  const [token, setToken] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const [loginForm, setLoginForm] = useState<LoginForm>({ email: '', password: '' })
  const [loginError, setLoginError] = useState('')

  const login = async (): Promise<LoginResult> => {
    try {
      setLoginError('')
      const data = await api.post('/auth/login', loginForm)
      const access = data?.accessToken ?? data?.token
      if (access) {
        // Les DEUX jetons sont confiés à `session.ts`, qui pilote seul le
        // renouvellement. `token` reste dans l'état React parce que les écrans
        // le passent encore ; il n'est plus ce qui authentifie.
        setSession(access, data.refreshToken)
        setToken(access)
        setUser(data.user)
        return { ok: true, token: access, user: data.user }
      } else {
        setLoginError('Email ou mot de passe incorrect')
        return { ok: false, error: 'Email ou mot de passe incorrect' }
      }
    } catch {
      setLoginError('Erreur de connexion au serveur')
      return { ok: false, error: 'Erreur de connexion au serveur' }
    }
  }

  /** Démarrage à froid : rouvre la session persistée, sans repasser par le login. */
  const restore = async (): Promise<LoginResult> => {
    const restored = await restoreSession()
    if (!restored?.user?.id) return { ok: false, error: '' }
    setToken(restored.token)
    setUser(restored.user)
    return { ok: true, token: restored.token, user: restored.user }
  }

  const logout = () => {
    // Déconnexion RÉELLE côté serveur : la famille de refresh tokens est
    // révoquée. Sans cet appel, oublier le jeton en mémoire laisserait la
    // session utilisable sept jours pour qui en a copié la valeur.
    const refreshToken = getRefreshToken()
    if (refreshToken) api.post('/auth/logout', { refreshToken }).catch(() => {})
    clearSession()
    setToken('')
    setUser(null)
  }

  // Le renouvellement peut échouer hors de tout écran (refresh expiré, session
  // révoquée ailleurs). L'app doit alors revenir au login d'elle-même, plutôt
  // que d'afficher des listes vides.
  useEffect(() => {
    setSessionLostHandler(() => { setToken(''); setUser(null) })
    return () => setSessionLostHandler(null)
  }, [])

  // Temps réel : ouvert tant qu'une session existe. Le jeton React ne suit pas
  // les renouvellements, mais le socket relit celui de `session.ts`.
  useEffect(() => {
    if (token) socket.connect()
    else socket.disconnect()
  }, [token])

  return { restore, token, user, loginForm, setLoginForm, loginError, login, logout }
}
