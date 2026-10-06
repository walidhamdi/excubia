import { useCallback, useEffect, useRef, useState } from 'react'
import { socket } from '../services/socket'
import { AppState } from 'react-native'
import { fetchEscalationStatus, fetchMyEscalations, fetchPendingAlerts } from '../services/escalationService'
import { ring } from '../services/pushService'
import type { EscalationSummary, User } from '../types/domain'

type EscalationUpdate = { repairOrderId: string; level?: number; attempt?: number; levelName?: string; relaunchedBy?: string }

/**
 * Pas d'échelle déjà sonnés (ordre:niveau:tentative). Le même pas peut
 * arriver deux fois — par le socket puis par le rattrapage — et ne doit
 * sonner qu'une fois.
 */
const rung = new Set<string>()

/**
 * Les alertes escaladées jusqu'à moi, tenues à jour par `escalation:update`.
 *
 * Même principe que `useValidationRequests` : le serveur est la source de
 * vérité, le socket ne sert qu'à relire plus tôt.
 *
 * Quand une alerte ATTEINT mon niveau, on prévient : alerte en direct si
 * l'application est au premier plan, notification locale sinon. C'est le
 * relais des téléphones sans push (pas de services Google) — le push, lui,
 * arrive par le serveur.
 */
export function useEscalations(token: string, user: User | null, onOpen: (id: string) => void) {
  const [escalations, setEscalations] = useState<EscalationSummary[]>([])
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen

  const load = useCallback(async () => {
    if (!token) return
    try {
      setEscalations(await fetchMyEscalations(token))
    } catch { /* la liste reste celle d'avant */ }
  }, [token])

  useEffect(() => {
    if (!user) { setEscalations([]); return }
    void load()

    const onUpdate = async (u: EscalationUpdate) => {
      void load()
      const relaunch = !!u.relaunchedBy
      if (!relaunch && (!u.level || !u.attempt)) return
      const key = relaunch ? `${u.repairOrderId}:relance:${Date.now()}` : `${u.repairOrderId}:${u.level}:${u.attempt}`
      if (rung.has(key)) return
      rung.add(key) // AVANT l'appel réseau : le socket et le rattrapage peuvent arriver ensemble
      try {
        const st = await fetchEscalationStatus(u.repairOrderId, token)
        if (relaunch) {
          // « Relancer les techniciens » : le niveau 1 seulement.
          if (st.myLevel !== 1) return
          await ring(`📣 Relance — ${st.machine.name}`, 'Votre responsable demande une prise en charge.',
            { repairOrderId: u.repairOrderId }, () => onOpenRef.current(u.repairOrderId))
          return
        }
        const level = u.level ?? 0
        // Alerté à CE pas : mon niveau, ou un niveau inférieur relancé.
        if (st.myLevel === 0 || st.myLevel > level) return
        // « Je ne peux pas » : on ne relance plus celui qui a refusé.
        if (st.levels.some(l => l.users.some(x => x.id === user.id && x.declined))) return
        const mine = st.myLevel === level
        const title = mine && level >= 2
          ? `⚠️ Escalade — ${st.machine.name}`
          : `🔴 Toujours sans réponse — ${st.machine.name}`
        const body = `${st.currentLevelName ?? `Niveau ${u.level}`} · alerte ${u.attempt}/${st.maxAttempts ?? 1}` +
          (st.minutesWithoutResponse !== null ? ` · ${st.minutesWithoutResponse} min sans réponse` : '')
        // Toutes les alertes passent ici, y compris la première des
        // techniciens : `ticket:new` est diffusé à toute la société et ne
        // sait pas qui est au niveau 1.
        const first = mine && u.level === 1 && u.attempt === 1
        await ring(first ? `🔴 Nouvelle alerte — ${st.machine.name}` : title, body,
          { repairOrderId: u.repairOrderId }, () => onOpenRef.current(u.repairOrderId))
      } catch {
        // Hors ligne ou pas d'accès : on laisse le prochain rattrapage réessayer.
        rung.delete(key)
      }
    }

    // Rattrapage : un téléphone gelé par le système (écran éteint, pas de
    // services Google) a pu manquer l'alerte. À chaque reconnexion et à
    // chaque retour au premier plan, on relit ce qui m'attend encore.
    const catchUp = async () => {
      void load()
      try {
        for (const a of await fetchPendingAlerts(token)) await onUpdate(a)
      } catch { /* hors ligne : le prochain `connect` réessaiera */ }
    }
    void catchUp()
    const onApp = AppState.addEventListener('change', (s) => { if (s === 'active') void catchUp() })

    socket.on('escalation:update', onUpdate)
    socket.on('connect', catchUp)
    return () => {
      socket.off('escalation:update', onUpdate)
      socket.off('connect', catchUp)
      onApp.remove()
    }
  }, [user, token, load])

  return { escalations, load, reset: () => setEscalations([]) }
}
