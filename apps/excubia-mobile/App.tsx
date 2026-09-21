import { useState } from 'react'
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

  const handleLogin = async () => {
    const result = await auth.login()
    if (result.ok) {
      setScreen('tickets')
      tickets.loadTickets(result.token)
      void validation.load()
    }
  }

  const handleLogout = () => {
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
