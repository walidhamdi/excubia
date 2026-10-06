import { useCallback, useEffect, useState } from 'react'
import { Alert } from 'react-native'
import { useAuth } from './src/hooks/useAuth'
import { useTickets } from './src/hooks/useTickets'
import { useSocketEvents } from './src/hooks/useSocketEvents'
import { useValidationRequests } from './src/hooks/useValidationRequests'
import { useZoneSubscription } from './src/hooks/useZoneSubscription'
import { LoginScreen } from './src/screens/LoginScreen'
import { TicketsListScreen } from './src/screens/TicketsListScreen'
import { TicketDetailScreen } from './src/screens/TicketDetailScreen'
import { ReportFormScreen } from './src/screens/ReportFormScreen'
import { CameraScreen } from './src/screens/CameraScreen'
import { ValidationScreen } from './src/screens/ValidationScreen'
import { EscalationScreen } from './src/screens/EscalationScreen'
import { useEscalations } from './src/hooks/useEscalations'
import { fetchEscalationStatus } from './src/services/escalationService'
import { fetchTicket } from './src/services/ticketsService'
import { onNotificationOpened, registerForPush, startWatch, stopWatch, unregisterPush } from './src/services/pushService'
import type { ScreenName } from './src/navigation/screens'

export default function App() {
  const [screen, setScreen] = useState<ScreenName>('login')
  const auth = useAuth()
  const tickets = useTickets(auth.token, auth.user)
  // La file « À valider » se charge des l'ouverture de session, pas a
  // l'ouverture de l'ecran : la pastille du bouton doit etre juste avant meme
  // qu'on y aille.
  const validation = useValidationRequests(auth.token, auth.user)

  const { connected } = useSocketEvents({
    selectedTicket: tickets.selectedTicket,
    setTickets: tickets.setTickets,
    setSelectedTicket: tickets.setSelectedTicket,
    loadTickets: tickets.loadTickets,
    token: auth.token,
    user: auth.user,
  })

  useZoneSubscription(auth.user)

  const [escalationId, setEscalationId] = useState<string | null>(null)

  /**
   * Ouvrir une intervention depuis une notification ou la liste des alertes.
   * L'écran dépend de ma place sur l'échelle de CETTE machine : au-dessus des
   * techniciens (contrôleur, directeur) → l'écran d'escalade ; sinon le
   * détail technicien. Pas de rôle codé en dur — un « directeur » n'existe
   * que par les règles d'escalade.
   */
  const openOrder = useCallback(async (id: string) => {
    if (!auth.token) return
    try {
      const st = await fetchEscalationStatus(id, auth.token)
      if (st.myLevel >= 2) {
        setEscalationId(id)
        setScreen('escalation')
        return
      }
    } catch { /* pas d'escalade lisible : détail classique */ }
    try {
      tickets.setSelectedTicket(await fetchTicket(id, auth.token))
      setScreen('ticket-detail')
    } catch (e) {
      Alert.alert('Intervention introuvable', (e as Error).message)
    }
  }, [auth.token, tickets.setSelectedTicket])

  const escalations = useEscalations(auth.token, auth.user, (id) => { void openOrder(id) })

  // Appui sur une notification push / locale.
  useEffect(() => {
    if (!auth.token) return
    return onNotificationOpened((id) => { void openOrder(id) })
  }, [auth.token, openOrder])

  const openSession = (token: string) => {
    setScreen('tickets')
    tickets.loadTickets(token)
    void validation.load()
    void registerForPush(token)
    void startWatch()
  }

  const handleLogin = async () => {
    const result = await auth.login()
    if (result.ok) openSession(result.token)
  }

  // Session persistée : on rouvre directement la liste au démarrage.
  useEffect(() => {
    void auth.restore().then((r) => { if (r.ok) openSession(r.token) })
  }, [])

  // Session perdue (refresh refusé) : retour au login.
  useEffect(() => {
    if (!auth.token && screen !== 'login') setScreen('login')
  }, [auth.token])

  const handleLogout = () => {
    void unregisterPush(auth.token)
    void stopWatch()
    escalations.reset()
    auth.logout()
    tickets.reset()
    setScreen('login')
  }

  const handleSubmitReport = () => tickets.submitReport(() => setScreen('tickets'))

  if (screen === 'login') {
    return (
      <LoginScreen
        loginForm={auth.loginForm}
        setLoginForm={auth.setLoginForm}
        loginError={auth.loginError}
        onLogin={handleLogin}
      />
    )
  }

  if (screen === 'tickets') {
    return (
      <TicketsListScreen
        user={auth.user}
        connected={connected}
        myTickets={tickets.myTickets}
        openCount={tickets.openCount}
        inProgressCount={tickets.inProgressCount}
        token={auth.token}
        loadTickets={tickets.loadTickets}
        setSelectedTicket={tickets.setSelectedTicket}
        setScreen={setScreen}
        onLogout={handleLogout}
        pendingValidations={validation.requests.length}
        escalations={escalations.escalations}
        onOpenEscalation={(id) => { setEscalationId(id); setScreen('escalation') }}
      />
    )
  }

  if (screen === 'validation') {
    return (
      <ValidationScreen
        user={auth.user}
        requests={validation.requests}
        loading={validation.loading}
        error={validation.error}
        onRefresh={validation.load}
        onAnswer={validation.answer}
        setScreen={setScreen}
      />
    )
  }

  if (screen === 'ticket-detail' && tickets.selectedTicket) {
    return (
      <TicketDetailScreen
        selectedTicket={tickets.selectedTicket}
        user={auth.user}
        token={auth.token}
        setScreen={setScreen}
        setReportForm={tickets.setReportForm}
        takeCharge={tickets.takeCharge}
        requestReinforcement={tickets.requestReinforcement}
        decline={tickets.decline}
      />
    )
  }

  if (screen === 'escalation' && escalationId) {
    return (
      <EscalationScreen
        ticketId={escalationId}
        token={auth.token}
        onBack={() => { void escalations.load(); setScreen('tickets') }}
      />
    )
  }

  if (screen === 'report' && tickets.selectedTicket) {
    return (
      <ReportFormScreen
        selectedTicket={tickets.selectedTicket}
        reportForm={tickets.reportForm}
        setReportForm={tickets.setReportForm}
        setScreen={setScreen}
        submitReport={handleSubmitReport}
        pickImage={tickets.pickImage}
      />
    )
  }

  if (screen === 'camera' && tickets.selectedTicket) {
    return (
      <CameraScreen
        ticket={tickets.selectedTicket}
        token={auth.token}
        onBack={() => setScreen('ticket-detail')}
      />
    )
  }

  return null
}
