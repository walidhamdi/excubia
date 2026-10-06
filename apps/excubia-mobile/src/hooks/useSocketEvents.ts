import { useEffect, useState } from 'react'
import { Alert, Vibration } from 'react-native'
import { socket } from '../services/socket'
import { wakeMachine, extendMachineSleep } from '../services/machinesService'
import type { Ticket, User } from '../types/domain'

type Setter<T> = (updater: (prev: T) => T) => void

/**
 * Owns every `socket.on(...)` listener used by the mobile app: connect state,
 * ticket:new / ticket:update, and the zone-scoped wake events. The dep array
 * preserves the original `[selectedTicket]` behavior — every selection rebinds
 * all listeners. This is deliberate; "optimizing" the deps would be a behavior
 * change and is out of scope.
 *
 * Returns the connection state so the screens can render the green/red dot.
 */
export function useSocketEvents({
  selectedTicket,
  setTickets,
  setSelectedTicket,
  loadTickets,
  token,
  user,
}: {
  selectedTicket: Ticket | null
  setTickets: Setter<Ticket[]>
  setSelectedTicket: (t: Ticket | null) => void
  loadTickets: () => void
  token: string
  user: User | null
}) {
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    // Une (re)connexion peut avoir manqué des évènements : on relit la liste.
    const onConnect = () => { setConnected(true); loadTickets() }
    const onDisconnect = () => setConnected(false)
    const onTicketNew = (t: Ticket) => {
      setTickets(prev => [t, ...prev.filter(x => x.id !== t.id)])
      // Le serveur émet AVANT de poser l'échelle d'escalade (dont dépend
      // « mes tickets ») : on relit la liste un peu après.
      // ponytail: délai fixe, un évènement serveur post-escalade si 1,5 s ne suffit pas
      setTimeout(loadTickets, 1500)
      // L'alerte sonore vient de `escalation:update` (useEscalations), qui
      // ne réveille que le niveau 1 — ici, tout le monde reçoit l'ordre.
    }
    const onTicketUpdate = (t: Ticket) => {
      setTickets(prev => prev.map(x => x.id === t.id ? t : x))
      if (selectedTicket?.id === t.id) setSelectedTicket(t)
    }
    // Wake events ciblés par zone (mobile reçoit uniquement sa/ses zone(s))
    const onWakePending = (data: any) => {
      Vibration.vibrate([0, 500, 200, 500])
      Alert.alert(
        '⏰ Décision attendue',
        `${data.machineName} (${data.zone})\n\nLa durée de sommeil est dépassée. Réveiller la machine ou prolonger la maintenance ?`,
        [
          { text: '+30 min', onPress: () => extendMachineSleep(data.machineId, 30, token, user?.id).then(() => { Alert.alert('⏰', `Sommeil prolongé de ${30} min`); loadTickets() }).catch(() => Alert.alert('❌', 'Erreur lors de la prolongation')) },
          { text: '+1h', onPress: () => extendMachineSleep(data.machineId, 60, token, user?.id).then(() => { Alert.alert('⏰', `Sommeil prolongé de ${60} min`); loadTickets() }).catch(() => Alert.alert('❌', 'Erreur lors de la prolongation')) },
          { text: '☀️ Réveiller', onPress: () => wakeMachine(data.machineId, token, user?.id).then(() => { Alert.alert('✅', 'Machine réveillée'); loadTickets() }).catch(() => Alert.alert('❌', 'Erreur lors du réveil')), style: 'default' },
          { text: 'Plus tard', style: 'cancel' },
        ],
      )
      // Refresh tickets pour reflect machine state
      loadTickets()
    }
    const onWakeDone = (data: any) => {
      const isAuto = data.wakeMethod === 'AUTO_TIMEOUT'
      if (isAuto) {
        Vibration.vibrate(300)
        Alert.alert('⚠️ Réveil automatique', `${data.machineName} (${data.zone})\nRéveillée par timeout sans réponse.`)
      }
      loadTickets()
    }
    const handlers: [string, (...args: any[]) => void][] = [
      ['connect', onConnect],
      ['disconnect', onDisconnect],
      ['ticket:new', onTicketNew],
      ['ticket:update', onTicketUpdate],
      ['wake:pending:zone', onWakePending],
      ['wake:done:zone', onWakeDone],
    ]
    handlers.forEach(([event, fn]) => socket.on(event, fn))
    // Retrait CIBLÉ : `removeAllListeners()` emportait aussi les écouteurs des
    // autres hooks (validation, escalade) à chaque changement de sélection.
    return () => { handlers.forEach(([event, fn]) => socket.off(event, fn)) }
  }, [selectedTicket])

  return { connected }
}
