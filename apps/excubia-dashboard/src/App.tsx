import React, { useState, useEffect, useCallback } from 'react'
import { API } from './config'
import { C } from './constants/colors'
import { api } from './services/apiClient'
import { socket } from './services/socket'
import { Badge } from './components/ui/Badge'
import { Input } from './components/ui/Input'
import { SleepBanner } from './components/SleepBanner'
import { DashboardPage } from './pages/DashboardPage'
import { MachinesViewPage } from './pages/MachinesViewPage'
import { TicketsViewPage } from './pages/TicketsViewPage'
import { EventsViewPage } from './pages/EventsViewPage'
import { TimelinePage } from './pages/TimelinePage'
import { MyActivityPage } from './pages/MyActivityPage'
import { AdminMachinesPage } from './pages/AdminMachinesPage'
import { AdminUsersPage } from './pages/AdminUsersPage'
import { AdminEscalationPage } from './pages/AdminEscalationPage'
import { AdminStopsPage } from './pages/AdminStopsPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { AdminKnowledgePage } from './pages/AdminKnowledgePage'
import { SystemHealthPage } from './pages/SystemHealthPage'
import { MachineDetailPage } from './pages/MachineDetailPage'
import type { Machine, User, Ticket, Event, EscalationRule, PlannedStop } from './types/domain'

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false)
  const [currentUser, setCurrentUser] = useState<{ id: string; name: string; email: string; role: string; zone: string } | null>(null)
  const [loginForm, setLoginForm] = useState({ email: '', password: '' })
  const [loginError, setLoginError] = useState('')
  const [token, setToken] = useState(localStorage.getItem('excubia_token') || '')

  // Auto-login si token existe
  useEffect(() => {
    if (token) {
      fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => { if (!r.ok) throw new Error(); return r.json() })
        .then(user => { setCurrentUser(user); setLoggedIn(true) })
        .catch(() => { localStorage.removeItem('excubia_token'); setToken(''); setLoggedIn(false) })
    }
  }, [token])

  const handleLogin = async () => {
    try {
      setLoginError('')
      const r = await fetch(`${API}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm)
      })
      if (!r.ok) throw new Error('Email ou mot de passe incorrect')
      const data = await r.json()
      localStorage.setItem('excubia_token', data.token)
      setToken(data.token)
      setCurrentUser(data.user)
      setLoggedIn(true)
    } catch (e: any) { setLoginError(e.message) }
  }

  const handleLogout = () => {
    localStorage.removeItem('excubia_token')
    setToken('')
    setCurrentUser(null)
    setLoggedIn(false)
  }
  const [page, setPage] = useState('dashboard')
  const [clock, setClock] = useState(new Date().toLocaleTimeString())
  useEffect(() => { const t = setInterval(() => setClock(new Date().toLocaleTimeString()), 1000); return () => clearInterval(t) }, [])
  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(null)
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
  const [machines, setMachines] = useState<Machine[]>([])
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [events, setEvents] = useState<Event[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [rules, setRules] = useState<EscalationRule[]>([])
  const [plannedStops, setPlannedStops] = useState<PlannedStop[]>([])

  const loadData = useCallback(async () => {
    try {
      const [m, t, e, u, r, ps] = await Promise.all([
        api.get('/machines'), api.get('/tickets'), api.get('/events?limit=50'),
        api.get('/users').catch(() => []),
        api.get('/escalation/rules').catch(() => []),
        api.get('/escalation/planned-stops').catch(() => []),
      ])
      setMachines(m); setTickets(t); setEvents(e); setUsers(u); setRules(r); setPlannedStops(ps)
    } catch (err) { console.error(err) }
  }, [])

  useEffect(() => { loadData() }, [loadData])

 useEffect(() => {

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))

    socket.on('machine:update', (m: Machine) => {
      setMachines(prev => prev.map(x => x.id === m.id ? m : x))
      setLastUpdate(new Date().toLocaleTimeString())
      if (m.status === 'ERROR') {
        addNotification('error', `🔴 ${m.name} — Machine en ERREUR`)
        playSound('error')
      } else if (m.status === 'RUNNING') {
        addNotification('success', `✅ ${m.name} — De retour en production`)
      }
    })

    socket.on('event:new', (e: Event) => {
      setEvents(prev => [e, ...prev].slice(0, 50))
      setLastUpdate(new Date().toLocaleTimeString())
      if (e.state === 'ERROR' || e.state === 'RED' || e.state === 'OVERCURRENT' || e.state === 'ANOMALY') {
        addNotification('warning', `⚠️ ${e.machine?.name} — ${e.sensorType} ${e.state}`)
        playSound('warning')
      }
    })

    socket.on('ticket:new', (t: Ticket) => {
      setTickets(prev => [t, ...prev])
      setLastUpdate(new Date().toLocaleTimeString())
      addNotification('error', `🎫 Nouveau ticket — ${t.machine?.name} ${t.errorCode ? '#' + t.errorCode : ''}`)
      playSound('error')
    })

    socket.on('ticket:update', (t: Ticket) => {
      setTickets(prev => prev.map(x => x.id === t.id ? t : x))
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
    return () => { socket.removeAllListeners() }
  }, [])

  // Extraire les zones uniques depuis les machines
  const addNotification = (type: string, message: string) => {
    setNotifications(prev => [{ id: Date.now().toString(), type, message, time: new Date(), read: false }, ...prev].slice(0, 50))
  }

  const playSound = (type: string) => {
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

  const timeAgo = (date: Date) => {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
    if (seconds < 60) return `il y a ${seconds}s`
    if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)}min`
    return `il y a ${Math.floor(seconds / 3600)}h`
  }

  const zones = [...new Set(machines.map(m => m.zone).filter(Boolean))].sort()
  const openTickets = tickets.filter(t => !['CLOSED', 'VERIFIED'].includes(t.status))
  const errorMachines = machines.filter(m => m.status === 'ERROR')

  const isAdmin = currentUser?.role === 'ADMIN'
  const isSupervisor = currentUser?.role === 'SUPERVISOR' || isAdmin
  const isController = currentUser?.role === 'CONTROLLER' || isSupervisor

  const menuItems = [
    { id: 'dashboard', icon: '📊', label: 'Dashboard', show: true },
    { id: 'machines-view', icon: '🏭', label: 'Machines', show: true },
    { id: 'tickets-view', icon: '🎫', label: 'Tickets', badge: openTickets.length, show: true },
    { id: 'events-view', icon: '📡', label: 'Événements', show: true },
    { id: 'my-activity', icon: '👤', label: 'Mon activité', show: currentUser?.role === 'TECHNICIAN' },
    { id: 'timeline-view', icon: '📜', label: 'Timeline', show: true },
    { id: 'divider1', icon: '', label: 'ADMINISTRATION', show: isAdmin },
    { id: 'admin-machines', icon: '⚙️', label: 'Gestion Machines', show: isAdmin },
    { id: 'admin-users', icon: '👥', label: 'Utilisateurs', show: isAdmin },
    { id: 'admin-escalation', icon: '📢', label: 'Escalade', show: isAdmin },
    { id: 'admin-stops', icon: '📅', label: 'Arrêts Planifiés', show: isSupervisor },
    { id: 'analytics', icon: '📊', label: 'Analytics', show: isSupervisor },
    { id: 'admin-knowledge', icon: '📚', label: 'Base Connaissances', show: isController },
    { id: 'divider2', icon: '', label: 'FIXTRONIX', show: isAdmin },
    { id: 'system-health', icon: '🔒', label: 'Santé Système', show: isAdmin },

  ].filter(item => item.show)

  if (screensaver) {
    return (
      <div onClick={() => setScreensaver(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: '#000', zIndex: 9999, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <video autoPlay loop muted playsInline style={{ maxWidth: '60%', maxHeight: '60%', objectFit: 'contain', filter: 'drop-shadow(0 0 30px rgba(0,229,255,0.4))' }}>
          <source src="/excubia-logo.mp4" type="video/mp4" />
        </video>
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
              <video autoPlay loop muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain' }}>
                <source src="/excubia-logo.mp4" type="video/mp4" />
              </video>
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
            <video autoPlay loop muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 0 12px rgba(0,229,255,0.4))' }}>
              <source src="/excubia-logo.mp4" type="video/mp4" />
            </video>
          </div>
          <div style={{ fontSize: window.innerWidth < 768 ? 10 : 16, fontWeight: 800, letterSpacing: window.innerWidth < 768 ? 1 : 4, background: 'linear-gradient(90deg, #c8a84e, #f5d680, #c8a84e)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', textAlign: 'center' }}>{window.innerWidth < 768 ? 'EX' : 'EXCUBIA'}</div>
          {window.innerWidth >= 768 && <div style={{ fontSize: 8, letterSpacing: 2.5, color: C.cy, fontWeight: 600, marginTop: 1, textAlign: 'center' }}>FACTORY AI SUPERVISOR</div>}
        </div>
        <div style={{ flex: 1, padding: '8px 0', overflow: 'auto' }}>
          {menuItems.map(item => {
            if (item.id.startsWith('divider')) return (
              <div key={item.id} style={{ padding: '12px 16px 4px', fontSize: 10, fontWeight: 700, color: C.td, letterSpacing: 1.5 }}>{item.label}</div>
            )
            const isActive = page === item.id
            return (
              <div key={item.id} onClick={() => setPage(item.id)}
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
              <div style={{ color: C.td, fontSize: 10 }}>{currentUser?.role}</div>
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
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <div style={{ color: C.wh, fontSize: 14, fontWeight: 600, fontFamily: 'monospace' }}>{clock}</div>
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
        {/* Barre de notification en haut */}
         <div style={{ position: 'absolute', top: 22, right: 20, zIndex: 900 }}>
          <button onClick={() => { setShowNotifPanel(!showNotifPanel); if (!showNotifPanel) markAllRead() }}
            style={{ position: 'relative', background: C.s1, border: `1px solid ${C.b}`, borderRadius: '50%', width: 40, height: 40, cursor: 'pointer', color: C.t, fontSize: 18, fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            🔔
            {unreadCount > 0 && (
              <span style={{ position: 'absolute', top: -4, right: -4, background: C.rd, color: '#fff', fontSize: 10, fontWeight: 700, width: 18, height: 18, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'pulse 1s infinite' }}>{unreadCount}</span>
            )}
          </button>
        </div>

        {/* Panneau notifications */}
        {showNotifPanel && (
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
       {!selectedMachineId && <SleepBanner machines={machines} onSelectMachine={setSelectedMachineId} />}
       {selectedMachineId && <MachineDetailPage
          machine={machines.find(m => m.id === selectedMachineId)!}
          tickets={tickets.filter(t => t.machine?.id === selectedMachineId)}
          events={events.filter(e => e.machine?.id === selectedMachineId)}
          onBack={() => setSelectedMachineId(null)}
          onWake={async () => {
            await api.post(`/machines/${selectedMachineId}/wake`, { method: 'ADMIN_DASHBOARD' })
            await loadData()
          }}
          onExtend={async (minutes: number) => {
            await api.post(`/machines/${selectedMachineId}/wake-extend`, { additionalMinutes: minutes })
            await loadData()
          }}
        />}
        {!selectedMachineId && <>
       {page === 'dashboard' && <DashboardPage machines={machines} tickets={tickets} events={events} openTickets={openTickets} errorMachines={errorMachines} zones={zones} onSelectMachine={setSelectedMachineId} />}
        {page === 'machines-view' && <MachinesViewPage machines={machines} zones={zones} onSelectMachine={setSelectedMachineId} />}
        {page === 'tickets-view' && <TicketsViewPage tickets={tickets} />}
        {page === 'events-view' && <EventsViewPage events={events} />}
        {page === 'timeline-view' && <TimelinePage events={events} tickets={tickets} machines={machines} />}
        {page === 'my-activity' && <MyActivityPage tickets={tickets} user={currentUser} />}
        {page === 'admin-machines' && <AdminMachinesPage machines={machines} zones={zones} onRefresh={loadData} />}
        {page === 'admin-users' && <AdminUsersPage users={users} zones={zones} onRefresh={loadData} />}
        {page === 'admin-escalation' && <AdminEscalationPage rules={rules} users={users} machines={machines} zones={zones} onRefresh={loadData} />}
        {page === 'admin-stops' && <AdminStopsPage plannedStops={plannedStops} machines={machines} onRefresh={loadData} />}
        {page === 'analytics' && <AnalyticsPage machines={machines} users={users} />}
        {page === 'admin-knowledge' && <AdminKnowledgePage />}
        {page === 'system-health' && <SystemHealthPage />}
        </>}
      </div>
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
