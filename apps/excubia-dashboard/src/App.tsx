import React, { useState, useEffect, useCallback } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { API, NOTIFICATIONS_ENABLED } from './config'
import { C } from './constants/colors'
import { api, setUnauthorizedHandler, withCompany } from './services/apiClient'
import { socket, connectSocket, disconnectSocket, selectSocketCompany } from './services/socket'
import { getAccessToken, getRefreshToken, setSession, clearSession } from './services/session'
import { isSuperAdmin, canManage, roleLabel } from './utils/roles'
import { CompanySelector } from './components/CompanySelector'
import { Badge } from './components/ui/Badge'
import { Input } from './components/ui/Input'
import { SleepBanner } from './components/SleepBanner'
import { DetectedDevicesBanner, normalizeDetected, type DetectedDevice } from './components/DetectedDevicesBanner'
import { DashboardPage } from './pages/DashboardPage'
import { MyActivityPage } from './pages/MyActivityPage'
import { ValidationRequestsPage } from './pages/ValidationRequestsPage'
import { AdminEscalationPage } from './pages/AdminEscalationPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { AdminKnowledgePage } from './pages/AdminKnowledgePage'
import { SystemHealthPage } from './pages/SystemHealthPage'
import { MachineDetailPage } from './pages/MachineDetailPage'
import { MachineDetailContent } from './components/MachineDetailContent'
import { Modal } from './components/ui/Modal'
import { AdminCompaniesPage } from './pages/AdminCompaniesPage'
import { AdminZonesPage } from './pages/AdminZonesPage'
import { MachinesTablePage } from './pages/MachinesTablePage'
import { StaffTablePage } from './pages/StaffTablePage'
import { JetsonsTablePage } from './pages/JetsonsTablePage'
import { TicketsTablePage } from './pages/TicketsTablePage'
import { SettingsPage } from './pages/SettingsPage'
import type { Machine, User, Ticket, Event, EscalationRule, PlannedStop, Zone, Company, CurrentUser, MachineStateSpan, MachineStateEvent } from './types/domain'
import { can, canAny } from './utils/permissions'

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false)
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [loginForm, setLoginForm] = useState({ email: '', password: '' })
  const [loginError, setLoginError] = useState('')
  const [token, setToken] = useState(getAccessToken())
  /**
   * Société pilotée par un SUPER_ADMIN. Vide = « toutes les sociétés ».
   * Persistée pour survivre à un rechargement ; toujours vide (et ignorée)
   * pour un CLIENT_ADMIN, qui est verrouillé sur la sienne côté serveur.
   */
  const [selectedCompanyId, setSelectedCompanyId] = useState(
    () => localStorage.getItem('excubia_company') || '',
  )
  /**
   * La machine ouverte en fenêtre modale, ou `null`.
   *
   * Le clic sur une machine ouvre désormais une modale au lieu de NAVIGUER :
   * on garde le dashboard et son flux temps réel derrière, au lieu de
   * démonter la page pour la remonter au retour. La route `/machines/:id`
   * existe toujours et rend le même contenu — un lien partagé continue donc
   * de fonctionner.
   */
  const [detailMachineId, setDetailMachineId] = useState<string | null>(null)
  const selectCompany = useCallback((id: string) => {
    setSelectedCompanyId(id)
    if (id) localStorage.setItem('excubia_company', id)
    else localStorage.removeItem('excubia_company')
    // Le sélecteur pilote aussi le FLUX temps réel, pas seulement l'affichage :
    // un SUPER_ADMIN ne reçoit plus le trafic des sociétés qu'il ne regarde
    // pas. Sans effet pour les autres rôles, dont la room est fixée par leur
    // compte.
    selectSocketCompany(id || null)
  }, [])

  // Restauration de session. Passe par `api.get`, et non plus par un `fetch`
  // nu : l'access token vit 15 minutes, donc au rechargement d'un onglet resté
  // ouvert il est presque toujours expiré. `api.get` rejoue après
  // renouvellement, là où le fetch direct déconnectait — on ne serait jamais
  // resté connecté plus d'un quart d'heure.
  useEffect(() => {
    if (!token) return
    api.get('/auth/me')
      .then(user => { setCurrentUser(user); setLoggedIn(true) })
      .catch(() => { clearSession(); setToken(''); setLoggedIn(false) })
  }, [token])

  const handleLogin = async () => {
    try {
      setLoginError('')
      const r = await fetch(`${API}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm)
      })
      const data = await r.json().catch(() => null)
      // Le serveur répond 429 avec un message qui dit combien de temps
      // attendre : le relayer vaut mieux que « identifiants incorrects », qui
      // enverrait retaper un mot de passe pourtant juste.
      if (!r.ok) throw new Error(data?.message || 'Email ou mot de passe incorrect')
      setSession(data.accessToken ?? data.token, data.refreshToken)
      setToken(data.accessToken ?? data.token)
      setCurrentUser(data.user)
      setLoggedIn(true)
    } catch (e: any) { setLoginError(e.message) }
  }

  const handleLogout = useCallback(() => {
    // Déconnexion RÉELLE : le serveur révoque la famille de refresh tokens.
    // Sans cet appel, effacer le stockage local ne ferait qu'oublier une
    // session qui resterait utilisable sept jours pour qui en a copié le
    // jeton. Volontairement non attendu et silencieux — l'utilisateur doit
    // sortir même si le réseau est tombé, et le jeton local disparaît de
    // toute façon.
    const refreshToken = getRefreshToken()
    if (refreshToken) api.post('/auth/logout', { refreshToken }).catch(() => {})
    clearSession()
    localStorage.removeItem('excubia_company')
    setToken('')
    setSelectedCompanyId('')
    setCurrentUser(null)
    setLoggedIn(false)
  }, [])

  // Le serveur est fail-closed : un token expiré ou révoqué fait répondre 401
  // à toutes les routes. Plutôt que laisser chaque page échouer en boucle, on
  // déconnecte dès le premier 401.
  useEffect(() => { setUnauthorizedHandler(handleLogout) }, [handleLogout])

  // Le socket n'est plus ouvert au chargement du module : la passerelle exige
  // un JWT dans le handshake. On le connecte quand la session existe, et on le
  // ferme à la déconnexion pour ne pas laisser un socket authentifié ouvert.
  useEffect(() => {
    if (loggedIn) connectSocket()
    else disconnectSocket()
  }, [loggedIn, token])

  // La sélection doit être rejouée à chaque (re)connexion : les rooms vivent
  // dans le socket, pas dans le compte. Une reconnexion repartirait sinon sur
  // « toutes les sociétés » alors que l'écran en affiche une seule.
  useEffect(() => {
    if (!loggedIn) return
    const apply = () => selectSocketCompany(selectedCompanyId || null)
    socket.on('connect', apply)
    if (socket.connected) apply()
    return () => { socket.off('connect', apply) }
  }, [loggedIn, selectedCompanyId])

  // La sélection de société est persistée. Si un CLIENT_ADMIN se connecte sur
  // un navigateur où un super-admin avait laissé une sélection, `?companyId=`
  // désignerait une autre société et le serveur répondrait 403 sur tous les
  // chargements. On purge donc dès qu'un non-super-admin est connecté.
  useEffect(() => {
    if (currentUser && !isSuperAdmin(currentUser) && selectedCompanyId) {
      setSelectedCompanyId('')
      localStorage.removeItem('excubia_company')
    }
  }, [currentUser, selectedCompanyId])
  // page-id is now derived from the URL pathname — no more local state.
  // React Router pushes to history via <Link>/navigate(); location changes
  // trigger a re-render; we compute which sidebar item to highlight from
  // location.pathname. This is the whole reason back/forward + bookmarks
  // now work: the URL is the source of truth for "what page you're on".
  const location = useLocation()
  const navigate = useNavigate()
  const page = (location.pathname === '/' ? '/dashboard' : location.pathname)

  const [clock, setClock] = useState(new Date().toLocaleTimeString())
  useEffect(() => { const t = setInterval(() => setClock(new Date().toLocaleTimeString()), 1000); return () => clearInterval(t) }, [])
  // selectedMachineId was previously local state — now the URL owns it via
  // the /machines/:machineId route and useParams(). Removed.
  const [connected, setConnected] = useState(false)
  const [lastUpdate, setLastUpdate] = useState('')
  const [screensaver, setScreensaver] = useState(false)
  const [notifications, setNotifications] = useState<{ id: string; type: string; message: string; time: Date; read: boolean }[]>([])
  const [showNotifPanel, setShowNotifPanel] = useState(false)
  const idleRef = React.useRef<any>(null)

  useEffect(() => {
    const resetTimer = () => {
      setScreensaver(false)
      if (idleRef.current) clearTimeout(idleRef.current)
      idleRef.current = setTimeout(() => setScreensaver(true), 30000)

    }
    resetTimer()
    window.addEventListener('mousemove', resetTimer)
    window.addEventListener('mousedown', resetTimer)
    window.addEventListener('keydown', resetTimer)
    window.addEventListener('touchstart', resetTimer)
    window.addEventListener('scroll', resetTimer)
    return () => {
      window.removeEventListener('mousemove', resetTimer)
      window.removeEventListener('mousedown', resetTimer)
      window.removeEventListener('keydown', resetTimer)
      window.removeEventListener('touchstart', resetTimer)
      window.removeEventListener('scroll', resetTimer)
      if (idleRef.current) clearTimeout(idleRef.current)
    }
    }, [])
  /**
   * Machines actuellement affichées — c'est-à-dire déjà filtrées par le
   * sélecteur de société.
   *
   * Sert de crible aux messages temps réel : la passerelle place un SUPER_ADMIN
   * dans la room `platform`, où il reçoit les événements de TOUTES les
   * sociétés. C'est correct côté serveur — il y a droit —, mais le sélecteur
   * est un choix d'AFFICHAGE, et sans ce filtre les événements des autres
   * usines repeuplaient la liste en direct juste après le chargement.
   *
   * Une ref plutôt qu'un state : l'abonnement socket est monté une seule fois,
   * une dépendance sur `machines` le ferait se ré-abonner à chaque mise à jour.
   */
  const visibleMachineIds = React.useRef<Set<string>>(new Set())
  const inScope = (machineId?: string | null) =>
    !!machineId && visibleMachineIds.current.has(machineId)

  const [machines, setMachines] = useState<Machine[]>([])
  const [tickets, setTickets] = useState<Ticket[]>([])
  /**
   * Compteur d'événements temps réel sur les ordres.
   *
   * La vue groupée ne peut pas se contenter d'incrémenter un compteur côté
   * client : un ordre nouveau peut changer la priorité maximale du groupe,
   * l'ordre de tri ET l'appartenance à la page. Elle recharge donc sa page
   * courante quand ce compteur bouge — une seconde de latence vaut mieux
   * qu'une désynchronisation silencieuse sur un écran d'exploitation.
   */
  const [ordersLiveKey, setOrdersLiveKey] = useState(0)
  const [events, setEvents] = useState<Event[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [rules, setRules] = useState<EscalationRule[]>([])
  const [plannedStops, setPlannedStops] = useState<PlannedStop[]>([])
  const [zoneList, setZoneList] = useState<Zone[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  // Jetson repérés sur le réseau, en attente d'onboarding (SUPER_ADMIN).
  const [detectedDevices, setDetectedDevices] = useState<DetectedDevice[]>([])

  const loadData = useCallback(async () => {
    try {
      // `withCompany` n'ajoute `?companyId=` que si une société est
      // sélectionnée — ce qui n'arrive que pour un SUPER_ADMIN. Pour les
      // autres rôles le serveur scope déjà tout à leur société.
      const [m, t, e, u, r, ps, z, co, pd] = await Promise.all([
        api.get(withCompany('/machines', selectedCompanyId)),
        // Un ordre appartient à une machine, donc à une société : il suit le
        // sélecteur comme les machines et les zones. Sans ce filtre, un
        // super-admin voyait les ordres de toutes les usines sur une société
        // qui n'a aucune machine.
        api.get(withCompany('/tickets', selectedCompanyId)),
        // Un événement appartient à une machine, donc à une société : il suit
        // le sélecteur comme les machines, les zones et les ordres.
        api.get(withCompany('/events?limit=50', selectedCompanyId)),
        api.get(withCompany('/users', selectedCompanyId)).catch(() => []),
        api.get('/escalation/rules').catch(() => []),
        api.get('/escalation/planned-stops').catch(() => []),
        api.get(withCompany('/zones', selectedCompanyId)).catch(() => []),
        // Réservé au super-admin : un 403 pour les autres est attendu.
        isSuperAdmin(currentUser) ? api.get('/companies').catch(() => []) : Promise.resolve([]),
        // Boîtiers vus sur le réseau mais PAS ENCORE configurés — SUPER_ADMIN
        // seul (403 sinon). Ils ne sont plus en base : ce registre est en
        // mémoire côté serveur, et l'adoption seule les persiste.
        isSuperAdmin(currentUser) ? api.get('/jetsons/detected').catch(() => []) : Promise.resolve([]),
      ])
      visibleMachineIds.current = new Set((m as Machine[]).map(x => x.id))
      setMachines(m); setTickets(t); setEvents(e); setUsers(u); setRules(r); setPlannedStops(ps)
      setZoneList(z); setCompanies(co)
      setDetectedDevices(
        (pd as any[]).map(d => normalizeDetected({
          id: d.matricule, deviceId: d.matricule, name: d.label, ip: d.ip,
          machineId: null, linked: false,
          online: d.online, source: d.source, detectedAt: d.lastSeenAt,
        })),
      )
    } catch (err) { console.error(err) }
  }, [selectedCompanyId, currentUser])

  useEffect(() => { if (loggedIn) loadData() }, [loadData, loggedIn])

 useEffect(() => {

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))

    // Le RÉGIME a changé. Seule source qui connaisse `TELEMETRY_LOSS` et
    // `SLEEP` : `Machine.status` ne peut pas les exprimer, et c'est pourquoi un
    // boîtier mort restait affiché « en marche » jusqu'au rechargement.
    socket.on('machine:state', (e: MachineStateEvent) => {
      if (!inScope(e.machineId)) return
      // Écrit DANS la machine, et non à côté : toutes les pages lisent déjà
      // `machines`, et `displayState` sait quoi en faire. `/machines` amorce la
      // même forme au chargement, donc il n'y a qu'un seul chemin à connaître.
      const span: MachineStateSpan = {
        category: e.category,
        startedAt: e.startedAt,
        reasonSource: e.reasonSource,
        reasonCode: e.reasonCode,
      }
      setMachines((prev) => prev.map((x) => (x.id === e.machineId ? { ...x, stateSpans: [span] } : x)))
      setLastUpdate(new Date().toLocaleTimeString())
    })

    socket.on('machine:update', (m: Machine) => {
      if (!inScope(m.id)) return
      // FUSION, pas remplacement. Une mise à jour temps réel est une
      // projection : ce qu'elle ne porte pas, elle ne le contredit pas. La
      // remplacer effaçait le boîtier, la zone et les techniciens à chaque
      // mesure publiée — soit toutes les 2 s, d'où le clignotement.
      //
      // Un `null` explicite (détachement d'un boîtier) écrase bien, lui : il
      // est présent dans la charge utile. Seule l'ABSENCE d'une clé préserve.
      setMachines(prev => prev.map(x => x.id === m.id ? { ...x, ...m } : x))
      setLastUpdate(new Date().toLocaleTimeString())
      if (m.status === 'ERROR') {
        addNotification('error', `🔴 ${m.name} — Machine en ERREUR`)
        playSound('error')
      } else if (m.status === 'RUNNING') {
        addNotification('success', `✅ ${m.name} — De retour en production`)
      }
    })

    socket.on('event:new', (e: Event) => {
      if (!inScope(e.machine?.id ?? (e as any).machineId)) return
      setEvents(prev => [e, ...prev].slice(0, 50))
      setLastUpdate(new Date().toLocaleTimeString())
      if (e.state === 'ERROR' || e.state === 'RED' || e.state === 'OVERCURRENT' || e.state === 'ANOMALY') {
        addNotification('warning', `⚠️ ${e.machine?.name} — ${e.sensorType} ${e.state}`)
        playSound('warning')
      }
    })

    socket.on('ticket:new', (t: Ticket) => {
      if (!inScope(t.machine?.id ?? (t as any).machineId)) return
      setTickets(prev => [t, ...prev])
      setOrdersLiveKey(k => k + 1)
      setLastUpdate(new Date().toLocaleTimeString())
      addNotification('error', `🎫 Nouveau ticket — ${t.machine?.name} ${t.errorCode ? '#' + t.errorCode : ''}`)
      playSound('error')
    })

    socket.on('ticket:update', (t: Ticket) => {
      if (!inScope(t.machine?.id ?? (t as any).machineId)) return
      setTickets(prev => prev.map(x => x.id === t.id ? t : x))
      setOrdersLiveKey(k => k + 1)
      setLastUpdate(new Date().toLocaleTimeString())
      if (t.status === 'VERIFIED') {
        addNotification('success', `✅ Ticket vérifié — ${t.machine?.name}`)
      } else if (t.status === 'REOPENED') {
        addNotification('error', `❌ Ticket réouvert — ${t.machine?.name} — Incohérence détectée`)
        playSound('error')
      }
    })

    socket.on('escalation:triggered', (data: any) => {
      addNotification('warning', `📢 Escalade niveau ${data.level} déclenchée`)
      playSound('warning')
    })
    socket.on('wake:pending', (data: any) => {
      addNotification('warning', `⏰ ${data.machineName} : durée de sommeil dépassée — décision attendue (15 min)`)
      playSound('warning')
      loadData()
    })
    socket.on('wake:done', (data: any) => {
      const methodLabel: Record<string, string> = {
        ADMIN_DASHBOARD: 'admin (dashboard)',
        TECH_JETSON: 'tech (Jetson)',
        TECH_MOBILE: 'tech (mobile)',
        AUTO_TIMEOUT: 'automatique (timeout)',
        AUTO_ACTIVITY: 'automatique (activité capteur)',
        ADMIN_EXTEND: 'admin (snooze)',
      }
      const label = methodLabel[data.wakeMethod] || data.wakeMethod
      addNotification(
        data.wakeMethod === 'AUTO_TIMEOUT' ? 'warning' : 'success',
        `☀️ ${data.machineName} : réveillée par ${label}`
      )
      playSound(data.wakeMethod === 'AUTO_TIMEOUT' ? 'warning' : 'success')
      loadData()
    })
    // Jetson détecté sur le réseau (SUPER_ADMIN uniquement côté serveur) :
    // on l'ajoute à la liste d'onboarding (dédupliqué par deviceId) + toast.
    socket.on('device:detected', (d: any) => {
      const norm = normalizeDetected(d)
      setDetectedDevices(prev => [norm, ...prev.filter(x => x.deviceId !== norm.deviceId)])
      addNotification('warning', `🛰️ Jetson détecté — ${d.name || d.deviceId} (${d.ip || 'IP ?'})`)
      playSound('warning')
    })
    // Un Jetson détecté ne répond plus : on bascule son statut à hors ligne
    // (on le garde affiché, grisé, plutôt que de le faire disparaître).
    socket.on('device:offline', (d: any) => {
      setDetectedDevices(prev => prev.map(x => x.deviceId === d.deviceId ? { ...x, online: false } : x))
      addNotification('warning', `🛰️ Jetson hors ligne — ${d.name || d.deviceId}`)
    })
    return () => { socket.removeAllListeners() }
  }, [])

  // Extraire les zones uniques depuis les machines
  // NOTIF-DISABLED: un seul point de coupure plutôt qu'un `if` sur chacun des
  // dix appelants. Les gestionnaires socket restent intacts — ils continuent
  // de mettre à jour machines, événements et ordres ; seule l'alerte disparaît.
  const addNotification = (type: string, message: string) => {
    if (!NOTIFICATIONS_ENABLED) return
    setNotifications(prev => [{ id: Date.now().toString(), type, message, time: new Date(), read: false }, ...prev].slice(0, 50))
  }

  const playSound = (type: string) => {
    // NOTIF-DISABLED: le son fait partie de l'alerte, pas de la donnée.
    if (!NOTIFICATIONS_ENABLED) return
    try {
      const ctx = new AudioContext()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)
      if (type === 'error') {
        osc.frequency.value = 800
        gain.gain.value = 0.3
        osc.start()
        setTimeout(() => { osc.frequency.value = 600 }, 150)
        setTimeout(() => { osc.stop(); ctx.close() }, 400)
      } else {
        osc.frequency.value = 600
        gain.gain.value = 0.15
        osc.start()
        setTimeout(() => { osc.stop(); ctx.close() }, 200)
      }
    } catch (_e) {}
  }

  const unreadCount = notifications.filter(n => !n.read).length
  const markAllRead = () => setNotifications(prev => prev.map(n => ({ ...n, read: true })))
  const clearNotifications = () => setNotifications([])

  /**
   * Écarte un boîtier détecté de la bannière.
   *
   * Purement local : le boîtier reste dans le pool plateforme, visible sur la
   * page Flotte. Il n'y a plus de « dismiss » persistant — un appareil vu sur
   * le réseau ne doit pas pouvoir disparaître de l'inventaire d'un clic.
   */
  const dismissDevice = useCallback(async (id: string) => {
    setDetectedDevices(prev => prev.filter(d => d.id !== id))
  }, [])

  const timeAgo = (date: Date) => {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
    if (seconds < 60) return `il y a ${seconds}s`
    if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)}min`
    return `il y a ${Math.floor(seconds / 3600)}h`
  }

  // Libellés de zone pour les pages historiques (escalade, personnel, stops),
  // qui raisonnent encore en texte. Les vrais objets Zone vivent dans
  // `zoneList` ; on part de là pour que les zones sans machine apparaissent
  // aussi, avec repli sur les libellés portés par les machines.
  const zones = [...new Set([
    ...zoneList.map(z => z.name),
    ...machines.map(m => m.zone).filter(Boolean),
  ])].sort()
  const openTickets = tickets.filter(t => !['CLOSED', 'VERIFIED'].includes(t.status))
  const errorMachines = machines.filter(m => m.status === 'ERROR')

  // ADMIN a été renommé CLIENT_ADMIN par le lot multi-tenant ; SUPER_ADMIN
  // (propriétaire plateforme) voit tout ce que voit un admin d'usine.
  // Société sur laquelle porte l'écran : la sienne pour un rôle tenant, celle
  // du sélecteur pour un super-admin. `null` = « toutes les sociétés ».
  const activeCompanyName =
    currentUser?.company?.name
    ?? companies.find(c => c.id === selectedCompanyId)?.name
    ?? null

  // `superAdmin` reste un test de RÔLE et non de permission : il ne pilote pas
  // un droit mais la PORTÉE des données (le sélecteur de société n'a de sens
  // que pour un compte qui traverse les sociétés). Tout le reste du menu passe
  // désormais par les permissions.
  const superAdmin = isSuperAdmin(currentUser)

  // Each menu item now carries a `path` — the URL React Router matches on.
  // `id` is only used for sidebar keying; navigation is URL-driven, so
  // `location.pathname` (not local state) decides which item is highlighted
  // and which page renders.
  //
  // Une seule liste, dans l'ordre de la hiérarchie réelle :
  //   client → zone → machine → boîtier → personnel, puis l'exploitation.
  //
  // Plus d'en-têtes de section. « ADMINISTRATION » et « FIXTRONIX » séparaient
  // par PROPRIÉTAIRE de la fonction, pas par ce qu'on vient y faire : Zones et
  // Machines se retrouvaient rangées loin des Sociétés dont elles dépendent,
  // alors qu'on descend cette chaîne dans cet ordre-là.
  //
  // Événements, Timeline et Arrêts planifiés restent absents : les deux
  // premiers appartiennent au détail d'UNE machine, le troisième est un
  // réglage.
  const menuItems: Array<{ id: string; icon: string; label: string; show: boolean; path?: string; badge?: number }> = [
    { id: 'dashboard',        icon: '📊', label: 'Dashboard',           show: true, path: '/dashboard' },
    // Réservé au propriétaire de la plateforme : un CLIENT_ADMIN ne doit
    // jamais voir la gestion des sociétés (le serveur la lui refuse en 403).
    { id: 'admin-companies',  icon: '🏢', label: 'Sociétés clientes',   show: can(currentUser, 'company:read'), path: '/admin/companies' },
    { id: 'admin-zones',      icon: '📍', label: 'Zones',               show: can(currentUser, 'zone:read'), path: '/admin/zones' },
    { id: 'admin-machines',   icon: '⚙️', label: 'Machines',            show: can(currentUser, 'machine:read'), path: '/admin/machines' },
    { id: 'admin-jetsons',    icon: '📡', label: 'Flotte Jetson',       show: can(currentUser, 'jetson:read'), path: '/admin/jetsons' },
    { id: 'admin-users',      icon: '👥', label: 'Personnel',           show: can(currentUser, 'user:read'), path: '/admin/users' },
    { id: 'tickets-view',     icon: '🎫', label: 'Tickets',             show: can(currentUser, 'ticket:read'), path: '/tickets', badge: openTickets.length },
    { id: 'my-activity',      icon: '👤', label: 'Mon activité',        show: currentUser?.role === 'TECHNICIAN', path: '/my-activity' },
    // Vue société avec `validation:read-all`, sinon la file perso (EXCUBIA-38).
    { id: 'validations',      icon: '✅', label: 'Validations',         show: canAny(currentUser, 'validation:read-all', 'validation:read'), path: '/validations' },
    { id: 'admin-knowledge',  icon: '📚', label: 'Base Connaissances',  show: can(currentUser, 'knowledge:read'), path: '/admin/knowledge' },
    // Réglages regroupe escalade, arrêts, apprentissage ET rôles : on l'ouvre
    // dès qu'une de ces sections est accessible, plutôt que sur un droit unique
    // qui masquerait les autres.
    { id: 'admin-settings',   icon: '⚙️', label: 'Réglages',            show: canAny(currentUser, 'escalation:read', 'plannedstop:read', 'learning:manage', 'role:read'), path: '/admin/settings' },
    { id: 'system-health',    icon: '🔒', label: 'Santé Système',       show: can(currentUser, 'systemhealth:read'), path: '/system-health' },
  ].filter(item => item.show)

  if (screensaver) {
    return (
      <div onClick={() => setScreensaver(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: '#000', zIndex: 9999, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <img src="/excubia-logo.jpg" alt="Excubia" style={{ maxWidth: '60%', maxHeight: '60%', objectFit: 'contain', filter: 'drop-shadow(0 0 30px rgba(0,229,255,0.4))' }} />
        <div style={{ marginTop: 24, fontSize: 36, fontWeight: 800, letterSpacing: 8, background: 'linear-gradient(90deg, #c8a84e, #f5d680, #c8a84e)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', animation: 'textGlow 3s ease-in-out infinite' }}>EXCUBIA</div>
        <div style={{ fontSize: 14, letterSpacing: 6, color: '#00e5ff', fontWeight: 600, marginTop: 8 }}>FACTORY AI SUPERVISOR</div>
        <div style={{ position: 'absolute', bottom: 30, color: '#4a5e80', fontSize: 12, animation: 'textGlow 2s ease-in-out infinite' }}>Cliquez ou bougez la souris pour revenir</div>
        <style>{`@keyframes textGlow { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`}</style>
      </div>
    )
    }
    if (!loggedIn) {
    return (
      <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 380, background: 'rgba(12,19,34,0.7)', backdropFilter: 'blur(20px)', border: '1px solid rgba(0,229,255,0.1)', borderRadius: 20, padding: 36, boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <div style={{ width: 70, height: 70, margin: '0 auto 12px', borderRadius: 8, overflow: 'hidden' }}>
              <img src="/excubia-logo.jpg" alt="Excubia" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 4, background: 'linear-gradient(90deg, #c8a84e, #f5d680, #c8a84e)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>EXCUBIA</div>
            <div style={{ fontSize: 10, letterSpacing: 2, color: C.cy, marginTop: 4 }}>FACTORY AI SUPERVISOR</div>
          </div>
          <Input label="Email" value={loginForm.email} onChange={v => setLoginForm({ ...loginForm, email: v })} placeholder="ahmed@excubia.ai" required />
          <Input label="Mot de passe" value={loginForm.password} onChange={v => setLoginForm({ ...loginForm, password: v })} type="password" placeholder="••••••••" required />
          {loginError && <div style={{ color: C.rd, fontSize: 12, marginBottom: 12, textAlign: 'center' }}>{loginError}</div>}
          <button onClick={handleLogin} style={{ width: '100%', padding: 12, background: C.cy, color: '#000', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', marginTop: 8 }}>Se connecter</button>
          <div style={{ textAlign: 'center', marginTop: 16 }}>
            <img src="/fixtronix-logo.png" alt="Fixtronix" style={{ width: '50%', opacity: 0.5, mixBlendMode: 'lighten' }} />
          </div>
        </div>
      </div>
    )
  }
     return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: `linear-gradient(135deg, ${C.bg} 0%, #0a1628 50%, ${C.bg} 100%)`, color: C.t, fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden' }}>
      {/* SIDEBAR */}
      <div style={{ width: window.innerWidth < 768 ? 60 : 230, background: 'rgba(12,19,34,0.8)', backdropFilter: 'blur(16px)', borderRight: '1px solid rgba(0,229,255,0.06)', display: 'flex', flexDirection: 'column', flexShrink: 0, transition: 'width 0.3s' }}>
       <div style={{ padding: '12px 16px 14px', borderBottom: `1px solid ${C.b}`, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ width: 80, height: 80, marginBottom: 4, borderRadius: 8, overflow: 'hidden' }}>
            <img src="/excubia-logo.jpg" alt="Excubia" style={{ width: '100%', height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 0 12px rgba(0,229,255,0.4))' }} />
          </div>
          <div style={{ fontSize: window.innerWidth < 768 ? 10 : 16, fontWeight: 800, letterSpacing: window.innerWidth < 768 ? 1 : 4, background: 'linear-gradient(90deg, #c8a84e, #f5d680, #c8a84e)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', textAlign: 'center' }}>{window.innerWidth < 768 ? 'EX' : 'EXCUBIA'}</div>
          {window.innerWidth >= 768 && <div style={{ fontSize: 8, letterSpacing: 2.5, color: C.cy, fontWeight: 600, marginTop: 1, textAlign: 'center' }}>FACTORY AI SUPERVISOR</div>}
        </div>
        <div style={{ flex: 1, padding: '8px 0', overflow: 'auto' }}>
          {menuItems.map(item => {
            // Active check: an item is active when the URL either matches its
            // path exactly OR starts with it (so /admin/machines/edit still
            // highlights the "Gestion Machines" entry). Dashboard is the
            // fallback when the URL is "/".
            const isActive = item.path ? (page === item.path || page.startsWith(item.path + '/')) : false
            return (
              <div key={item.id} onClick={() => item.path && navigate(item.path)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 16px', cursor: 'pointer',
                  background: isActive ? 'rgba(0,229,255,0.08)' : 'transparent', borderLeft: isActive ? `3px solid ${C.cy}` : '3px solid transparent', borderRadius: '0 8px 8px 0',
                  color: isActive ? C.cy : C.td, fontSize: 13, fontWeight: isActive ? 600 : 400, transition: 'all 0.15s' }}>
                <span style={{ fontSize: 15 }}>{item.icon}</span>
                <span style={{ display: window.innerWidth < 768 ? 'none' : 'inline' }}>{item.label}</span>
                {item.badge && item.badge > 0 ? <span style={{ marginLeft: 'auto', background: C.am, color: '#000', fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 10 }}>{item.badge}</span> : null}
              </div>
            )
          })}
        </div>
        <div style={{ padding: '12px 16px', borderTop: `1px solid ${C.b}`, fontSize: 11 }}>

           {/* Profil utilisateur */}
        <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.b}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: C.s2, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.cy, fontWeight: 700, fontSize: 14 }}>
              {currentUser?.name?.charAt(0) || '?'}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{currentUser?.name}</div>
              <div style={{ color: C.td, fontSize: 10 }}>
                {roleLabel[currentUser?.role || ''] || currentUser?.role}
                {/* Un CLIENT_ADMIN est verrouillé sur sa société : on l'affiche
                    au lieu d'un sélecteur, qui n'aurait qu'un seul choix. */}
                {currentUser?.company && ` • ${currentUser.company.name}`}
              </div>
            </div>
            <button onClick={handleLogout} style={{ background: 'none', border: 'none', color: C.td, fontSize: 14, cursor: 'pointer' }} title="Déconnexion">🚪</button>
          </div>
        </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: connected ? C.gn : C.rd }}></span>
            <span style={{ color: connected ? C.gn : C.rd }}>{connected ? 'Temps réel' : 'Déconnecté'}</span>
          </div>

          {lastUpdate && <div style={{ color: C.td, marginTop: 4 }}>MAJ: {lastUpdate}</div>}
         <div style={{ color: C.td, marginTop: 4 }}>Zones: {zones.length} • Machines: {machines.length}</div>
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.b}`, textAlign: 'center' }}>
            <div style={{ fontSize: 9, color: C.td, letterSpacing: 1, marginBottom: 6 }}>POWERED BY</div>
            <img src="/fixtronix-logo.png" alt="Fixtronix" style={{ width: '85%', objectFit: 'contain', opacity: 0.85, mixBlendMode: 'lighten' }} />
        </div>
      </div>
    </div>
      {/* MAIN */}
       <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '8px 12px', position: 'relative', minWidth: 0 }}>
        {/* Top Status Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, padding: '10px 16px', background: 'rgba(12,19,34,0.6)', backdropFilter: 'blur(12px)', borderRadius: 12, border: '1px solid rgba(0,229,255,0.08)' }}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ color: C.wh, fontSize: 14, fontWeight: 600, fontFamily: 'monospace' }}>{clock}</div>
            {/* Sélecteur de société — SUPER_ADMIN uniquement. Un CLIENT_ADMIN
                n'a rien à choisir, il ne voit donc rien ici. */}
            {superAdmin && (
              <CompanySelector companies={companies} value={selectedCompanyId} onChange={selectCompany} />
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: connected ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)', padding: '4px 12px', borderRadius: 20, border: `1px solid ${connected ? C.gn : C.rd}30` }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: connected ? C.gn : C.rd, animation: 'statusPulse 2s infinite' }}></span>
              <span style={{ color: connected ? C.gn : C.rd, fontSize: 11, fontWeight: 600 }}>{connected ? 'SYSTEM OK' : 'OFFLINE'}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {currentUser && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ color: C.td, fontSize: 11 }}>{currentUser.name}</span>
                <Badge text={currentUser.role} color={C.cy} />
              </div>
            )}
          </div>
        </div>
        {/* NOTIF-DISABLED: cloche + compteur. Le JSX est conservé tel quel,
            simplement conditionné — rallumer, c'est repasser le drapeau. */}
        {NOTIFICATIONS_ENABLED && (
         <div style={{ position: 'absolute', top: 22, right: 20, zIndex: 900 }}>
          <button onClick={() => { setShowNotifPanel(!showNotifPanel); if (!showNotifPanel) markAllRead() }}
            style={{ position: 'relative', background: C.s1, border: `1px solid ${C.b}`, borderRadius: '50%', width: 40, height: 40, cursor: 'pointer', color: C.t, fontSize: 18, fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            🔔
            {unreadCount > 0 && (
              <span style={{ position: 'absolute', top: -4, right: -4, background: C.rd, color: '#fff', fontSize: 10, fontWeight: 700, width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'pulse 1s infinite' }}>{unreadCount}</span>
            )}
          </button>
        </div>
        )}

        {/* NOTIF-DISABLED: panneau, « Tout effacer » compris. */}
        {NOTIFICATIONS_ENABLED && showNotifPanel && (
          <div style={{ position: 'absolute', top: 44, right: 0, width: 380, maxHeight: '70vh', background: C.s1, border: `1px solid ${C.b}`, borderRadius: 12, zIndex: 950, overflow: 'hidden', boxShadow: '0 8px 30px rgba(0,0,0,0.5)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderBottom: `1px solid ${C.b}` }}>
              <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 700 }}>🔔 Notifications</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={clearNotifications} style={{ background: 'none', border: 'none', color: C.td, fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>Tout effacer</button>
                <button onClick={() => setShowNotifPanel(false)} style={{ background: 'none', border: 'none', color: C.td, fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>
            </div>
            <div style={{ overflow: 'auto', maxHeight: 'calc(70vh - 50px)' }}>
              {notifications.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: C.td, fontSize: 13 }}>Aucune notification</div>
              )}
              {notifications.map(n => (
                <div key={n.id} style={{ padding: '10px 16px', borderBottom: `1px solid ${C.b}`, background: n.read ? 'transparent' : C.s2, transition: 'all 0.2s' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ fontSize: 13, color: n.type === 'error' ? C.rd : n.type === 'warning' ? C.am : C.gn, fontWeight: 600 }}>
                      {n.message}
                    </div>
                  </div>
                  <div style={{ fontSize: 10, color: C.td, marginTop: 4 }}>{timeAgo(n.time)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
       {/* Sleep banner shows only on non-detail routes. `page` is
           location.pathname, so we hide it on /machines/:id (any URL that
           starts with /machines/ followed by more path). */}
       {!page.startsWith('/machines/') && <SleepBanner machines={machines} onSelectMachine={setDetailMachineId} />}

       {/* Onboarding des Jetson détectés — SUPER_ADMIN uniquement. */}
       {superAdmin && detectedDevices.length > 0 && (
         <DetectedDevicesBanner devices={detectedDevices} onDismiss={dismissDevice} onConfigure={() => navigate('/admin/jetsons')} />
       )}

       {/*
         React Router now owns page selection. Every <Route> is a URL. The
         previous `{page === 'X' && <X />}` cascade was replaced 1:1 with a
         <Route path="/X" element={<X />} />. Two new things:
           - `/machines/:id` renders MachineDetailPage — atteint depuis le
             dashboard, la bannière sommeil ou la table d'administration.
           - `/` redirects to `/dashboard` (Navigate replace= keeps history clean).
         Route props still come from the App-level data (machines, tickets, etc.).
       */}
       <Routes>
         <Route path="/" element={<Navigate to="/dashboard" replace />} />
         <Route path="/dashboard" element={
           <DashboardPage
             machines={machines} tickets={tickets} events={events}
             openTickets={openTickets} errorMachines={errorMachines} zones={zones}
             onSelectMachine={setDetailMachineId}
             selectedCompanyId={selectedCompanyId}
             onOpenAnalytics={() => navigate('/analytics')}
             superAdmin={superAdmin}
           />
         } />
         {/* La liste globale de machines a disparu ; le détail temps réel
             reste, atteint depuis le dashboard, la bannière sommeil ou la
             table d'administration. Un ancien signet /machines n'aboutit donc
             pas nulle part : il tombe sur la table. */}
         <Route path="/machines" element={<Navigate to="/admin/machines" replace />} />
         <Route path="/machines/:machineId" element={
           <MachineDetailRoute machines={machines} tickets={tickets} events={events} loadData={loadData} />
         } />
         <Route path="/tickets" element={
           <TicketsTablePage
             tickets={tickets}
             selectedCompanyId={selectedCompanyId}
             liveKey={ordersLiveKey}
           />
         } />
         <Route path="/my-activity" element={<MyActivityPage tickets={tickets} user={currentUser} />} />
         <Route path="/validations" element={
           <RequireRole allowed={canAny(currentUser, 'validation:read-all', 'validation:read')}>
             <ValidationRequestsPage currentUser={currentUser} selectedCompanyId={selectedCompanyId} />
           </RequireRole>
         } />
         {/* Route-guards front : défense en profondeur, purement UX. Le
             serveur refuse déjà ces routes (403) ; on évite simplement
             d'afficher une page incapable de charger quoi que ce soit. */}
         <Route path="/admin/companies" element={
           <RequireRole allowed={superAdmin}>
             <AdminCompaniesPage companies={companies} selectedCompanyId={selectedCompanyId} onSelectCompany={selectCompany} onRefresh={loadData} />
           </RequireRole>
         } />
         <Route path="/admin/zones" element={
           <RequireRole allowed={can(currentUser, 'zone:read')}>
             <AdminZonesPage zoneList={zoneList} currentUser={currentUser} selectedCompanyId={selectedCompanyId} onRefresh={loadData} />
           </RequireRole>
         } />
         <Route path="/admin/jetsons" element={
           <RequireRole allowed={can(currentUser, 'jetson:read')}>
             <JetsonsTablePage currentUser={currentUser} companies={companies} selectedCompanyId={selectedCompanyId} onRefresh={loadData} />
           </RequireRole>
         } />
         <Route path="/admin/settings" element={
           <RequireRole allowed={canAny(currentUser, 'escalation:read', 'plannedstop:read', 'learning:manage', 'role:read')}>
             <SettingsPage
               currentUser={currentUser}
               selectedCompanyId={selectedCompanyId}
               companyName={activeCompanyName}
               machines={machines}
               staff={users}
               plannedStops={plannedStops}
               onRefresh={loadData}
             />
           </RequireRole>
         } />
         <Route path="/admin/machines" element={
           <RequireRole allowed={can(currentUser, 'machine:read')}>
             <MachinesTablePage machines={machines} zoneList={zoneList} staff={users} tickets={tickets} currentUser={currentUser} selectedCompanyId={selectedCompanyId} onRefresh={loadData} />
           </RequireRole>
         } />
         <Route path="/admin/users" element={
           <RequireRole allowed={can(currentUser, 'user:read')}>
             <StaffTablePage users={users} zoneList={zoneList} currentUser={currentUser} selectedCompanyId={selectedCompanyId} onRefresh={loadData} />
           </RequireRole>
         } />
         {/* Éditeur détaillé des niveaux d'escalade — atteint depuis la
             section Escalade des Réglages, pas depuis le menu : on y va pour
             une règle précise, jamais « pour voir ». */}
         <Route path="/admin/escalation" element={
           <RequireRole allowed={can(currentUser, 'escalation:read')}>
             <AdminEscalationPage rules={rules} users={users} machines={machines} zones={zones} onRefresh={loadData} />
           </RequireRole>
         } />
         {/* Les arrêts planifiés vivent maintenant dans Réglages. */}
         <Route path="/admin/stops" element={<Navigate to="/admin/settings" replace />} />
         <Route path="/analytics" element={
           <AnalyticsPage
             machines={machines}
             users={users}
             selectedCompanyId={selectedCompanyId}
             companyName={activeCompanyName}
           />
         } />
         <Route path="/admin/knowledge" element={<AdminKnowledgePage selectedCompanyId={selectedCompanyId} />} />
         <Route path="/system-health" element={
           <RequireRole allowed={can(currentUser, 'systemhealth:read')}>
             <SystemHealthPage />
           </RequireRole>
         } />
         {/* catch-all: unknown URL → dashboard (equivalent of a soft 404). */}
         <Route path="*" element={<Navigate to="/dashboard" replace />} />
       </Routes>
      </div>

      {/*
        La modale est montée ICI, et non dans DashboardPage, pour réutiliser
        l'adaptateur que `MachineDetailRoute` applique déjà : recherche de la
        machine, filtrage des tickets et événements, et branchement de
        wake / extend / reset sur `loadData`. Le descendre d'un étage aurait
        dupliqué cette logique — et les deux copies auraient divergé.
      */}
      {(() => {
        if (detailMachineId === null) return null
        const m = machines.find(x => x.id === detailMachineId)
        // La machine a pu disparaître entre l'ouverture et un rechargement des
        // données : on referme plutôt que d'afficher une fenêtre vide.
        if (!m) return null
        return (
          <Modal open title={`🏭 ${m.name}`} width={1100} onClose={() => setDetailMachineId(null)}>
            <MachineDetailContent
              variant="modal"
              machine={m}
              tickets={tickets.filter(t => t.machine?.id === m.id)}
              events={events.filter(e => e.machine?.id === m.id)}
              onWake={async () => {
                await api.post(`/machines/${m.id}/wake`, { method: 'ADMIN_DASHBOARD' })
                await loadData()
              }}
              onExtend={async (minutes: number) => {
                await api.post(`/machines/${m.id}/wake-extend`, { additionalMinutes: minutes })
                await loadData()
              }}
              onReset={async () => {
                await api.post(`/machines/${m.id}/reset`)
                await loadData()
              }}
            />
          </Modal>
        )
      })()}

      <style>{`
        @keyframes logoSpin { 0% { transform: rotateY(0deg); } 100% { transform: rotateY(360deg); } }
        @keyframes logoPulse { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.8; } }
        @keyframes glowPulse { 0%, 100% { box-shadow: 0 0 5px rgba(0,229,255,0.2); } 50% { box-shadow: 0 0 20px rgba(0,229,255,0.4); } }
        @keyframes statusPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.7; transform: scale(1.3); } }
        @keyframes slideIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes countUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        .glass { background: rgba(12,19,34,0.6) !important; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid rgba(0,229,255,0.08) !important; }
        .glass:hover { border-color: rgba(0,229,255,0.2) !important; }
        .glow-cyan { box-shadow: 0 0 15px rgba(0,229,255,0.15); }
        .glow-green { box-shadow: 0 0 15px rgba(16,185,129,0.15); }
        .glow-red { box-shadow: 0 0 15px rgba(239,68,68,0.15); }
        .glow-amber { box-shadow: 0 0 15px rgba(245,158,11,0.15); }
      `}</style>
    </div>
  )
}

/**
 * Garde de route côté front.
 *
 * ⚠️ Confort d'affichage, pas sécurité : le serveur reste la source de vérité
 * et refuse de lui-même (401 / 403 / 404) tout ce qui n'est pas permis. Ceci
 * évite juste d'ouvrir une page qui ne pourrait rien charger — et de laisser
 * croire, via une URL tapée à la main, qu'une capacité existe.
 */
function RequireRole({ allowed, children }: { allowed: boolean; children: React.ReactNode }) {
  if (!allowed) return <Navigate to="/dashboard" replace />
  return <>{children}</>
}

/**
 * MachineDetailRoute — adapter between the `/machines/:machineId` URL and the
 * MachineDetailPage component.
 *
 * useParams() reads the URL segment (":machineId" becomes params.machineId).
 * The parent App still owns the data (machines/tickets/events arrays + the
 * loadData refresher) and passes them in as props, so this component is a
 * thin URL-aware shim, not a duplicate data source.
 *
 * If the URL points at a machine that doesn't exist in `machines` (e.g. after
 * a delete, or a bookmark for a decommissioned machine), we bounce back to
 * /machines — better UX than a blank page.
 */
function MachineDetailRoute({ machines, tickets, events, loadData }: {
  machines: Machine[]; tickets: Ticket[]; events: Event[]; loadData: () => Promise<void>
}) {
  const { machineId } = useParams<{ machineId: string }>()
  const navigate = useNavigate()
  const machine = machines.find(m => m.id === machineId)
  // Repli sur le dashboard et non sur la table d'administration : un
  // technicien arrive ici depuis le dashboard, et /admin/machines le
  // renverrait aussitôt ailleurs.
  if (!machine) return <Navigate to="/dashboard" replace />
  return (
    <MachineDetailPage
      machine={machine}
      tickets={tickets.filter(t => t.machine?.id === machineId)}
      events={events.filter(e => e.machine?.id === machineId)}
      onBack={() => navigate('/dashboard')}
      onWake={async () => {
        await api.post(`/machines/${machineId}/wake`, { method: 'ADMIN_DASHBOARD' })
        await loadData()
      }}
      onExtend={async (minutes: number) => {
        await api.post(`/machines/${machineId}/wake-extend`, { additionalMinutes: minutes })
        await loadData()
      }}
      onReset={async () => {
        await api.post(`/machines/${machineId}/reset`)
        await loadData()
      }}
    />
  )
}
