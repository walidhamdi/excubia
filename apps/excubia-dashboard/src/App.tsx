import React, { useState, useEffect, useCallback } from 'react'
import { io } from 'socket.io-client'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
// ============================================
// TYPES
// ============================================
type Machine = {
  id: string; name: string; brand: string; type: string; zone: string; line: string; status: string; config: any; createdAt: string;
  learningMode?: 'SHADOW' | 'VALIDATION' | 'ACTIVE';
  learningStartedAt?: string;
  learningDurationDays?: number;
  shadowEventsCount?: number;
  shadowCyclesObserved?: number;
  sleepMode?: boolean;
  sleepReason?: string | null;
  sleepStartedAt?: string | null;
  sleepDurationMinutes?: number;
  sleepExpectedEndAt?: string | null;
  sleepAutoWake?: boolean;
  sleepWokeAt?: string | null;
  sleepStartedBy?: string | null;
  sleepStartedFrom?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE' | null;
  wakeMode?: 'NONE' | 'PENDING' | 'DONE';
  wakePendingSince?: string | null;
  wakeMethod?: 'ADMIN_DASHBOARD' | 'TECH_JETSON' | 'TECH_MOBILE' | 'AUTO_TIMEOUT' | 'AUTO_ACTIVITY' | 'ADMIN_EXTEND' | null;
  wakeBy?: string | null;
}
type User = {
  id: string; name: string; email: string; phone: string; role: string; zone: string; skills: string[]; isActive: boolean
}
type Ticket = {
  id: string; status: string; priority: string; description: string; errorCode: string; createdAt: string;
  machine: Machine; assignedTo: User | null; verificationStatus: string | null; inconsistencyDetected: boolean;
  report: string | null; actionTaken: string | null; resolvedAt: string | null; closedAt: string | null
}
type Event = {
  id: string; sensorType: string; state: string; data: any; createdAt: string; machine: Machine
}
type EscalationRule = {
  id: string; name: string; zone: string; machineType: string; brand: string; priority: string; isDefault: boolean; isActive: boolean; levels: EscalationLevel[]
}
type EscalationLevel = {
  id: string; name: string; level: number; delayMinutes: number; channels: string[]; users: any[]
}
type PlannedStop = {
  id: string; machineId: string; type: string; description: string; startAt: string; endAt: string; isRecurring: boolean; machine: Machine
}
type KnowledgeEntry = {
  id: string; errorCode: string; machineType: string; brand: string; title: string; symptoms: string[];
  causes: string[]; solutions: string[]; avgRepairTime: number; occurrences: number; partsNeeded: string[];
  validatedBy?: string; lastValidatedAt?: string; createdAt?: string;
}

// ============================================
// CONFIG
// ============================================
const API = 'http://localhost:3001'
const socket = io(API)
;(window as any).socket = socket

// ============================================
// COLORS
// ============================================
const C = {
  bg: '#050a12', s1: '#0c1322', s2: '#131d33', s3: '#1a2744',
  b: '#1c2e50', cy: '#00e5ff', pu: '#8b5cf6', am: '#f59e0b',
  rd: '#ef4444', gn: '#10b981', pk: '#ec4899', wh: '#f1f5f9',
  t: '#cbd5e1', td: '#4a5e80'
}

const statusColor: Record<string, string> = {
  RUNNING: C.gn, IDLE: C.am, ERROR: C.rd, OFF: C.td, MAINTENANCE: C.pu, PLANNED_STOP: '#6366f1'
}
const priorityColor: Record<string, string> = {
  LOW: C.td, MEDIUM: C.am, HIGH: '#f97316', CRITICAL: C.rd
}
const ticketStatusColor: Record<string, string> = {
  OPEN: C.am, ASSIGNED: '#3b82f6', IN_PROGRESS: C.pu,
  RESOLVED: '#06b6d4', VERIFIED: C.gn, CLOSED: C.td, REOPENED: C.rd
}
const sensorIcon: Record<string, string> = {
  CURRENT: '⚡', VIBRATION: '📳', TOWER: '🚦', VISION: '📷',
  TEMPERATURE: '🌡️', FORCE: '💪', THERMAL_CAM: '🔥', SOUND: '🔊', CUSTOM: '📡'
}

// ============================================
// COMPONENTS
// ============================================
const Badge = ({ text, color }: { text: string; color: string }) => (
  <span style={{ background: `${color}15`, color, padding: '3px 10px', borderRadius: 20, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, border: `1px solid ${color}25`, textShadow: `0 0 10px ${color}30` }}>{text}</span>
)

const Card = ({ children, style, onClick, glow, className }: { children: React.ReactNode; style?: React.CSSProperties; onClick?: () => void; glow?: string; className?: string }) => (
  <div onClick={onClick} className={`glass ${glow ? `glow-${glow}` : ''} ${className || ''}`}
    style={{ background: 'rgba(12,19,34,0.6)', backdropFilter: 'blur(12px)', border: `1px solid rgba(0,229,255,0.08)`, borderRadius: 14, padding: 20, transition: 'all 0.3s', cursor: onClick ? 'pointer' : 'default', animation: 'slideIn 0.4s ease-out', ...style }}
    onMouseEnter={onClick ? (e) => { (e.currentTarget as HTMLElement).style.borderColor = 'rgba(0,229,255,0.25)'; (e.currentTarget as HTMLElement).style.transform = 'translateY(-3px)'; (e.currentTarget as HTMLElement).style.boxShadow = '0 8px 25px rgba(0,0,0,0.3)' } : undefined}
    onMouseLeave={onClick ? (e) => { (e.currentTarget as HTMLElement).style.borderColor = 'rgba(0,229,255,0.08)'; (e.currentTarget as HTMLElement).style.transform = 'translateY(0)'; (e.currentTarget as HTMLElement).style.boxShadow = 'none' } : undefined}>
    {children}
  </div>
)

const StatCard = ({ label, value, color, icon, trend, max }: { label: string; value: number | string; color: string; icon?: string; trend?: string; max?: number }) => {
  const numValue = typeof value === 'number' ? value : parseInt(String(value)) || 0
  const percentage = max ? Math.min((numValue / max) * 100, 100) : null

  return (
    <Card style={{ position: 'relative', overflow: 'hidden', borderTop: `2px solid ${color}` }}>
      <div style={{ position: 'absolute', top: -15, right: -15, fontSize: 60, opacity: 0.04 }}>{icon}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <div style={{ color: C.td, fontSize: 10, marginBottom: 8, textTransform: 'uppercase' as const, letterSpacing: 1.5, fontWeight: 600 }}>{label}</div>
          <div style={{ color, fontSize: 32, fontWeight: 800, lineHeight: 1, animation: 'countUp 0.6s ease-out' }}>{value}</div>
          {trend && <div style={{ color: trend.startsWith('+') || trend.startsWith('↑') ? C.gn : trend.startsWith('-') || trend.startsWith('↓') ? C.rd : C.td, fontSize: 11, marginTop: 8, fontWeight: 600 }}>{trend}</div>}
        </div>
        {percentage !== null ? (
          <svg width="48" height="48" viewBox="0 0 48 48" style={{ marginTop: -4 }}>
            <circle cx="24" cy="24" r="20" fill="none" stroke={C.s2} strokeWidth="4" />
            <circle cx="24" cy="24" r="20" fill="none" stroke={color} strokeWidth="4"
              strokeDasharray={`${percentage * 1.256} 999`} strokeLinecap="round"
              transform="rotate(-90 24 24)" style={{ transition: 'stroke-dasharray 1s ease-out' }} />
            <text x="24" y="24" textAnchor="middle" dominantBaseline="middle" fill={color} fontSize="10" fontWeight="700">
              {Math.round(percentage)}%
            </text>
          </svg>
        ) : (
          <div style={{ fontSize: 28, opacity: 0.4 }}>{icon}</div>
        )}
      </div>
    </Card>
  )
}

const Input = ({ label, value, onChange, type = 'text', placeholder, required }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; required?: boolean
}) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 4, fontWeight: 500 }}>
      {label} {required && <span style={{ color: C.rd }}>*</span>}
    </label>
    <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, fontFamily: 'inherit', outline: 'none' }} />
  </div>
)

const Select = ({ label, value, onChange, options, required }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; required?: boolean
}) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 4, fontWeight: 500 }}>
      {label} {required && <span style={{ color: C.rd }}>*</span>}
    </label>
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, fontFamily: 'inherit', outline: 'none' }}>
      <option value="">-- Sélectionner --</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
)

const MultiSelect = ({ label, selected, options, onChange }: {
  label: string; selected: string[]; options: { value: string; label: string }[]; onChange: (v: string[]) => void
}) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 6, fontWeight: 500 }}>{label}</label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map(o => {
        const isOn = selected.includes(o.value)
        return (
          <button key={o.value} onClick={() => onChange(isOn ? selected.filter(s => s !== o.value) : [...selected, o.value])}
            style={{ padding: '5px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none',
              background: isOn ? C.cy : C.s2, color: isOn ? '#000' : C.td, transition: 'all 0.15s' }}>
            {o.label}
          </button>
        )
      })}
    </div>
  </div>
)

const Btn = ({ children, onClick, color = C.cy, variant = 'filled', size = 'md', disabled }: {
  children: React.ReactNode; onClick: () => void; color?: string; variant?: 'filled' | 'outline' | 'ghost'; size?: 'sm' | 'md'; disabled?: boolean
}) => (
  <button onClick={onClick} disabled={disabled} style={{
    padding: size === 'sm' ? '4px 10px' : '8px 16px', fontSize: size === 'sm' ? 11 : 13,
    fontWeight: 600, borderRadius: 6, cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
    border: variant === 'outline' ? `1px solid ${color}` : 'none',
    background: variant === 'filled' ? color : 'transparent', color: variant === 'filled' ? '#fff' : color,
    opacity: disabled ? 0.5 : 1, transition: 'all 0.2s',
  }}>{children}</button>
)

const Modal = ({ title, open, onClose, children, width }: {
  title: string; open: boolean; onClose: () => void; children: React.ReactNode; width?: number
}) => {
  if (!open) return null
  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 12, padding: 24, width: width || 480, maxWidth: '95vw', maxHeight: '85vh', overflow: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h3 style={{ color: C.wh, fontSize: 17, fontWeight: 700 }}>{title}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.td, fontSize: 20, cursor: 'pointer' }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

const EmptyState = ({ icon, text }: { icon: string; text: string }) => (
  <div style={{ textAlign: 'center', padding: 40, color: C.td }}>
    <div style={{ fontSize: 32, marginBottom: 8 }}>{icon}</div>
    <div style={{ fontSize: 14 }}>{text}</div>
  </div>
)

const SectionHeader = ({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, minHeight: 20 }}>
    <div>
      <h2 style={{ color: C.wh, fontSize: 20, fontWeight: 700 }}>{title}</h2>
      {subtitle && <p style={{ color: C.td, fontSize: 13, marginTop: 2 }}>{subtitle}</p>}
    </div>
    {action}
  </div>
)

// ============================================
// API
// ============================================
const api = {
  get: async (path: string) => {
    const r = await fetch(`${API}${path}`);
    const data = await r.json();
    // Patcher les URLs localhost vers l'IP du serveur pour accessibilité
    const serverHost = API.replace('http://', '').replace(':3001', '')
    const patchUrls = (obj: any) => {
      if (Array.isArray(obj)) {
        obj.forEach(patchUrls)
      } else if (obj && typeof obj === 'object') {
        if (Array.isArray(obj.reportImages)) {
          obj.reportImages = obj.reportImages.map((p: string) => typeof p === 'string' ? p.replace('localhost:9000', `${serverHost}:9000`) : p)
        }
        if (typeof obj.reportAudio === 'string') {
          obj.reportAudio = obj.reportAudio.replace('localhost:9000', `${serverHost}:9000`)
        }
        Object.values(obj).forEach(patchUrls)
      }
    }
    patchUrls(data)
    return data
  },
  post: async (path: string, data: any) => { const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); return r.json() },
  put: async (path: string, data: any) => { const r = await fetch(`${API}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); return r.json() },
  del: async (path: string) => { const r = await fetch(`${API}${path}`, { method: 'DELETE' }); return r.json() },
}

// ============================================
// MAIN APP
// ============================================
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
    } catch (e) {}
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
// ============================================
// SLEEP STATE — fonction utilitaire pour savoir l'état sommeil
// ============================================
type SleepState = 'none' | 'sleeping' | 'overdue'

function getSleepState(machine: Machine): SleepState {
  if (!machine.sleepMode) return 'none'
  if (!machine.sleepExpectedEndAt) return 'sleeping'
  const end = new Date(machine.sleepExpectedEndAt).getTime()
  return end < Date.now() ? 'overdue' : 'sleeping'
}

// ============================================
// SLEEP BANNER — bandeau global si machines en sommeil
// ============================================
function SleepBanner({ machines, onSelectMachine }: { machines: Machine[]; onSelectMachine: (id: string) => void }) {
  const [tick, setTick] = useState(0)

  // Refresh toutes les 30s pour mettre à jour les compte à rebours
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30000)
    return () => clearInterval(t)
  }, [])

  const sleepingMachines = machines.filter(m => m.sleepMode)
  if (sleepingMachines.length === 0) return null

  // Helper pour formater le temps restant
  const formatRemaining = (m: Machine): { text: string; expired: boolean } => {
    if (!m.sleepExpectedEndAt) return { text: '∞ Manuel', expired: false }
    const remainingMs = new Date(m.sleepExpectedEndAt).getTime() - Date.now()
    if (remainingMs <= 0) {
      const overMin = Math.abs(Math.round(remainingMs / 60000))
      return { text: `DÉPASSÉ +${overMin}min`, expired: true }
    }
    const remainingMin = Math.round(remainingMs / 60000)
    const h = Math.floor(remainingMin / 60)
    const m_ = remainingMin % 60
    return { text: h > 0 ? `${h}h ${m_}min` : `${m_}min`, expired: false }
  }

  const hasExpired = sleepingMachines.some(m => {
    if (!m.sleepExpectedEndAt) return false
    return new Date(m.sleepExpectedEndAt).getTime() < Date.now()
  })

  return (
    <div style={{
      background: hasExpired ? `${C.rd}20` : `${C.am}15`,
      borderLeft: `4px solid ${hasExpired ? C.rd : C.am}`,
      padding: '12px 20px',
      marginBottom: 16,
      borderRadius: 8,
      display: 'flex',
      alignItems: 'center',
      gap: 16,
      flexWrap: 'wrap',
    }}>
      <div style={{ fontSize: 22 }}>{hasExpired ? '⚠️' : '💤'}</div>
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ color: hasExpired ? C.rd : C.am, fontWeight: 700, fontSize: 14 }}>
          {sleepingMachines.length} machine{sleepingMachines.length > 1 ? 's' : ''} en sommeil
          {hasExpired && ' — DURÉE DÉPASSÉE'}
        </div>
        <div style={{ display: 'flex', gap: 14, marginTop: 4, flexWrap: 'wrap' }}>
          {sleepingMachines.map(m => {
            const r = formatRemaining(m)
            return (
              <button
                key={m.id}
                onClick={() => onSelectMachine(m.id)}
                style={{
                  background: 'transparent',
                  border: `1px solid ${r.expired ? C.rd : C.am}40`,
                  color: r.expired ? C.rd : C.am,
                  padding: '4px 10px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {m.name} • {r.text}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ============================================
// DASHBOARD
// ============================================
function DashboardPage({ machines, tickets, events, openTickets, errorMachines, zones, onSelectMachine }: {
  machines: Machine[]; tickets: Ticket[]; events: Event[]; openTickets: Ticket[]; errorMachines: Machine[]; zones: string[]; onSelectMachine: (id: string) => void
}) {
  return (
    <div>
      <SectionHeader title="Dashboard" subtitle="Vue d'ensemble en temps réel" />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
        <StatCard label="Machines" value={machines.length} color={C.wh} icon="🏭" />
        <StatCard label="Tickets ouverts" value={openTickets.length} color={openTickets.length > 0 ? C.am : C.gn} icon="🎫" />
        <StatCard label="Événements 24h" value={events.length} color={C.cy} icon="📡" />
        <StatCard label="En erreur" value={errorMachines.length} color={errorMachines.length > 0 ? C.rd : C.gn} icon="🔴" />
      </div>

      {/* Machines par zone */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: 12, marginBottom: 16 }}>
        {machines.map(m => {
          const machineEvents = events.filter(e => e.machine?.id === m.id)
          const currentEvents = machineEvents.filter(e => e.sensorType === 'CURRENT').slice(0, 15).reverse()
          const vibEvents = machineEvents.filter(e => e.sensorType === 'VIBRATION').slice(0, 15).reverse()
          const lastCurrent = currentEvents.length > 0 ? (currentEvents[currentEvents.length - 1].data as any)?.rms || 0 : null
          const lastVib = vibEvents.length > 0 ? (vibEvents[vibEvents.length - 1].data as any)?.anomaly_score || 0 : null
          const machineTickets = tickets.filter(t => t.machine?.id === m.id && ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(t.status))

          // Mini sparkline SVG
          const sparkline = (data: number[], color: string, max?: number) => {
            if (data.length < 2) return null
            const h = 20
            const w = 80
            const maxVal = max || Math.max(...data, 1)
            const points = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - (v / maxVal) * h}`).join(' ')
            return (
              <svg width={w} height={h} style={{ display: 'inline-block', verticalAlign: 'middle' }}>
                <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            )
          }

          const sleepState = getSleepState(m)
            const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[m.status] || C.td)
            const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
            return (
              <Card key={m.id} onClick={() => onSelectMachine(m.id)} className={sleepClass} style={{ cursor: 'pointer', borderLeft: `3px solid ${sleepBorderColor}`, padding: 14 }}>
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ color: C.wh, fontSize: 14, fontWeight: 700 }}>
                    {m.name}
                    {sleepState === 'overdue' && <span style={{ marginLeft: 8, color: C.rd, fontSize: 11 }}>💤 OUBLIÉ</span>}
                    {sleepState === 'sleeping' && <span style={{ marginLeft: 8, color: C.am, fontSize: 11 }}>💤 SOMMEIL</span>}
                  </div>
                  <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>{m.brand} • {m.zone} • {m.line || '—'} {(m.config as any)?.jetsonIp ? '🟢' : '⏳'}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <Badge text={m.status} color={statusColor[m.status] || C.td} />
                  {machineTickets.length > 0 && <Badge text={`${machineTickets.length} ticket${machineTickets.length > 1 ? 's' : ''}`} color={C.rd} />}
                </div>
              </div>

              {/* Capteurs live */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {/* Courant */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px', background: C.s2, borderRadius: 6 }}>
                  <span style={{ fontSize: 12 }}>⚡</span>
                  <span style={{ color: lastCurrent !== null ? (lastCurrent > 8 ? C.rd : lastCurrent > 5 ? C.am : C.gn) : C.td, fontSize: 13, fontWeight: 700, minWidth: 45 }}>
                    {lastCurrent !== null ? `${lastCurrent.toFixed(1)}A` : '—'}
                  </span>
                  {sparkline(currentEvents.map(e => (e.data as any)?.rms || 0), lastCurrent && lastCurrent > 8 ? C.rd : C.cy)}
                  <span style={{ marginLeft: 'auto' }}>
                    {lastCurrent !== null ? (lastCurrent > 8 ? <span style={{ color: C.rd, fontSize: 10, fontWeight: 600 }}>🔴 ALERTE</span> : lastCurrent > 5 ? <span style={{ color: C.am, fontSize: 10, fontWeight: 600 }}>⚠️</span> : <span style={{ color: C.gn, fontSize: 10, fontWeight: 600 }}>✅</span>) : <span style={{ color: C.td, fontSize: 10 }}>—</span>}
                  </span>
                </div>

                {/* Vibration */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px', background: C.s2, borderRadius: 6 }}>
                  <span style={{ fontSize: 12 }}>📳</span>
                  <span style={{ color: lastVib !== null ? (lastVib > 0.8 ? C.rd : lastVib > 0.5 ? C.am : C.gn) : C.td, fontSize: 13, fontWeight: 700, minWidth: 45 }}>
                    {lastVib !== null ? lastVib.toFixed(2) : '—'}
                  </span>
                  {sparkline(vibEvents.map(e => (e.data as any)?.anomaly_score || 0), lastVib && lastVib > 0.8 ? C.rd : '#f97316', 1)}
                  <span style={{ marginLeft: 'auto' }}>
                    {lastVib !== null ? (lastVib > 0.8 ? <span style={{ color: C.rd, fontSize: 10, fontWeight: 600 }}>🔴 ANOMALIE</span> : lastVib > 0.5 ? <span style={{ color: C.am, fontSize: 10, fontWeight: 600 }}>⚠️</span> : <span style={{ color: C.gn, fontSize: 10, fontWeight: 600 }}>✅</span>) : <span style={{ color: C.td, fontSize: 10 }}>—</span>}
                  </span>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
      
      
   
      

      {/* Tickets + Events */}
      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16 }}>
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🎫 Tickets récents</h3>
          {tickets.slice(0, 5).map(t => (
            <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: C.s2, borderRadius: 6, marginBottom: 4 }}>
              <div>
                <div style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{t.machine?.name} {t.inconsistencyDetected && <span style={{ color: C.rd }}>⚠️</span>}</div>
                <div style={{ color: C.td, fontSize: 10 }}>{t.errorCode && `#${t.errorCode} `}{t.description?.substring(0, 30)}</div>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
              </div>
            </div>
          ))}
          {tickets.length === 0 && <EmptyState icon="🎫" text="Aucun ticket" />}
        </Card>
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Événements récents</h3>
          {events.slice(0, 8).map(e => (
            <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '4px 10px', background: C.s2, borderRadius: 6, marginBottom: 4 }}>
              <span style={{ fontSize: 16 }}>{sensorIcon[e.sensorType] || '📡'}</span>
              <span style={{ color: C.wh, fontSize: 11, fontWeight: 600, flex: 1 }}>{e.machine?.name}</span>
              <Badge text={e.sensorType} color={C.cy} />
              <span style={{ color: e.state === 'ERROR' || e.state === 'RED' ? C.rd : e.state === 'WARNING' || e.state === 'ORANGE' ? C.am : C.gn, fontSize: 11, fontWeight: 600 }}>{e.state}</span>
              <span style={{ color: C.td, fontSize: 10 }}>{new Date(e.createdAt).toLocaleTimeString()}</span>
            </div>
          ))}
        </Card>
      </div>
    </div>
  )
}

// ============================================
// MACHINES VIEW
// ============================================
function MachinesViewPage({ machines, zones, onSelectMachine }: { machines: Machine[]; zones: string[]; onSelectMachine: (id: string) => void }) {
  const [zoneFilter, setZoneFilter] = useState('ALL')
  const filtered = zoneFilter === 'ALL' ? machines : machines.filter(m => m.zone === zoneFilter)

  return (
    <div>
      <SectionHeader title="Machines" subtitle={`${machines.length} machines • ${zones.length} zones`} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
        <Btn onClick={() => setZoneFilter('ALL')} variant={zoneFilter === 'ALL' ? 'filled' : 'outline'} size="sm">Toutes ({machines.length})</Btn>
        {zones.map(z => (
          <Btn key={z} onClick={() => setZoneFilter(z)} variant={zoneFilter === z ? 'filled' : 'outline'} size="sm">
            📍 {z} ({machines.filter(m => m.zone === z).length})
          </Btn>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {filtered.map(m => {
         const sleepState = getSleepState(m)
         const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[m.status] || C.td)
         const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
         return (
         <Card key={m.id} onClick={() => onSelectMachine(m.id)} className={sleepClass} style={{ cursor: 'pointer', borderLeft: `3px solid ${sleepBorderColor}`, borderTop: sleepState !== 'none' ? `1px solid ${sleepBorderColor}` : undefined, borderRight: sleepState !== 'none' ? `1px solid ${sleepBorderColor}` : undefined, borderBottom: sleepState !== 'none' ? `1px solid ${sleepBorderColor}` : undefined }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontWeight: 700, color: C.wh, fontSize: 15 }}>{m.name}</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {sleepState === 'overdue' && <Badge text="💤 OUBLIÉ" color={C.rd} />}
                {sleepState === 'sleeping' && <Badge text="💤 SOMMEIL" color={C.am} />}
                <Badge text={m.status} color={statusColor[m.status] || C.td} />
              </div>
            </div>
            
            <div style={{ fontSize: 13, color: C.td, display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 4 }}>
              
              <div>Marque: <span style={{ color: C.t }}>{m.brand}</span></div>
              <div>Type: <span style={{ color: C.t }}>{m.type}</span></div>
              <div>Zone: <span style={{ color: C.cy }}>{m.zone}</span></div>
              <div>Ligne: <span style={{ color: C.t }}>{m.line || '—'}</span></div>
              </div>
            
            <div style={{ marginTop: 8, display: 'flex', gap: 4 }}>
              {(m.config as any)?.jetsonIp ? (
                <Badge text={`🖥️ Jetson ${(m.config as any).jetsonIp}`} color={C.cy} />
              ) : (
                <Badge text="⏳ Pas de Jetson" color={C.am} />
              )}
            </div>
          </Card>
        )})}
      </div>
    </div>
  )
}

// ============================================
// TICKETS VIEW
// ============================================
function TicketsViewPage({ tickets }: { tickets: Ticket[] }) {
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [priorityFilter, setPriorityFilter] = useState('ALL')
  const [zoneFilter, setZoneFilter] = useState('ALL')
  const [searchText, setSearchText] = useState('')
  const [selectedTicketDetail, setSelectedTicketDetail] = useState<Ticket | null>(null)

  const zones = [...new Set(tickets.map(t => t.machine?.zone).filter(Boolean))].sort()

  const filtered = tickets.filter(t => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false
    if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false
    if (zoneFilter !== 'ALL' && t.machine?.zone !== zoneFilter) return false
    if (searchText) {
      const search = searchText.toLowerCase()
      const matches = (t.errorCode || '').toLowerCase().includes(search)
        || (t.description || '').toLowerCase().includes(search)
        || (t.machine?.name || '').toLowerCase().includes(search)
        || (t.report || '').toLowerCase().includes(search)
      if (!matches) return false
    }
    return true
  })

  return (
    <div>
      <SectionHeader title="🎫 Tickets" subtitle={`${filtered.length} sur ${tickets.length} tickets`} />

      {/* Barre de recherche */}
      <div style={{ marginBottom: 14 }}>
        <input value={searchText} onChange={e => setSearchText(e.target.value)}
          placeholder="🔍 Rechercher par code erreur, description, machine..."
          style={{ width: '100%', padding: '10px 14px', background: C.s1, border: `1px solid ${C.b}`, borderRadius: 10, color: C.wh, fontSize: 13, fontFamily: 'inherit', outline: 'none' }} />
      </div>

      {/* Filtres */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {/* Statut */}
        <div>
          <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>STATUT</div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {['ALL', 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED', 'CLOSED', 'REOPENED'].map(s => (
              <Btn key={s} onClick={() => setStatusFilter(s)} color={s === 'ALL' ? C.cy : ticketStatusColor[s] || C.td}
                variant={statusFilter === s ? 'filled' : 'outline'} size="sm">
                {s === 'ALL' ? 'Tous' : s} ({s === 'ALL' ? tickets.length : tickets.filter(t => t.status === s).length})
              </Btn>
            ))}
          </div>
        </div>

        {/* Priorité */}
        <div>
          <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>PRIORITÉ</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {['ALL', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(p => (
              <Btn key={p} onClick={() => setPriorityFilter(p)} color={p === 'ALL' ? C.cy : priorityColor[p] || C.td}
                variant={priorityFilter === p ? 'filled' : 'outline'} size="sm">
                {p === 'ALL' ? 'Toutes' : p}
              </Btn>
            ))}
          </div>
        </div>

        {/* Zone */}
        <div>
          <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>ZONE</div>
          <div style={{ display: 'flex', gap: 4 }}>
            <Btn onClick={() => setZoneFilter('ALL')} variant={zoneFilter === 'ALL' ? 'filled' : 'outline'} size="sm">Toutes</Btn>
            {zones.map(z => (
              <Btn key={z} onClick={() => setZoneFilter(z)} variant={zoneFilter === z ? 'filled' : 'outline'} size="sm">📍 {z}</Btn>
            ))}
          </div>
        </div>

        {/* Reset */}
        {(statusFilter !== 'ALL' || priorityFilter !== 'ALL' || zoneFilter !== 'ALL' || searchText) && (
          <Btn onClick={() => { setStatusFilter('ALL'); setPriorityFilter('ALL'); setZoneFilter('ALL'); setSearchText('') }} color={C.rd} variant="ghost" size="sm">✕ Reset filtres</Btn>
        )}
      </div>

      {/* Liste tickets */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {filtered.map(t => (
          <Card key={t.id} onClick={() => setSelectedTicketDetail(t)} style={{ cursor: 'pointer', borderLeft: `3px solid ${ticketStatusColor[t.status] || C.td}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: C.wh, fontSize: 14 }}>{t.machine?.name}</span>
                  <span style={{ color: C.td, fontSize: 11 }}>📍 {t.machine?.zone}</span>
                  {t.inconsistencyDetected && <Badge text="⚠️ Incohérence" color={C.rd} />}
                </div>
                <div style={{ fontSize: 13, color: C.td, marginTop: 6 }}>
                  {t.errorCode && <span style={{ color: C.rd, marginRight: 8, fontWeight: 600 }}>#{t.errorCode}</span>}
                  {t.description}
                </div>
                {t.report && <div style={{ fontSize: 12, color: C.gn, marginTop: 6, padding: '4px 8px', background: C.gn + '10', borderRadius: 6 }}>📝 {t.report}</div>}
                {t.verificationStatus && (
                  <div style={{ fontSize: 11, marginTop: 6, color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontWeight: 600 }}>
                    {t.verificationStatus === 'PASSED' ? '✅ Vérifié par capteurs' : '❌ Vérification échouée'}
                  </div>
                )}
                <div style={{ fontSize: 11, color: C.td, marginTop: 6, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>Créé: {new Date(t.createdAt).toLocaleString()}</span>
                  {t.resolvedAt && <span>Résolu: {new Date(t.resolvedAt).toLocaleString()}</span>}
                  {t.resolvedAt && <span>Durée: {Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000)} min</span>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0, marginLeft: 12 }}>
                <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <EmptyState icon="🎫" text={searchText ? `Aucun ticket trouvé pour "${searchText}"` : "Aucun ticket avec ces filtres"} />}
      </div>

      {/* Modal Détail Ticket */}
      {selectedTicketDetail && (
        <TicketDetailModal ticket={selectedTicketDetail} onClose={() => setSelectedTicketDetail(null)} />
      )}
    </div>
  )
}

// ============================================
// EVENTS VIEW
// ============================================
function EventsViewPage({ events }: { events: Event[] }) {
  const [sensorFilter, setSensorFilter] = useState('ALL')
  const filtered = sensorFilter === 'ALL' ? events : events.filter(e => e.sensorType === sensorFilter)
  const sensorTypes = ['ALL', ...new Set(events.map(e => e.sensorType))]
  return (
    <div>
      <SectionHeader title="Événements capteurs" subtitle={`${events.length} événements récents`} />
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {sensorTypes.map(s => (
          <Btn key={s} onClick={() => setSensorFilter(s)} variant={sensorFilter === s ? 'filled' : 'outline'} size="sm">
            {s === 'ALL' ? '📡 Tous' : `${sensorIcon[s] || '📡'} ${s}`}
          </Btn>
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {filtered.map(e => (
          <Card key={e.id} style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span style={{ fontSize: 22 }}>{sensorIcon[e.sensorType] || '📡'}</span>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontWeight: 600, color: C.wh, fontSize: 13 }}>{e.machine?.name}</span>
                  <span style={{ color: C.td, fontSize: 11 }}>📍 {e.machine?.zone}</span>
                  <Badge text={e.sensorType} color={C.cy} />
                  <span style={{ color: e.state === 'ERROR' || e.state === 'RED' || e.state === 'OVERCURRENT' || e.state === 'ANOMALY' ? C.rd : e.state === 'WARNING' || e.state === 'ORANGE' ? C.am : C.gn, fontSize: 12, fontWeight: 600 }}>{e.state}</span>
                </div>
                <div style={{ fontSize: 11, color: C.td, marginTop: 2 }}>{JSON.stringify(e.data)}</div>
              </div>
              <span style={{ fontSize: 11, color: C.td }}>{new Date(e.createdAt).toLocaleTimeString()}</span>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <EmptyState icon="📡" text="Aucun événement" />}
      </div>
    </div>
  )
}

// ============================================
// ADMIN: MACHINES (zone obligatoire)
// ============================================
function AdminMachinesPage({ machines, zones, onRefresh }: { machines: Machine[]; zones: string[]; onRefresh: () => void }) {
  const [modal, setModal] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [learningMachine, setLearningMachine] = useState<Machine | null>(null)
  const [learningStatus, setLearningStatus] = useState<any>(null)
  const [sleepModal, setSleepModal] = useState(false)
  const [sleepForm, setSleepForm] = useState({
    reason: '',
    durationMinutes: 60,
    autoWake: true,
  })

  const openLearning = async (m: Machine) => {
    setLearningMachine(m)
    try {
      const status = await api.get(`/machines/${m.id}/learning-status`)
      setLearningStatus(status)
    } catch {}
  }

  const setLearningMode = async (mode: string, durationDays?: number) => {
    if (!learningMachine) return
    await api.post(`/machines/${learningMachine.id}/learning-mode`, { mode, durationDays })
    const status = await api.get(`/machines/${learningMachine.id}/learning-status`)
    setLearningStatus(status)
    onRefresh()
  }

  const toggleSleep = async (sleep: boolean, opts?: { reason?: string; durationMinutes?: number; autoWake?: boolean }) => {
    if (!learningMachine) return
    await api.post(`/machines/${learningMachine.id}/sleep`, {
      sleep,
      reason: opts?.reason,
      durationMinutes: opts?.durationMinutes,
      autoWake: opts?.autoWake,
    })
    const status = await api.get(`/machines/${learningMachine.id}/learning-status`)
    setLearningStatus(status)
    setSleepModal(false)
    onRefresh()
  }

  const openSleepModal = () => {
    setSleepForm({ reason: '', durationMinutes: 60, autoWake: true })
    setSleepModal(true)
  }

  const confirmSleep = () => {
    if (!sleepForm.reason.trim()) return
    toggleSleep(true, {
      reason: sleepForm.reason,
      durationMinutes: sleepForm.durationMinutes,
      autoWake: sleepForm.autoWake,
    })
  }
  const [form, setForm] = useState({ name: '', type: '', brand: '', zone: '', line: '', newZone: '' })

  const openAdd = () => { setForm({ name: '', type: '', brand: '', zone: '', line: '', newZone: '' }); setEditId(null); setModal(true) }
  const openEdit = (m: Machine) => { setForm({ name: m.name, type: m.type, brand: m.brand, zone: m.zone, line: m.line || '', newZone: '' }); setEditId(m.id); setModal(true) }

  const finalZone = form.newZone || form.zone
  const isValid = form.name && form.type && form.brand && finalZone

  const save = async () => {
    if (!isValid) return
    const data = { name: form.name, type: form.type, brand: form.brand, zone: finalZone, line: form.line }
    if (editId) { await api.put(`/machines/${editId}`, data) }
    else { await api.post('/machines', data) }
    setModal(false); onRefresh()
  }

  const { askPassword } = useConfirmPassword()
  const remove = (m: Machine) => {
    askPassword(
      '🗑️ Supprimer machine',
      `La machine "${m.name}" (${m.zone}) sera supprimée définitivement. Tous ses tickets, événements et configurations seront perdus.`,
      async () => {
        await api.del(`/machines/${m.id}`)
        onRefresh()
      }
    )
  }

  return (
    <div>
      <SectionHeader title="⚙️ Gestion des machines" subtitle={`${machines.length} machines • ${zones.length} zones`}
        action={<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, marginRight: 50 }}>
          <Btn onClick={openAdd} color={C.cy} variant="outline">+ Pré-configurer une machine</Btn>
          <div style={{ fontSize: 10, color: C.td }}>💡 Les machines s'ajoutent automatiquement via le Dashboard Jetson</div>
        </div>} />

      {zones.map(zone => {
        const zoneMachines = machines.filter(m => m.zone === zone)
        return (
          <div key={zone} style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {zone}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({zoneMachines.length} machines)</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {zoneMachines.map(m => {
                const sleepState = getSleepState(m)
                const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[m.status] || C.td)
                const sleepClass = sleepState === 'overdue' ? 'sleep-overdue' : sleepState === 'sleeping' ? 'sleep-normal' : ''
                return (
                <Card key={m.id} className={sleepClass} style={{ borderLeft: `3px solid ${sleepBorderColor}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                      <Badge text={m.status} color={statusColor[m.status] || C.td} />
                      <div>
                        <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{m.name}</div>
                        <div style={{ color: C.td, fontSize: 12 }}>{m.brand} • {m.type} • Ligne: {m.line || '—'}</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  {/* Mode d'apprentissage */}
                  {m.learningMode === 'SHADOW' && <Badge text="👁️ RODAGE" color={C.pu} />}
                  {m.learningMode === 'VALIDATION' && <Badge text="🔍 VALIDATION" color={C.am} />}
                  {m.learningMode === 'ACTIVE' && <Badge text="✅ ACTIF" color={C.gn} />}
                  {/* Sleep mode */}
                  {m.sleepMode && <Badge text="💤 SOMMEIL" color={C.td} />}
                  {/* Jetson */}
                  {(m.config as any)?.jetsonIp ? (
                    <Badge text={`🖥️ Jetson ${(m.config as any).jetsonIp}`} color={C.cy} />
                  ) : (
                    <Badge text="⏳ En attente de Jetson" color={C.am} />
                  )}
                  {(m.config as any)?.sensors?.map((s: string) => (
                    <Badge key={s} text={sensorIcon[s.toUpperCase()] || s} color={C.td} />
                  ))}
                </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Btn onClick={() => openLearning(m)} color={C.pu} variant="outline" size="sm">👁️ Apprentissage</Btn>
                      <Btn onClick={() => openEdit(m)} color={C.cy} variant="outline" size="sm">Modifier</Btn>
                      <Btn onClick={() => remove(m)} color={C.rd} variant="ghost" size="sm">🗑️ Supprimer</Btn>
                    </div>
                  </div>
                </Card>
                )
              })}
            </div>
          </div>
        )
      })}
      {machines.filter(m => !m.zone).length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginBottom: 10 }}>⚠️ Sans zone</div>
          {machines.filter(m => !m.zone).map(m => (
            <Card key={m.id}><div style={{ color: C.wh }}>{m.name} — <Btn onClick={() => openEdit(m)} color={C.am} variant="outline" size="sm">Assigner une zone</Btn></div></Card>
          ))}
        </div>
      )}
      {machines.length === 0 && <EmptyState icon="🏭" text="Aucune machine. Cliquez sur + Ajouter." />}
      {/* Modal Sleep — choix durée (z-index custom pour passer devant le modal Apprentissage) */}
      {sleepModal && learningMachine && (
        <div
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setSleepModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: C.s1, border: `1px solid ${C.am}40`, borderRadius: 14, width: 520, maxWidth: '90vw', maxHeight: '90vh', overflowY: 'auto', padding: 24, boxShadow: `0 20px 60px rgba(251,191,36,0.2)` }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>💤 Endormir {learningMachine.name}</div>
              <button onClick={() => setSleepModal(false)} style={{ background: 'none', border: 'none', color: C.td, cursor: 'pointer', fontSize: 18 }}>✕</button>
            </div>

            <div style={{ background: C.s2, borderRadius: 10, padding: 14, marginBottom: 14, borderLeft: `3px solid ${C.am}` }}>
              <div style={{ color: C.am, fontSize: 12, fontWeight: 700, marginBottom: 4 }}>⚠️ Mode sommeil</div>
              <div style={{ color: C.t, fontSize: 12, lineHeight: 1.5 }}>
                Pendant le sommeil, aucune alerte n'est créée et le modèle d'apprentissage n'est pas pollué. Idéal pour les maintenances lourdes.
              </div>
            </div>

            <Input label="Raison du sommeil *" value={sleepForm.reason} onChange={v => setSleepForm({ ...sleepForm, reason: v })} placeholder="Maintenance lourde, démontage moteur..." required />

            <div style={{ marginTop: 14 }}>
              <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>⏱️ DURÉE PRÉVUE</label>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {[
                  { value: 30, label: '30 min' },
                  { value: 60, label: '1 h' },
                  { value: 120, label: '2 h' },
                  { value: 240, label: '4 h' },
                  { value: 480, label: '8 h' },
                  { value: 0, label: '∞ Manuel' },
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setSleepForm({ ...sleepForm, durationMinutes: opt.value })}
                    style={{
                      padding: '8px 14px',
                      background: sleepForm.durationMinutes === opt.value ? C.am : C.s2,
                      color: sleepForm.durationMinutes === opt.value ? '#000' : C.t,
                      border: `1px solid ${sleepForm.durationMinutes === opt.value ? C.am : C.b}`,
                      borderRadius: 6,
                      cursor: 'pointer',
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {sleepForm.durationMinutes === 0 && (
                <div style={{ color: C.rd, fontSize: 11, marginTop: 6, fontStyle: 'italic' }}>
                  ⚠️ Mode manuel — vous devrez réveiller manuellement (alerte critique après 24h)
                </div>
              )}
            </div>

            <div style={{ marginTop: 14 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={sleepForm.autoWake}
                  onChange={e => setSleepForm({ ...sleepForm, autoWake: e.target.checked })}
                  style={{ width: 16, height: 16 }}
                />
                <span style={{ color: C.wh, fontSize: 13 }}>🔄 Réveil automatique si activité détectée</span>
              </label>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4, marginLeft: 24 }}>
                Si un capteur reprend une activité significative, Excubia désactive automatiquement le mode sommeil.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
              <Btn onClick={() => setSleepModal(false)} color={C.td} variant="outline">Annuler</Btn>
              <Btn onClick={confirmSleep} color={C.am} disabled={!sleepForm.reason.trim()}>💤 Endormir</Btn>
            </div>
          </div>
        </div>
      )}

      {/* Modal Apprentissage */}
      {learningMachine && learningStatus && (
        <Modal title={`👁️ Apprentissage — ${learningMachine.name}`} open={!!learningMachine} onClose={() => { setLearningMachine(null); setLearningStatus(null) }} width={680}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            
            {/* Mode actuel */}
            <div style={{ background: C.s2, borderRadius: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <div style={{ color: C.td, fontSize: 11, fontWeight: 600, letterSpacing: 1 }}>MODE ACTUEL</div>
                  <div style={{ color: learningStatus.mode === 'SHADOW' ? C.pu : learningStatus.mode === 'VALIDATION' ? C.am : C.gn, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                    {learningStatus.mode === 'SHADOW' && '👁️ RODAGE SILENCIEUX'}
                    {learningStatus.mode === 'VALIDATION' && '🔍 VALIDATION HUMAINE'}
                    {learningStatus.mode === 'ACTIVE' && '✅ MODE ACTIF'}
                  </div>
                </div>
                {learningStatus.mode === 'SHADOW' && (
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ color: C.cy, fontSize: 28, fontWeight: 800 }}>{learningStatus.progress}%</div>
                    <div style={{ color: C.td, fontSize: 10 }}>{learningStatus.daysRemaining}j restants</div>
                  </div>
                )}
              </div>

              {learningStatus.mode === 'SHADOW' && (
                <>
                  {/* Barre progression */}
                  <div style={{ height: 8, background: C.s3, borderRadius: 4, overflow: 'hidden', marginBottom: 12 }}>
                    <div style={{ height: '100%', width: `${learningStatus.progress}%`, background: `linear-gradient(90deg, ${C.pu}, ${C.cy})`, transition: 'width 0.5s' }} />
                  </div>
                  
                  {/* Stats */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    <div style={{ background: C.s3, borderRadius: 8, padding: 10, textAlign: 'center' }}>
                      <div style={{ color: C.cy, fontSize: 18, fontWeight: 700 }}>{learningStatus.eventsObserved}</div>
                      <div style={{ color: C.td, fontSize: 10 }}>ÉVÉNEMENTS OBSERVÉS</div>
                    </div>
                    <div style={{ background: C.s3, borderRadius: 8, padding: 10, textAlign: 'center' }}>
                      <div style={{ color: C.gn, fontSize: 18, fontWeight: 700 }}>{learningStatus.cyclesObserved}</div>
                      <div style={{ color: C.td, fontSize: 10 }}>CYCLES COMPLETS</div>
                    </div>
                    <div style={{ background: C.s3, borderRadius: 8, padding: 10, textAlign: 'center' }}>
                      <div style={{ color: C.am, fontSize: 18, fontWeight: 700 }}>{learningStatus.durationDays}j</div>
                      <div style={{ color: C.td, fontSize: 10 }}>DURÉE TOTALE</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Description du mode */}
            <div style={{ background: C.s2, borderRadius: 10, padding: 14, borderLeft: `3px solid ${C.cy}` }}>
              <div style={{ color: C.t, fontSize: 12, lineHeight: 1.6 }}>
                {learningStatus.mode === 'SHADOW' && (
                  <>
                    <strong style={{ color: C.pu }}>👁️ Phase d'observation silencieuse.</strong><br/>
                    Excubia collecte les données capteurs sans déclencher d'alertes. La machine apprend sa normalité (cycles, variations, patterns horaires). Aucun ticket créé, aucune notification envoyée.
                  </>
                )}
                {learningStatus.mode === 'VALIDATION' && (
                  <>
                    <strong style={{ color: C.am }}>🔍 Phase de validation par l'humain.</strong><br/>
                    Les alertes sont générées mais marquées "en attente". Un technicien valide chaque alerte (vraie panne / faux positif). Cela crée un dataset étiqueté de qualité.
                  </>
                )}
                {learningStatus.mode === 'ACTIVE' && (
                  <>
                    <strong style={{ color: C.gn }}>✅ Mode opérationnel complet.</strong><br/>
                    La machine est en surveillance active. Toutes les alertes déclenchent l'escalade automatique selon les règles configurées.
                  </>
                )}
              </div>
            </div>

            {/* Sleep mode */}
            <div style={{ background: learningStatus.sleepMode ? C.am + '15' : C.s2, borderRadius: 10, padding: 14, border: learningStatus.sleepMode ? `1px solid ${C.am}40` : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ color: learningStatus.sleepMode ? C.am : C.wh, fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                    💤 Mode sommeil {learningStatus.sleepMode && '— ACTIF'}
                  </div>
                  
                  {!learningStatus.sleepMode && (
                    <div style={{ color: C.td, fontSize: 11 }}>
                      Activez pendant les maintenances lourdes pour ne pas polluer le modèle d'apprentissage.
                    </div>
                  )}

                  {learningStatus.sleepMode && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ color: C.t, fontSize: 12 }}>
                        📝 <strong>{learningStatus.sleepReason || 'Maintenance'}</strong>
                      </div>
                      <div style={{ color: C.td, fontSize: 11 }}>
                        🕐 Début : {new Date(learningStatus.sleepStartedAt).toLocaleString('fr-FR')}
                      </div>
                      {learningStatus.sleepExpectedEndAt ? (
                        <>
                          <div style={{ color: C.td, fontSize: 11 }}>
                            ⏰ Fin prévue : {new Date(learningStatus.sleepExpectedEndAt).toLocaleString('fr-FR')}
                          </div>
                          {(() => {
                            const remainingMs = new Date(learningStatus.sleepExpectedEndAt).getTime() - Date.now()
                            const remainingMin = Math.round(remainingMs / 60000)
                            if (remainingMin > 0) {
                              const h = Math.floor(remainingMin / 60)
                              const m = remainingMin % 60
                              return <div style={{ color: C.cy, fontSize: 12, fontWeight: 600 }}>⏳ Reste : {h > 0 ? `${h}h ` : ''}{m}min</div>
                            } else {
                              return <div style={{ color: C.rd, fontSize: 12, fontWeight: 700 }}>⚠️ Sleep DÉPASSÉ depuis {Math.abs(remainingMin)} min — pensez à réveiller</div>
                            }
                          })()}
                        </>
                      ) : (
                        <div style={{ color: C.rd, fontSize: 11, fontStyle: 'italic' }}>
                          ∞ Mode manuel sans durée — réveil obligatoirement manuel
                        </div>
                      )}
                      <div style={{ color: C.td, fontSize: 11 }}>
                        🔄 Réveil auto si activité : {learningStatus.sleepAutoWake ? '✅ activé' : '❌ désactivé'}
                      </div>
                    </div>
                  )}
                </div>
                <Btn 
                  onClick={() => learningStatus.sleepMode ? toggleSleep(false) : openSleepModal()} 
                  color={learningStatus.sleepMode ? C.am : C.td} 
                  variant="outline" 
                  size="sm"
                >
                  {learningStatus.sleepMode ? '⏰ Réveiller' : '💤 Endormir'}
                </Btn>
              </div>
            </div>

            {/* Actions changement de mode */}
            <div style={{ background: C.s2, borderRadius: 10, padding: 14 }}>
              <div style={{ color: C.td, fontSize: 11, fontWeight: 600, letterSpacing: 1, marginBottom: 10 }}>CHANGER DE MODE</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {learningStatus.mode !== 'SHADOW' && (
                  <Btn onClick={() => { 
                    const days = parseInt(prompt('Durée du rodage en jours ?', '30') || '30')
                    if (days > 0) setLearningMode('SHADOW', days)
                  }} color={C.pu} variant="outline" size="sm">👁️ Repasser en RODAGE</Btn>
                )}
                {learningStatus.mode === 'SHADOW' && (
                  <Btn onClick={() => setLearningMode('VALIDATION', 7)} color={C.am} variant="outline" size="sm" disabled={!learningStatus.ready}>
                    🔍 Passer en VALIDATION (7j)
                  </Btn>
                )}
                {learningStatus.mode === 'VALIDATION' && (
                  <Btn onClick={() => setLearningMode('ACTIVE')} color={C.gn} variant="outline" size="sm">
                    ✅ Activer la surveillance
                  </Btn>
                )}
                {learningStatus.mode === 'SHADOW' && (
                  <Btn onClick={() => { if (confirm('Forcer le mode ACTIF maintenant ? Le rodage sera abandonné.')) setLearningMode('ACTIVE') }} color={C.rd} variant="outline" size="sm">
                    ⚡ Forcer ACTIF (skip rodage)
                  </Btn>
                )}
              </div>
              {learningStatus.mode === 'SHADOW' && !learningStatus.ready && (
                <div style={{ color: C.am, fontSize: 11, marginTop: 8 }}>
                  ⏳ Le passage en VALIDATION sera disponible quand le rodage sera terminé ({learningStatus.daysRemaining}j restants)
                </div>
              )}
            </div>

          </div>
        </Modal>
      )}

      <Modal title={editId ? 'Modifier la machine' : 'Ajouter une machine'} open={modal} onClose={() => setModal(false)}>
        <Input label="Nom de la machine" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="KOMAX Kappa 320 - L3" required />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Type" value={form.type} onChange={v => setForm({ ...form, type: v })} placeholder="Cut & Strip" required />
          <Input label="Marque" value={form.brand} onChange={v => setForm({ ...form, brand: v })} placeholder="KOMAX" required />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          {zones.length > 0 ? (
            <Select label="Zone" value={form.zone} onChange={v => setForm({ ...form, zone: v, newZone: '' })}
              options={zones.map(z => ({ value: z, label: `📍 ${z}` }))} required />
          ) : (
            <Input label="Zone" value={form.zone} onChange={v => setForm({ ...form, zone: v })} placeholder="Zone A" required />
          )}
          <Input label="Ou créer une nouvelle zone" value={form.newZone} onChange={v => setForm({ ...form, newZone: v })} placeholder="Zone C (nouveau)" />
        </div>
        <Input label="Ligne (optionnel)" value={form.line} onChange={v => setForm({ ...form, line: v })} placeholder="Ligne 3" />

        {!finalZone && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ La zone est obligatoire. Sélectionnez une zone existante ou créez-en une nouvelle.</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!isValid}>{editId ? 'Enregistrer' : 'Ajouter'}</Btn>
        </div>
      </Modal>
    </div>
  )
}

// ============================================
// ADMIN: USERS (zone obligatoire)
// ============================================
function AdminUsersPage({ users, zones, onRefresh }: { users: User[]; zones: string[]; onRefresh: () => void }) {
  const [modal, setModal] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: 'temp123', role: 'TECHNICIAN', zone: '', skills: '' })

  const openAdd = () => {
    setForm({ name: '', email: '', phone: '', password: 'temp123', role: 'TECHNICIAN', zone: zones[0] || '', skills: '' })
    setEditId(null); setModal(true)
  }

  const openEdit = (u: User) => {
    setForm({ name: u.name, email: u.email, phone: u.phone || '', password: '', role: u.role, zone: u.zone || '', skills: u.skills?.join(', ') || '' })
    setEditId(u.id); setModal(true)
  }

  const save = async () => {
    if (!form.name || !form.email || !form.zone) return
    const data: any = { ...form, skills: form.skills.split(',').map(s => s.trim()).filter(Boolean) }
    if (!data.password) delete data.password
    if (editId) { await api.put(`/users/${editId}`, data) }
    else { await api.post('/users', data) }
    setModal(false); onRefresh()
  }

  const { askPassword } = useConfirmPassword()
  const remove = (user: User) => {
    askPassword(
      '🗑️ Supprimer utilisateur',
      `L'utilisateur "${user.name}" (${user.email}) sera supprimé définitivement.`,
      async () => {
        await api.del(`/users/${user.id}`)
        onRefresh()
      }
    )
  }

  // Grouper par zone
  const usersByZone = zones.reduce((acc: Record<string, User[]>, z) => {
    acc[z] = users.filter(u => u.zone?.includes(z)); return acc
  }, {})
  const noZoneUsers = users.filter(u => !u.zone)

  return (
    <div>
      <SectionHeader title="👥 Utilisateurs" subtitle={`${users.length} utilisateurs • ${zones.length} zones`}
        action={<div style={{ marginRight: 50}}><Btn onClick={openAdd} color={C.gn}>+ Ajouter un utilisateur</Btn></div>} />

      {zones.map(zone => {
        const zoneUsers = usersByZone[zone] || []
        if (zoneUsers.length === 0) return null
        return (
          <div key={zone} style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {zone}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({zoneUsers.length} personnes)</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {zoneUsers.map(u => (
                <Card key={u.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                      <div style={{ width: 36, height: 36, borderRadius: '50%', background: C.s2, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, color: C.cy, fontWeight: 700 }}>
                        {u.name.charAt(0)}
                      </div>
                      <div>
                        <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{u.name}</div>
                         <div style={{ color: C.td, fontSize: 12 }}>{u.email} {u.phone && `• ${u.phone}`}</div>
                        <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>{u.zone?.split(',').filter(Boolean).map(z => <Badge key={z} text={`📍 ${z}`} color={C.cy} />)}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {u.skills?.map(s => <Badge key={s} text={s} color={C.pu} />)}
                      <Badge text={u.role} color={u.role === 'ADMIN' ? C.rd : u.role === 'SUPERVISOR' ? C.am : u.role === 'CONTROLLER' ? C.cy : C.gn} />
                       <Btn onClick={() => openEdit(u)} color={C.cy} variant="outline" size="sm">Modifier</Btn>
                      <Btn onClick={() => remove(u)} color={C.rd} variant="ghost" size="sm">✕</Btn>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )
      })}

      {noZoneUsers.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginBottom: 10 }}>⚠️ Sans zone assignée</div>
          {noZoneUsers.map(u => (
            <Card key={u.id} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ color: C.wh }}>{u.name} — {u.email}</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Badge text={u.role} color={C.am} />
                  <Btn onClick={() => openEdit(u)} color={C.cy} variant="ghost" size="sm">✏️</Btn>
                  <Btn onClick={() => remove(u)} color={C.rd} variant="ghost" size="sm">✕</Btn>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {users.length === 0 && <EmptyState icon="👥" text="Aucun utilisateur." />}

      <Modal title={editId ? `Modifier ${form.name}` : 'Ajouter un utilisateur'} open={modal} onClose={() => setModal(false)}>
        <Input label="Nom" value={form.name} onChange={v => setForm({ ...form, name: v })} placeholder="Ahmed" required />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Email" value={form.email} onChange={v => setForm({ ...form, email: v })} placeholder="ahmed@usine.com" required />
          <Input label="Téléphone" value={form.phone} onChange={v => setForm({ ...form, phone: v })} placeholder="+216 XX XXX XXX" />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Select label="Rôle" value={form.role} onChange={v => setForm({ ...form, role: v })} options={[
            { value: 'TECHNICIAN', label: '🔧 Technicien' }, { value: 'CONTROLLER', label: '📋 Controller' },
            { value: 'SUPERVISOR', label: '👔 Supervisor' }, { value: 'ADMIN', label: '⚙️ Admin' },
          ]} />
          <MultiSelect label="Zone(s) assignée(s) *" selected={form.zone.split(',').filter(Boolean)}
            options={zones.map(z => ({ value: z, label: `📍 ${z}` }))}
            onChange={v => setForm({ ...form, zone: v.join(',') })} />
        </div>
        <Input label="Compétences (séparées par virgule)" value={form.skills} onChange={v => setForm({ ...form, skills: v })} placeholder="electrique, mecanique, sertissage" />
         <Input label={editId ? "Nouveau mot de passe (laisser vide pour ne pas changer)" : "Mot de passe"} value={form.password} onChange={v => setForm({ ...form, password: v })} type="password" />

          {!form.zone && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ Sélectionnez au moins une zone.</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!form.name || !form.email || !form.zone}>{editId ? 'Enregistrer' : 'Ajouter'}</Btn>
        </div>
      </Modal>
    </div>
  )
}

// ============================================
// ADMIN: ESCALATION (par zone + machine)
// ============================================
function AdminEscalationPage({ rules, users, machines, zones, onRefresh }: {
  rules: EscalationRule[]; users: User[]; machines: Machine[]; zones: string[]; onRefresh: () => void
}) {
  const { askPassword } = useConfirmPassword()
  const [editLevelId, setEditLevelId] = useState<string | null>(null)
  const [editLevelForm, setEditLevelForm] = useState<any>({})
  const [editRuleId, setEditRuleId] = useState<string | null>(null)
  const [editRuleForm, setEditRuleForm] = useState<any>({})

  const openEditLevel = (level: any) => {
    setEditLevelId(level.id)
    setEditLevelForm({
      name: level.name,
      level: level.level,
      delayMinutes: level.delayMinutes,
      channels: level.channels || ['push'],
      userIds: level.users?.map((lu: any) => lu.userId) || []
    })
  }

  const saveLevel = async () => {
    if (!editLevelId) return
    await api.put(`/escalation/levels/${editLevelId}`, editLevelForm)
    setEditLevelId(null)
    onRefresh()
  }

  const openEditRule = (rule: any) => {
    setEditRuleId(rule.id)
    setEditRuleForm({
      name: rule.name,
      zone: rule.zone || '',
      machineType: rule.machineType || '',
      brand: rule.brand || '',
      priority: rule.priority || '',
      isDefault: rule.isDefault || false
    })
  }

  const saveRule = async () => {
    if (!editRuleId) return
    await api.put(`/escalation/rules/${editRuleId}`, editRuleForm)
    setEditRuleId(null)
    onRefresh()
  }
  const deleteRule = (rule: EscalationRule) => {
    askPassword(
      '🗑️ Supprimer la règle',
      `La règle "${rule.name}" et tous ses niveaux seront supprimés définitivement.`,
      async () => {
        await api.del(`/escalation/rules/${rule.id}`)
        onRefresh()
      }
    )
  }
  const deleteLevel = (level: any, ruleName: string) => {
    askPassword(
      '🗑️ Supprimer le niveau',
      `Le niveau ${level.level} "${level.name}" de la règle "${ruleName}" sera supprimé.`,
      async () => {
        await api.del(`/escalation/levels/${level.id}`)
        onRefresh()
      }
    )
  }
  const [ruleModal, setRuleModal] = useState(false)
  const [levelModal, setLevelModal] = useState(false)
  const [selectedRuleId, setSelectedRuleId] = useState('')
  const [selectedRuleZone, setSelectedRuleZone] = useState('')
  const [ruleForm, setRuleForm] = useState({ name: '', zone: '', machineType: '', brand: '', priority: '', isDefault: false })
  const [levelForm, setLevelForm] = useState({ name: '', level: 1, delayMinutes: 10, channels: ['push'], userIds: [] as string[] })

  // Quand la zone change dans le formulaire de règle, auto-fill le nom
  const updateRuleZone = (zone: string) => {
    const zoneMachines = machines.filter(m => m.zone === zone)
    const brands = [...new Set(zoneMachines.map(m => m.brand))]
    setRuleForm(prev => ({
      ...prev, zone,
      name: prev.name || `Escalade ${zone}`,
      brand: brands.length === 1 ? brands[0] : prev.brand
    }))
  }

  const createRule = async () => {
    if (!ruleForm.name || (!ruleForm.zone && !ruleForm.isDefault)) return
    await api.post('/escalation/rules', {
      ...ruleForm,
      priority: ruleForm.priority || undefined,
      machineType: ruleForm.machineType || undefined,
      brand: ruleForm.brand || undefined,
    })
    setRuleModal(false); onRefresh()
  }

  const openLevelModal = (ruleId: string, ruleZone: string, currentLevels: number) => {
    setSelectedRuleId(ruleId)
    setSelectedRuleZone(ruleZone)
    setLevelForm({ name: '', level: currentLevels + 1, delayMinutes: 10, channels: ['push'], userIds: [] })
    setLevelModal(true)
  }

  const addLevel = async () => {
    if (!levelForm.name || !selectedRuleId || levelForm.userIds.length === 0) return
    await api.post('/escalation/levels', { ...levelForm, ruleId: selectedRuleId })
    setLevelModal(false); onRefresh()
  }

  const toggleChannel = (ch: string) => {
    setLevelForm(prev => ({
      ...prev,
      channels: prev.channels.includes(ch) ? prev.channels.filter(c => c !== ch) : [...prev.channels, ch]
    }))
  }

  // Utilisateurs filtrés par la zone de la règle
   const zoneUsers = selectedRuleZone ? users.filter(u => u.zone?.includes(selectedRuleZone)) : users
  // Machines de la zone sélectionnée
  const zoneMachines = ruleForm.zone ? machines.filter(m => m.zone === ruleForm.zone) : machines

  return (
    <div>
      <SectionHeader title="📢 Règles d'escalade" subtitle="Définir l'escalade par zone et par machine"
         action={<div style={{ marginRight: 50 }}><Btn onClick={() => { setRuleForm({ name: '', zone: '', machineType: '', brand: '', priority: '', isDefault: false }); setRuleModal(true) }} color={C.gn}>+ Nouvelle règle</Btn></div>} />

      {/* Info box */}
      <Card style={{ marginBottom: 20, borderLeft: `3px solid ${C.cy}`, padding: 14 }}>
        <div style={{ fontSize: 13, color: C.t }}>
          <strong style={{ color: C.wh }}>Comment ça marche :</strong> Créez d'abord vos machines avec leurs zones → puis vos utilisateurs par zone → puis les règles d'escalade. Chaque règle est liée à une zone. Les utilisateurs notifiés sont ceux de cette zone.
        </div>
      </Card>

      {/* Rules grouped by zone */}
      {zones.map(zone => {
        const zoneRules = rules.filter(r => r.zone === zone)
        if (zoneRules.length === 0) return null
        return (
          <div key={zone} style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ color: C.cy, fontSize: 14, fontWeight: 700 }}>📍 {zone}</span>
              <span style={{ color: C.td, fontSize: 12 }}>({machines.filter(m => m.zone === zone).length} machines • {users.filter(u => u.zone === zone).length} personnes)</span>
            </div>
            {zoneRules.map(rule => (
              <Card key={rule.id} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div>
                    <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{rule.name}</div>
                    <div style={{ color: C.td, fontSize: 12, marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {rule.brand && <Badge text={rule.brand} color={C.pu} />}
                      {rule.machineType && <Badge text={rule.machineType} color={C.am} />}
                      {rule.priority && <Badge text={`Priorité: ${rule.priority}`} color={priorityColor[rule.priority] || C.td} />}
                      {rule.isDefault && <Badge text="Par défaut" color={C.gn} />}
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                      {machines.filter(m => (rule.zone && m.zone === rule.zone) && (!rule.brand || m.brand === rule.brand) && (!rule.machineType || m.type === rule.machineType))
                        .map(m => <Badge key={m.id} text={`🏭 ${m.name}`} color={C.td} />)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Btn onClick={() => openLevelModal(rule.id, rule.zone || '', rule.levels?.length || 0)}
                      color={C.cy} variant="outline" size="sm">+ Niveau</Btn>
                    <button onClick={() => openEditRule(rule)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Modifier la règle">✏️</button>
                    <button onClick={() => deleteRule(rule)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Supprimer la règle">🗑️</button>
                  </div>
                </div>
                {/* Levels visualization */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {rule.levels?.sort((a, b) => a.level - b.level).map((level, idx) => (
                    <div key={level.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, padding: '10px 14px', background: C.s2, borderRadius: 8, borderLeft: `3px solid ${C.cy}` }}>
                        <div style={{ width: 28, height: 28, borderRadius: '50%', background: C.cy + '20', color: C.cy, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700 }}>{level.level}</div>
                         <div style={{ flex: 1 }}>
                          <div style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{level.name}</div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                            {level.users?.map((lu: any) => {
                              const user = users.find(u => u.id === lu.userId)
                              return user ? <Badge key={lu.id} text={`👤 ${user.name} (${user.role})`} color={user.role === 'TECHNICIAN' ? C.gn : user.role === 'CONTROLLER' ? C.cy : user.role === 'SUPERVISOR' ? C.am : C.rd} /> : null
                            })}
                            {(!level.users || level.users.length === 0) && <span style={{ color: C.td, fontSize: 11 }}>Aucune personne assignée</span>}
                          </div>
                          <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>⏱️ Délai: {level.delayMinutes} min avant escalade</div>
                        </div>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          {level.channels?.map(ch => <Badge key={ch} text={ch} color={ch === 'push' ? C.cy : ch === 'sms' ? C.am : ch === 'email' ? C.pu : C.rd} />)}
                          <button onClick={() => openEditLevel(level)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11, marginLeft: 4 }} title="Modifier ce niveau">✏️</button>
                          <button onClick={() => deleteLevel(level, rule.name)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11 }} title="Supprimer ce niveau">🗑️</button>
                        </div>
                      </div>
                      {idx < (rule.levels?.length || 0) - 1 && <div style={{ color: C.td, fontSize: 20 }}>↓</div>}
                    </div>
                  ))}
                  {(!rule.levels || rule.levels.length === 0) && (
                    <div style={{ padding: 14, background: C.s2, borderRadius: 8, color: C.td, fontSize: 12, textAlign: 'center' }}>
                      Aucun niveau. Ajoutez des niveaux pour activer l'escalade.
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )
      })}

      {/* Default rules (no zone) */}
      {rules.filter(r => !r.zone && r.isDefault).length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ color: C.gn, fontSize: 14, fontWeight: 700, marginBottom: 12 }}>🌐 Règles par défaut (toutes zones)</div>
          {rules.filter(r => !r.zone && r.isDefault).map(rule => (
            <Card key={rule.id} style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{rule.name}</div>
                  <div style={{ color: C.td, fontSize: 12, marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {rule.brand && <Badge text={rule.brand} color={C.pu} />}
                    {rule.machineType && <Badge text={rule.machineType} color={C.am} />}
                    {rule.priority && <Badge text={`Priorité: ${rule.priority}`} color={priorityColor[rule.priority] || C.td} />}
                    <Badge text="Par défaut" color={C.gn} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <Btn onClick={() => openLevelModal(rule.id, '', rule.levels?.length || 0)} color={C.cy} variant="outline" size="sm">+ Niveau</Btn>
                  <button onClick={() => openEditRule(rule)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Modifier la règle">✏️</button>
                  <button onClick={() => deleteRule(rule)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '6px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Supprimer la règle">🗑️</button>
                </div>
              </div>
              {/* Levels visualization */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {rule.levels?.sort((a, b) => a.level - b.level).map((level, idx) => (
                  <div key={level.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, padding: '10px 14px', background: C.s2, borderRadius: 8, borderLeft: `3px solid ${C.cy}` }}>
                      <div style={{ width: 28, height: 28, borderRadius: '50%', background: C.cy + '20', color: C.cy, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700 }}>{level.level}</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{level.name}</div>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                          {level.users?.map((lu: any) => {
                            const user = users.find(u => u.id === lu.userId)
                            return user ? <Badge key={lu.id} text={`👤 ${user.name} (${user.role})`} color={user.role === 'TECHNICIAN' ? C.gn : user.role === 'CONTROLLER' ? C.cy : user.role === 'SUPERVISOR' ? C.am : C.rd} /> : null
                          })}
                          {(!level.users || level.users.length === 0) && <span style={{ color: C.td, fontSize: 11 }}>Aucune personne assignée</span>}
                        </div>
                        <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>⏱️ Délai: {level.delayMinutes} min avant escalade</div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        {level.channels?.map(ch => <Badge key={ch} text={ch} color={ch === 'push' ? C.cy : ch === 'sms' ? C.am : ch === 'email' ? C.pu : C.rd} />)}
                        <button onClick={() => openEditLevel(level)} style={{ background: 'none', border: `1px solid ${C.cy}40`, color: C.cy, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11, marginLeft: 4 }} title="Modifier ce niveau">✏️</button>
                        <button onClick={() => deleteLevel(level, rule.name)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11 }} title="Supprimer ce niveau">🗑️</button>
                      </div>
                    </div>
                    {idx < (rule.levels?.length || 0) - 1 && <div style={{ color: C.td, fontSize: 20 }}>↓</div>}
                  </div>
                ))}
                {(!rule.levels || rule.levels.length === 0) && (
                  <div style={{ padding: 14, background: C.s2, borderRadius: 8, color: C.td, fontSize: 12, textAlign: 'center' }}>
                    Aucun niveau. Ajoutez des niveaux pour activer l'escalade.
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {/* Modal édition règle */}
      {editRuleId && (
        <Modal title="Modifier la règle" open={!!editRuleId} onClose={() => setEditRuleId(null)} width={520}>
          <Input label="Nom de la règle" value={editRuleForm.name} onChange={v => setEditRuleForm({ ...editRuleForm, name: v })} />
          <Select label="Zone" value={editRuleForm.zone} onChange={v => setEditRuleForm({ ...editRuleForm, zone: v })}
            options={[{ value: '', label: '— Par défaut (toutes zones) —' }, ...zones.map(z => ({ value: z, label: z }))]} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input label="Marque" value={editRuleForm.brand} onChange={v => setEditRuleForm({ ...editRuleForm, brand: v })} placeholder="KOMAX" />
            <Input label="Type machine" value={editRuleForm.machineType} onChange={v => setEditRuleForm({ ...editRuleForm, machineType: v })} placeholder="Kappa 320" />
          </div>
          <Select label="Priorité" value={editRuleForm.priority} onChange={v => setEditRuleForm({ ...editRuleForm, priority: v })}
            options={[{ value: '', label: 'Aucune' }, { value: 'LOW', label: 'Faible' }, { value: 'MEDIUM', label: 'Moyenne' }, { value: 'HIGH', label: 'Haute' }, { value: 'CRITICAL', label: 'Critique' }]} />
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: C.t, fontSize: 13, marginTop: 8 }}>
            <input type="checkbox" checked={editRuleForm.isDefault} onChange={e => setEditRuleForm({ ...editRuleForm, isDefault: e.target.checked })} />
            Règle par défaut
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
            <Btn onClick={() => setEditRuleId(null)} color={C.td} variant="outline">Annuler</Btn>
            <Btn onClick={saveRule} color={C.gn}>💾 Enregistrer</Btn>
          </div>
        </Modal>
      )}

      {/* Modal édition niveau */}
      {editLevelId && (
        <Modal title="Modifier le niveau" open={!!editLevelId} onClose={() => setEditLevelId(null)} width={520}>
          <Input label="Nom du niveau" value={editLevelForm.name} onChange={v => setEditLevelForm({ ...editLevelForm, name: v })} placeholder="Technicien local" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input label="Numéro niveau" value={String(editLevelForm.level || 1)} onChange={v => setEditLevelForm({ ...editLevelForm, level: parseInt(v) || 1 })} type="number" />
            <Input label="Délai (minutes)" value={String(editLevelForm.delayMinutes || 10)} onChange={v => setEditLevelForm({ ...editLevelForm, delayMinutes: parseInt(v) || 10 })} type="number" />
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>CANAUX</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {['push', 'sms', 'email', 'phone'].map(ch => (
                <label key={ch} style={{ display: 'flex', gap: 4, alignItems: 'center', color: C.t, fontSize: 12, padding: '4px 10px', background: C.s2, borderRadius: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editLevelForm.channels?.includes(ch)} onChange={e => {
                    const current = editLevelForm.channels || []
                    setEditLevelForm({ ...editLevelForm, channels: e.target.checked ? [...current, ch] : current.filter((c: string) => c !== ch) })
                  }} />
                  {ch}
                </label>
              ))}
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>UTILISATEURS À NOTIFIER</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4, maxHeight: 200, overflowY: 'auto' }}>
              {users.map(u => (
                <label key={u.id} style={{ display: 'flex', gap: 8, alignItems: 'center', color: C.t, fontSize: 12, padding: '6px 10px', background: C.s2, borderRadius: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editLevelForm.userIds?.includes(u.id)} onChange={e => {
                    const current = editLevelForm.userIds || []
                    setEditLevelForm({ ...editLevelForm, userIds: e.target.checked ? [...current, u.id] : current.filter((id: string) => id !== u.id) })
                  }} />
                  <span style={{ color: C.wh, fontWeight: 600 }}>{u.name}</span>
                  <Badge text={u.role} color={u.role === 'TECHNICIAN' ? C.gn : u.role === 'CONTROLLER' ? C.cy : u.role === 'SUPERVISOR' ? C.am : C.rd} />
                  <span style={{ color: C.td, fontSize: 11 }}>{u.zone || '—'}</span>
                </label>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
            <Btn onClick={() => setEditLevelId(null)} color={C.td} variant="outline">Annuler</Btn>
            <Btn onClick={saveLevel} color={C.gn}>💾 Enregistrer</Btn>
          </div>
        </Modal>
      )}

      {rules.length === 0 && <EmptyState icon="📢" text="Aucune règle d'escalade. Cliquez sur + Nouvelle règle." />}

      {/* Rule Modal */}
      <Modal title="Nouvelle règle d'escalade" open={ruleModal} onClose={() => setRuleModal(false)} width={520}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 14, marginBottom: 16, fontSize: 12, color: C.t }}>
          <strong style={{ color: C.wh }}>Étapes :</strong> 1. Choisir une zone → 2. Filtrer par marque/machine (optionnel) → 3. Ajouter les niveaux d'escalade après création
        </div>

        <Select label="Zone" value={ruleForm.zone} onChange={v => updateRuleZone(v)} required
          options={zones.map(z => ({ value: z, label: `📍 ${z} (${machines.filter(m => m.zone === z).length} machines)` }))} />

        {ruleForm.zone && (
          <div style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: C.td, fontWeight: 600, marginBottom: 6 }}>MACHINES DANS {ruleForm.zone} :</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {zoneMachines.map(m => <Badge key={m.id} text={`${m.name} (${m.brand})`} color={C.cy} />)}
            </div>
          </div>
        )}

        <Input label="Nom de la règle" value={ruleForm.name} onChange={v => setRuleForm({ ...ruleForm, name: v })} placeholder="Escalade Zone A" required />

        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Select label="Marque (optionnel)" value={ruleForm.brand} onChange={v => setRuleForm({ ...ruleForm, brand: v })}
            options={[...new Set(zoneMachines.map(m => m.brand))].map(b => ({ value: b, label: b }))} />
          <Select label="Type machine (optionnel)" value={ruleForm.machineType} onChange={v => setRuleForm({ ...ruleForm, machineType: v })}
            options={[...new Set(zoneMachines.map(m => m.type))].map(t => ({ value: t, label: t }))} />
        </div>

        <Select label="Priorité minimale (optionnel)" value={ruleForm.priority} onChange={v => setRuleForm({ ...ruleForm, priority: v })}
          options={[{ value: 'LOW', label: 'LOW' }, { value: 'MEDIUM', label: 'MEDIUM' }, { value: 'HIGH', label: 'HIGH' }, { value: 'CRITICAL', label: 'CRITICAL' }]} />

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={ruleForm.isDefault} onChange={e => setRuleForm({ ...ruleForm, isDefault: e.target.checked })} />
            <span style={{ color: C.t, fontSize: 13 }}>Règle par défaut (si aucune autre règle ne correspond)</span>
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setRuleModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={createRule} color={C.gn} disabled={!ruleForm.name || (!ruleForm.zone && !ruleForm.isDefault)}>Créer la règle</Btn>
        </div>
      </Modal>

      {/* Level Modal */}
      <Modal title="Ajouter un niveau d'escalade" open={levelModal} onClose={() => setLevelModal(false)} width={520}>
        {selectedRuleZone && (
          <div style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 16 }}>
            <div style={{ fontSize: 11, color: C.td, fontWeight: 600, marginBottom: 6 }}>PERSONNES DISPONIBLES DANS 📍 {selectedRuleZone} :</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {zoneUsers.map(u => (
                <span key={u.id} style={{ fontSize: 11, color: C.t }}>
                  {u.name} <Badge text={u.role} color={u.role === 'TECHNICIAN' ? C.gn : u.role === 'CONTROLLER' ? C.cy : C.am} />
                </span>
              ))}
              {zoneUsers.length === 0 && <span style={{ color: C.rd, fontSize: 12 }}>⚠️ Aucun utilisateur dans cette zone. Ajoutez des utilisateurs d'abord.</span>}
            </div>
          </div>
        )}

        <Input label="Nom du niveau" value={levelForm.name} onChange={v => setLevelForm({ ...levelForm, name: v })} placeholder="Technicien zone" required />

        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Numéro du niveau" value={String(levelForm.level)} onChange={v => setLevelForm({ ...levelForm, level: parseInt(v) || 1 })} type="number" />
          <Input label="Délai (minutes)" value={String(levelForm.delayMinutes)} onChange={v => setLevelForm({ ...levelForm, delayMinutes: parseInt(v) || 10 })} type="number" />
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 6, fontWeight: 500 }}>Canaux de notification</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {['push', 'sms', 'email', 'call'].map(ch => (
              <button key={ch} onClick={() => toggleChannel(ch)} style={{
                padding: '6px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none',
                background: levelForm.channels.includes(ch) ? (ch === 'push' ? C.cy : ch === 'sms' ? C.am : ch === 'email' ? C.pu : C.rd) : C.s2,
                color: levelForm.channels.includes(ch) ? '#fff' : C.td,
              }}>
                {ch === 'push' ? '📱 Push' : ch === 'sms' ? '💬 SMS' : ch === 'email' ? '📧 Email' : '📞 Appel'}
              </button>
            ))}
          </div>
        </div>

        <MultiSelect label="Personnes à notifier" selected={levelForm.userIds}
          options={zoneUsers.map(u => ({ value: u.id, label: `${u.name} (${u.role})` }))}
          onChange={ids => setLevelForm({ ...levelForm, userIds: ids })} />

        {levelForm.userIds.length === 0 && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>⚠️ Sélectionnez au moins une personne à notifier.</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setLevelModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={addLevel} color={C.gn} disabled={!levelForm.name || levelForm.userIds.length === 0}>Ajouter le niveau</Btn>
        </div>
      </Modal>
    </div>
  )
}

// ============================================
// ADMIN: PLANNED STOPS
// ============================================
function AdminStopsPage({ plannedStops, machines, onRefresh }: { plannedStops: PlannedStop[]; machines: Machine[]; onRefresh: () => void }) {
  const { askPassword } = useConfirmPassword()
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({ machineId: '', type: 'PREVENTIVE', description: '', startAt: '', endAt: '', createdBy: 'admin' })
  const stopTypeLabels: Record<string, string> = {
    SHIFT_CHANGE: '🔄 Changement d\'équipe', BREAK: '☕ Pause', PREVENTIVE: '🔧 Maintenance préventive',
    PRODUCTION_CHANGE: '🏭 Changement production', CALIBRATION: '📐 Calibration', WEEKEND: '📅 Weekend', CUSTOM: '📝 Autre'
  }
  const save = async () => {
    if (!form.machineId || !form.startAt || !form.endAt) return
    await api.post('/escalation/planned-stops', form); setModal(false); onRefresh()
  }
  const handleDelete = (ps: PlannedStop) => {
    askPassword(
      '🗑️ Supprimer arrêt planifié',
      `L'arrêt "${stopTypeLabels[ps.type] || ps.type}" de la machine ${ps.machine?.name} sera supprimé.`,
      async () => {
        await api.del(`/escalation/planned-stops/${ps.id}`)
        onRefresh()
      }
    )
  }
  return (
    <div>
      <SectionHeader title="📅 Arrêts planifiés" subtitle="Les arrêts planifiés ne génèrent pas de fausses alertes"
       action={<div style={{ marginRight: 50 }}><Btn onClick={() => { setForm({ machineId: machines[0]?.id || '', type: 'PREVENTIVE', description: '', startAt: '', endAt: '', createdBy: 'admin' }); setModal(true) }} color={C.gn}>+ Planifier un arrêt</Btn></div>} />
      {plannedStops.map(ps => (
        <Card key={ps.id} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{ps.machine?.name}</div>
              <div style={{ color: C.td, fontSize: 12 }}>{stopTypeLabels[ps.type] || ps.type} {ps.description && `— ${ps.description}`}</div>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>{new Date(ps.startAt).toLocaleString()} → {new Date(ps.endAt).toLocaleString()}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Badge text={new Date(ps.endAt) > new Date() ? 'Planifié' : 'Passé'} color={new Date(ps.endAt) > new Date() ? C.cy : C.td} />
              <button onClick={() => handleDelete(ps)} style={{ background: 'none', border: `1px solid ${C.rd}40`, color: C.rd, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }} title="Supprimer">🗑️</button>
            </div>
          </div>
        </Card>
      ))}
      {plannedStops.length === 0 && <EmptyState icon="📅" text="Aucun arrêt planifié" />}
      <Modal title="Planifier un arrêt" open={modal} onClose={() => setModal(false)}>
        <Select label="Machine" value={form.machineId} onChange={v => setForm({ ...form, machineId: v })} required
          options={machines.map(m => ({ value: m.id, label: `${m.name} (${m.zone})` }))} />
        <Select label="Type" value={form.type} onChange={v => setForm({ ...form, type: v })}
          options={Object.entries(stopTypeLabels).map(([v, l]) => ({ value: v, label: l }))} />
        <Input label="Description" value={form.description} onChange={v => setForm({ ...form, description: v })} placeholder="Calibration annuelle" />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Début" value={form.startAt} onChange={v => setForm({ ...form, startAt: v })} type="datetime-local" required />
          <Input label="Fin" value={form.endAt} onChange={v => setForm({ ...form, endAt: v })} type="datetime-local" required />
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!form.machineId || !form.startAt || !form.endAt}>Planifier</Btn>
        </div>
      </Modal>
    </div>
  )
}
// ============================================
// GLOBAL PASSWORD CONFIRM CONTEXT
// ============================================
const PasswordConfirmContext = React.createContext<{
  askPassword: (title: string, message: string, action: () => Promise<void>) => void
}>({ askPassword: () => {} })

function PasswordConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; title: string; message: string; action: null | (() => Promise<void>) }>({
    open: false, title: '', message: '', action: null
  })

  const askPassword = (title: string, message: string, action: () => Promise<void>) => {
    setState({ open: true, title, message, action })
  }

  const verifyPassword = async (password: string): Promise<boolean> => {
    try {
      const token = localStorage.getItem('excubia_token')
      const r = await fetch(`${API}/auth/verify-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ password }),
      })
      const d = await r.json()
      return d.valid === true
    } catch { return false }
  }

  const onConfirm = async (password: string): Promise<boolean> => {
    const valid = await verifyPassword(password)
    if (valid && state.action) {
      await state.action()
    }
    return valid
  }

  return (
    <PasswordConfirmContext.Provider value={{ askPassword }}>
      {children}
      <PasswordConfirmModal
        open={state.open}
        title={state.title}
        message={state.message}
        onClose={() => setState({ open: false, title: '', message: '', action: null })}
        onConfirm={onConfirm}
      />
    </PasswordConfirmContext.Provider>
  )
}

function useConfirmPassword() {
  return React.useContext(PasswordConfirmContext)
}
export { PasswordConfirmProvider, useConfirmPassword }
// ============================================
// PASSWORD CONFIRM MODAL
// ============================================
function PasswordConfirmModal({ open, title, message, onClose, onConfirm }: {
  open: boolean; title: string; message: string;
  onClose: () => void; onConfirm: (password: string) => Promise<boolean>;
}) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleConfirm = async () => {
    if (!password) { setError('Mot de passe requis'); return }
    setLoading(true)
    setError('')
    try {
      const ok = await onConfirm(password)
      if (ok) {
        setPassword('')
        onClose()
      } else {
        setError('Mot de passe incorrect')
      }
    } catch (e) {
      setError('Erreur de vérification')
    }
    setLoading(false)
  }

  if (!open) return null

  return (
    <div
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={() => { setPassword(''); setError(''); onClose() }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ background: C.s1, border: `1px solid ${C.rd}40`, borderRadius: 14, width: 420, maxWidth: '90vw', padding: 24, boxShadow: `0 20px 60px rgba(239,68,68,0.2)` }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{title}</div>
          <button onClick={() => { setPassword(''); setError(''); onClose() }} style={{ background: 'none', border: 'none', color: C.td, cursor: 'pointer', fontSize: 18 }}>✕</button>
        </div>
        <div style={{ background: C.rd + '20', border: `1px solid ${C.rd}40`, borderRadius: 8, padding: 12, marginBottom: 16 }}>
          <div style={{ color: C.rd, fontSize: 13, fontWeight: 600, marginBottom: 4 }}>⚠️ Action sensible</div>
          <div style={{ color: C.t, fontSize: 12 }}>{message}</div>
        </div>
        <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🔐 MOT DE PASSE ADMIN</label>
        <input
          type="password"
          value={password}
          onChange={e => { setPassword(e.target.value); setError('') }}
          onKeyDown={e => e.key === 'Enter' && handleConfirm()}
          placeholder="Votre mot de passe"
          autoFocus
          style={{ width: '100%', padding: '10px 14px', background: C.s2, border: `1px solid ${error ? C.rd : C.b}`, borderRadius: 6, color: C.wh, fontSize: 14, marginTop: 6, boxSizing: 'border-box' }}
        />
        {error && <div style={{ color: C.rd, fontSize: 12, marginTop: 6 }}>❌ {error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => { setPassword(''); setError(''); onClose() }} color={C.td} variant="outline" disabled={loading}>Annuler</Btn>
          <Btn onClick={handleConfirm} color={C.rd} disabled={loading || !password}>{loading ? 'Vérification...' : '🔓 Confirmer'}</Btn>
        </div>
      </div>
    </div>
  )
}
// ============================================
// ADMIN: KNOWLEDGE BASE V2
// ============================================
function AdminKnowledgePage() {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([])
  const [filterBrand, setFilterBrand] = useState('')
  const [filterCode, setFilterCode] = useState('')
  const [modal, setModal] = useState(false)
  const [selectedKb, setSelectedKb] = useState<KnowledgeEntry | null>(null)
  const [detailData, setDetailData] = useState<any>(null)
  const [form, setForm] = useState({ errorCode: '', machineType: '', brand: '', title: '', symptoms: '', causes: '', solutions: '', avgRepairTime: '', partsNeeded: '' })
  const [pwdConfirm, setPwdConfirm] = useState<{ open: boolean; action: null | (() => Promise<void>); title: string; message: string }>({ open: false, action: null, title: '', message: '' })

  const verifyPassword = async (password: string): Promise<boolean> => {
    try {
      const token = localStorage.getItem('excubia_token')
      const r = await fetch(`${API}/auth/verify-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ password }),
      })
      const d = await r.json()
      return d.valid === true
    } catch { return false }
  }

  const askPassword = (title: string, message: string, action: () => Promise<void>) => {
    setPwdConfirm({ open: true, title, message, action })
  }

  const onPasswordOk = async (password: string): Promise<boolean> => {
    const valid = await verifyPassword(password)
    if (valid && pwdConfirm.action) {
      await pwdConfirm.action()
    }
    return valid
  }
  useEffect(() => { loadKnowledge() }, [])

  const loadKnowledge = async () => {
    try {
      const d = await api.get('/knowledge')
      setEntries(d)
    } catch {}
  }

  const openDetail = async (e: KnowledgeEntry) => {
    try {
      // Recharger la fiche fraîche avant d'ouvrir
      const freshKb = await api.get(`/knowledge/${e.id}`)
      setSelectedKb(freshKb)
      const d = await api.get(`/knowledge/${e.id}/interventions`)
      setDetailData(d)
    } catch {
      setSelectedKb(e)
      setDetailData(null)
    }
  }

  const closeDetail = () => { setSelectedKb(null); setDetailData(null) }

  const save = async () => {
    if (!form.errorCode || !form.title) return
    await api.post('/knowledge', {
      ...form,
      symptoms: form.symptoms.split(',').map(s => s.trim()).filter(Boolean),
      causes: form.causes.split(',').map(s => s.trim()).filter(Boolean),
      solutions: form.solutions.split(',').map(s => s.trim()).filter(Boolean),
      partsNeeded: form.partsNeeded.split(',').map(s => s.trim()).filter(Boolean),
      avgRepairTime: parseInt(form.avgRepairTime) || null,
    })
    setModal(false); loadKnowledge()
  }

  const addSolution = async (kbId: string, solution: string) => {
    if (!solution.trim()) return
    await api.post(`/knowledge/${kbId}/solutions`, { solution: solution.trim() })
    await openDetail(entries.find(e => e.id === kbId)!)
    loadKnowledge()
  }

  const removeSolution = (kbId: string, index: number) => {
    askPassword(
      '🗑️ Supprimer solution',
      'Cette solution sera retirée de la fiche. L\'historique des interventions reste intact.',
      async () => {
        const token = localStorage.getItem('excubia_token')
        const r = await fetch(`${API}/knowledge/${kbId}/solutions/${index}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        })
        if (r.ok) {
          await openDetail(entries.find(e => e.id === kbId)!)
          loadKnowledge()
        }
      }
    )
  }

  const deleteFiche = (kbId: string) => {
    askPassword(
      '🗑️ Supprimer la fiche',
      'La fiche sera définitivement supprimée. Les tickets associés (historique) restent intacts dans la base.',
      async () => {
        await api.del(`/knowledge/${kbId}`)
        closeDetail()
        loadKnowledge()
      }
    )
  }

  // Filtrage
  const brands = Array.from(new Set(entries.map(e => e.brand).filter(Boolean)))
  const filtered = entries.filter(e => {
    if (filterBrand && e.brand !== filterBrand) return false
    if (filterCode && !e.errorCode.includes(filterCode)) return false
    return true
  })

  return (
    <div>
      <SectionHeader
        title="📚 Base de connaissances"
        subtitle={`${filtered.length} fiche${filtered.length > 1 ? 's' : ''} • Filtrable par machine et code erreur`}
        action={
          <div style={{ marginRight: 50 }}>
            <Btn onClick={() => { setForm({ errorCode: '', machineType: '', brand: '', title: '', symptoms: '', causes: '', solutions: '', avgRepairTime: '', partsNeeded: '' }); setModal(true) }} color={C.gn}>
              + Nouvelle fiche
            </Btn>
          </div>
        }
      />

      {/* Filtres */}
      <Card>
        <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🏭 MARQUE / MACHINE</label>
            <select
              value={filterBrand}
              onChange={e => setFilterBrand(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, marginTop: 4 }}
            >
              <option value="">Toutes les marques</option>
              {brands.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🚨 CODE ERREUR</label>
            <input
              value={filterCode}
              onChange={e => setFilterCode(e.target.value)}
              placeholder="4523"
              style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, marginTop: 4 }}
            />
          </div>
          <Btn onClick={() => { setFilterBrand(''); setFilterCode('') }} color={C.td} variant="outline">🔄 Reset</Btn>
        </div>
      </Card>

      {/* Liste des fiches */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 12, marginTop: 16 }}>
        {filtered.map(e => (
          <Card key={e.id}>
            <div style={{ cursor: 'pointer' }} onClick={() => openDetail(e)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <div>
                  <span style={{ color: C.rd, fontWeight: 700, fontSize: 16 }}>#{e.errorCode}</span>
                  {e.validatedBy && <Badge text="✓ VALIDÉE" color={C.gn} />}
                  <div style={{ color: C.wh, fontSize: 14, fontWeight: 600, marginTop: 2 }}>{e.title}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: C.am, fontSize: 20, fontWeight: 700 }}>{e.occurrences}×</div>
                  <div style={{ color: C.td, fontSize: 10 }}>occurrences</div>
                </div>
              </div>
              {e.brand && <div style={{ color: C.td, fontSize: 12 }}>🏭 {e.brand} {e.machineType || ''}</div>}
              {e.causes?.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ color: C.td, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>⚠️ CAUSES ({e.causes.length})</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{e.causes.slice(0, 3).map((c, i) => <Badge key={i} text={c} color={C.am} />)}</div>
                </div>
              )}
              {e.solutions?.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ color: C.td, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>✅ SOLUTIONS ({e.solutions.length})</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{e.solutions.slice(0, 3).map((s, i) => <Badge key={i} text={s} color={C.gn} />)}</div>
                </div>
              )}
              {e.avgRepairTime && <div style={{ marginTop: 6, color: C.cy, fontSize: 12 }}>⏱️ Temps moyen: {e.avgRepairTime} min</div>}
              <div style={{ marginTop: 10, padding: '6px 10px', background: C.s2, borderRadius: 6, textAlign: 'center', color: C.cy, fontSize: 11, fontWeight: 600 }}>
                👁️ Cliquer pour voir les détails
              </div>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <EmptyState icon="📚" text="Aucune fiche trouvée avec ces filtres." />}
      </div>

      {/* Modal Nouvelle fiche */}
      <Modal title="Nouvelle fiche" open={modal} onClose={() => setModal(false)} width={560}>
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Code erreur" value={form.errorCode} onChange={v => setForm({ ...form, errorCode: v })} placeholder="4523" required />
          <Input label="Titre" value={form.title} onChange={v => setForm({ ...form, title: v })} placeholder="Crimp force out of range" required />
          <Input label="Marque" value={form.brand} onChange={v => setForm({ ...form, brand: v })} placeholder="KOMAX" />
          <Input label="Modèle machine" value={form.machineType} onChange={v => setForm({ ...form, machineType: v })} placeholder="Kappa 320" />
        </div>
        <Input label="Symptômes (virgule)" value={form.symptoms} onChange={v => setForm({ ...form, symptoms: v })} placeholder="Force basse, pièce mal sertie" />
        <Input label="Causes (virgule)" value={form.causes} onChange={v => setForm({ ...form, causes: v })} placeholder="Applicateur décalé, mâchoires usées" />
        <Input label="Solutions (virgule)" value={form.solutions} onChange={v => setForm({ ...form, solutions: v })} placeholder="Réalignement, remplacement mâchoires" />
        <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 12 }}>
          <Input label="Temps moyen (min)" value={form.avgRepairTime} onChange={v => setForm({ ...form, avgRepairTime: v })} type="number" />
          <Input label="Pièces (virgule)" value={form.partsNeeded} onChange={v => setForm({ ...form, partsNeeded: v })} placeholder="KOM-2345" />
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => setModal(false)} color={C.td} variant="outline">Annuler</Btn>
          <Btn onClick={save} color={C.gn} disabled={!form.errorCode || !form.title}>Créer</Btn>
        </div>
      </Modal>
      
      {/* Modal confirmation password */}
      <PasswordConfirmModal
        open={pwdConfirm.open}
        title={pwdConfirm.title}
        message={pwdConfirm.message}
        onClose={() => setPwdConfirm({ open: false, action: null, title: '', message: '' })}
        onConfirm={onPasswordOk}
      />

      {/* Modal Détail fiche */}
      {selectedKb && (
        <Modal title={`📋 #${selectedKb.errorCode} — ${selectedKb.title}`} open={!!selectedKb} onClose={closeDetail} width={900}>
          <KnowledgeDetailView
            kb={selectedKb}
            detail={detailData}
            onAddSolution={(s) => addSolution(selectedKb.id, s)}
            onRemoveSolution={(i) => removeSolution(selectedKb.id, i)}
            onDelete={() => deleteFiche(selectedKb.id)}
            onRefresh={() => openDetail(selectedKb)}
          />
        </Modal>
      )}
    </div>
  )
}

// ============================================
// KNOWLEDGE DETAIL VIEW
// ============================================
function KnowledgeDetailView({ kb, detail, onAddSolution, onRemoveSolution, onDelete, onRefresh }: {
  kb: KnowledgeEntry; detail: any;
  onAddSolution: (s: string) => void; onRemoveSolution: (i: number) => void;
  onDelete: () => void; onRefresh: () => void;
}) {
  const [newSolution, setNewSolution] = useState('')
  const [expandedIntervention, setExpandedIntervention] = useState<string | null>(null)

  if (!detail) return <div style={{ padding: 20, color: C.td }}>Chargement...</div>

  const interventions = detail.interventions || []
  const summary = detail.actionSummary || []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.am}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>OCCURRENCES</div>
          <div style={{ color: C.am, fontSize: 24, fontWeight: 700 }}>{kb.occurrences}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.gn}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>INTERVENTIONS</div>
          <div style={{ color: C.gn, fontSize: 24, fontWeight: 700 }}>{interventions.length}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.cy}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>TEMPS MOYEN</div>
          <div style={{ color: C.cy, fontSize: 24, fontWeight: 700 }}>{kb.avgRepairTime || '—'}{kb.avgRepairTime && <span style={{ fontSize: 12 }}> min</span>}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.pu}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>MACHINE</div>
          <div style={{ color: C.pu, fontSize: 13, fontWeight: 600, marginTop: 4 }}>{kb.brand || '—'}</div>
          <div style={{ color: C.td, fontSize: 10 }}>{kb.machineType || ''}</div>
        </div>
      </div>

      {/* Symptômes / Causes */}
      {(kb.symptoms?.length > 0 || kb.causes?.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {kb.symptoms?.length > 0 && (
            <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
              <div style={{ color: C.am, fontSize: 11, fontWeight: 600, marginBottom: 6 }}>🔍 SYMPTÔMES</div>
              {kb.symptoms.map((s, i) => <div key={i} style={{ color: C.t, fontSize: 12, marginBottom: 2 }}>• {s}</div>)}
            </div>
          )}
          {kb.causes?.length > 0 && (
            <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
              <div style={{ color: '#f97316', fontSize: 11, fontWeight: 600, marginBottom: 6 }}>⚠️ CAUSES</div>
              {kb.causes.map((c, i) => <div key={i} style={{ color: C.t, fontSize: 12, marginBottom: 2 }}>• {c}</div>)}
            </div>
          )}
        </div>
      )}

      {/* Solutions validées + ajout */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ color: C.gn, fontSize: 12, fontWeight: 700 }}>✅ SOLUTIONS VALIDÉES ({kb.solutions?.length || 0})</div>
        </div>
        {kb.solutions?.map((s, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: C.s3, borderRadius: 6, marginBottom: 4 }}>
            <span style={{ color: C.t, fontSize: 12 }}>{i + 1}. {s}</span>
            <button onClick={() => onRemoveSolution(i)} style={{ background: 'none', border: 'none', color: C.rd, cursor: 'pointer', fontSize: 14 }}>🗑️</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
          <input
            value={newSolution}
            onChange={e => setNewSolution(e.target.value)}
            placeholder="Nouvelle solution à valider..."
            style={{ flex: 1, padding: '6px 10px', background: C.s3, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 12 }}
          />
          <Btn onClick={() => { onAddSolution(newSolution); setNewSolution('') }} color={C.gn} disabled={!newSolution.trim()}>+ Ajouter</Btn>
        </div>
      </div>

      {/* Stats par action */}
      {summary.length > 0 && (
        <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
          <div style={{ color: C.cy, fontSize: 12, fontWeight: 700, marginBottom: 10 }}>📊 RÉPARTITION PAR ACTION</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {summary.map((a: any, i: number) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: C.s3, borderRadius: 6 }}>
                <span style={{ color: C.t, fontSize: 12, fontWeight: 600 }}>{a.action}</span>
                <span style={{ color: C.td, fontSize: 11 }}>{a.count}× • avg {a.avgDuration || '—'}min</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Historique interventions */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
        <div style={{ color: C.pu, fontSize: 12, fontWeight: 700, marginBottom: 10 }}>📋 HISTORIQUE DES INTERVENTIONS ({interventions.length})</div>
        {interventions.length === 0 && <div style={{ color: C.td, fontSize: 12, textAlign: 'center', padding: 20 }}>Aucune intervention enregistrée</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 400, overflowY: 'auto' }}>
          {interventions.map((t: any) => {
            const expanded = expandedIntervention === t.id
            const dur = t.resolvedAt && t.createdAt ? Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000) : null
            return (
              <div key={t.id} style={{ background: C.s3, borderRadius: 6, padding: 10, borderLeft: `3px solid ${t.verificationStatus === 'PASSED' ? C.gn : C.am}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }} onClick={() => setExpandedIntervention(expanded ? null : t.id)}>
                  <div>
                    <div style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>
                      🗓️ {new Date(t.createdAt).toLocaleDateString('fr-FR')} {new Date(t.createdAt).toLocaleTimeString('fr-FR').slice(0, 5)}
                      {t.assignedTo && <span style={{ color: C.cy }}> • {t.assignedTo.name}</span>}
                      {dur && <span style={{ color: C.td }}> • {dur} min</span>}
                    </div>
                    <div style={{ color: C.t, fontSize: 11, marginTop: 2 }}>
                      🏭 {t.machine?.name} • {(t.resolutionAction || 'Autre')}
                      {t.report && <span style={{ color: C.td }}> — {t.report.substring(0, 60)}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                      {t.reportImages?.length > 0 && <Badge text={`📸 ${t.reportImages.length}`} color={C.am} />}
                      {t.reportAudio && <Badge text="🎙️ vocal" color={C.pu} />}
                      {t.sensorSnapshot && <Badge text="📊 snapshot" color={C.cy} />}
                      {t.verificationStatus === 'PASSED' && <Badge text="✓ VÉRIFIÉ" color={C.gn} />}
                    </div>
                  </div>
                  <div style={{ color: C.td, fontSize: 14 }}>{expanded ? '▲' : '▼'}</div>
                </div>
                {expanded && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.b}` }}>
                    {t.report && <div style={{ color: C.t, fontSize: 12, marginBottom: 8 }}>📝 <strong>Rapport :</strong> {t.report}</div>}
                    {t.reportImages?.length > 0 && (
                      <div style={{ marginBottom: 8 }}>
                        <div style={{ color: C.am, fontSize: 11, fontWeight: 600, marginBottom: 4 }}>📸 PHOTOS ({t.reportImages.length})</div>
                        <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
                          {t.reportImages.map((p: string, i: number) => (
                            <img key={i} src={p} alt="" style={{ width: 100, height: 70, objectFit: 'cover', borderRadius: 4, cursor: 'pointer' }} onClick={() => window.open(p, '_blank')} />
                          ))}
                        </div>
                      </div>
                    )}
                    {t.reportAudio && (
                      <div style={{ marginBottom: 8 }}>
                        <div style={{ color: C.pu, fontSize: 11, fontWeight: 600, marginBottom: 4 }}>🎙️ VOCAL</div>
                        <audio controls src={t.reportAudio} style={{ width: '100%', height: 28 }} />
                      </div>
                    )}
                    {t.sensorSnapshot && (
                      <div style={{ color: C.cy, fontSize: 11 }}>
                        📊 <strong>Snapshot :</strong> {JSON.stringify(t.sensorSnapshot).substring(0, 200)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', marginTop: 10 }}>
        <Btn onClick={onDelete} color={C.rd} variant="outline">🗑️ Supprimer la fiche</Btn>
        <Btn onClick={onRefresh} color={C.cy} variant="outline">🔄 Rafraîchir</Btn>
      </div>
    </div>
  )
}

// ============================================
// TIMELINE PAGE
// ============================================
function TimelinePage({ events, tickets, machines }: { events: Event[]; tickets: Ticket[]; machines: Machine[] }) {
  // Combiner événements et tickets en une seule timeline
  const timelineItems: { id: string; time: Date; type: string; icon: string; color: string; title: string; detail: string }[] = []

  // Événements capteurs
  events.forEach(e => {
    const isAlert = ['ERROR', 'RED', 'OVERCURRENT', 'ANOMALY'].includes(e.state)
    const isWarning = ['WARNING', 'ORANGE'].includes(e.state)
    timelineItems.push({
      id: 'e-' + e.id,
      time: new Date(e.createdAt),
      type: 'event',
      icon: isAlert ? '🔴' : isWarning ? '⚠️' : '🟢',
      color: isAlert ? C.rd : isWarning ? C.am : C.gn,
      title: `${e.machine?.name} → ${sensorIcon[e.sensorType] || '📡'} ${e.sensorType} ${e.state}`,
      detail: JSON.stringify(e.data).substring(0, 60),
    })
  })

  // Tickets
  tickets.forEach(t => {
    // Création
    timelineItems.push({
      id: 't-create-' + t.id,
      time: new Date(t.createdAt),
      type: 'ticket-create',
      icon: '🎫',
      color: C.am,
      title: `Ticket créé — ${t.machine?.name}`,
      detail: `${t.errorCode ? '#' + t.errorCode + ' ' : ''}${t.description || ''} | ${t.priority}`,
    })

    // Résolution
    if (t.resolvedAt) {
      timelineItems.push({
        id: 't-resolve-' + t.id,
        time: new Date(t.resolvedAt),
        type: 'ticket-resolve',
        icon: '✅',
        color: C.gn,
        title: `Ticket résolu — ${t.machine?.name}`,
        detail: t.report || 'Résolu',
      })
    }

    // Vérification
    if (t.verificationStatus === 'PASSED') {
      timelineItems.push({
        id: 't-verify-' + t.id,
        time: new Date(t.resolvedAt || t.createdAt),
        type: 'ticket-verify',
        icon: '🔍',
        color: C.gn,
        title: `Vérification capteurs PASSED — ${t.machine?.name}`,
        detail: 'Les 4 capteurs confirment la réparation',
      })
    }

    // Incohérence
    if (t.inconsistencyDetected) {
      timelineItems.push({
        id: 't-incoherence-' + t.id,
        time: new Date(t.resolvedAt || t.createdAt),
        type: 'ticket-incoherence',
        icon: '❌',
        color: C.rd,
        title: `Incohérence détectée — ${t.machine?.name}`,
        detail: 'Tech déclare résolu mais capteurs contredisent',
      })
    }

    // Réouverture
    if (t.status === 'REOPENED' && t.reopenedAt) {
      timelineItems.push({
        id: 't-reopen-' + t.id,
        time: new Date(t.reopenedAt),
        type: 'ticket-reopen',
        icon: '🔄',
        color: C.rd,
        title: `Ticket réouvert — ${t.machine?.name}`,
        detail: t.reopenReason || 'Réouvert automatiquement',
      })
    }
  })

  // Trier par date décroissante
  timelineItems.sort((a, b) => b.time.getTime() - a.time.getTime())

  // Grouper par jour
  const groupedByDay: Record<string, typeof timelineItems> = {}
  timelineItems.forEach(item => {
    const day = item.time.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
    if (!groupedByDay[day]) groupedByDay[day] = []
    groupedByDay[day].push(item)
  })

  return (
    <div>
      <SectionHeader title="📜 Timeline" subtitle="Fil chronologique de toute l'activité usine"
        action={<div style={{ marginRight: 50, display: 'flex', gap: 8 }}>
          <Badge text={`${events.length} événements`} color={C.cy} />
          <Badge text={`${tickets.length} tickets`} color={C.am} />
        </div>} />

      {Object.entries(groupedByDay).map(([day, items]) => (
        <div key={day} style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.cy, textTransform: 'capitalize' }}>{day}</div>
            <div style={{ flex: 1, height: 1, background: C.b }} />
            <div style={{ fontSize: 11, color: C.td }}>{items.length} activités</div>
          </div>

          <div style={{ position: 'relative', paddingLeft: 30 }}>
            {/* Ligne verticale */}
            <div style={{ position: 'absolute', left: 10, top: 0, bottom: 0, width: 2, background: C.b }} />

            {items.map((item, idx) => (
              <div key={item.id} style={{ position: 'relative', marginBottom: 8 }}>
                {/* Point sur la ligne */}
                <div style={{ position: 'absolute', left: -24, top: 10, width: 10, height: 10, borderRadius: '50%', background: item.color, border: `2px solid ${C.bg}` }} />

                <div style={{ padding: '8px 14px', background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, borderLeft: `3px solid ${item.color}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14 }}>{item.icon}</span>
                      <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{item.title}</span>
                    </div>
                    <span style={{ color: C.td, fontSize: 11, whiteSpace: 'nowrap' }}>{item.time.toLocaleTimeString()}</span>
                  </div>
                  {item.detail && <div style={{ color: C.td, fontSize: 11, marginTop: 4, marginLeft: 26 }}>{item.detail}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {timelineItems.length === 0 && <EmptyState icon="📜" text="Aucune activité enregistrée" />}
    </div>
  )
}
// ============================================
// ANALYTICS PAGE
// ============================================
function AnalyticsPage({ machines, users }: { machines: Machine[]; users: User[] }) {
  const [kpis, setKpis] = useState<any>(null)
  const [filters, setFilters] = useState({ from: '', to: '', zone: 'ALL', machineId: 'ALL', userId: 'ALL', priority: 'ALL', period: 'month' })

  const zones = [...new Set(machines.map(m => m.zone).filter(Boolean))].sort()

  const loadKpis = async () => {
    const params = new URLSearchParams()
    if (filters.period === 'today') {
      params.set('from', new Date().toISOString().split('T')[0])
    } else if (filters.period === 'week') {
      const d = new Date(); d.setDate(d.getDate() - 7); params.set('from', d.toISOString().split('T')[0])
    } else if (filters.period === 'month') {
      const d = new Date(); d.setMonth(d.getMonth() - 1); params.set('from', d.toISOString().split('T')[0])
    } else if (filters.period === 'quarter') {
      const d = new Date(); d.setMonth(d.getMonth() - 3); params.set('from', d.toISOString().split('T')[0])
    } else if (filters.from) {
      params.set('from', filters.from)
    }
    if (filters.to) params.set('to', filters.to)
    if (filters.zone !== 'ALL') params.set('zone', filters.zone)
    if (filters.machineId !== 'ALL') params.set('machineId', filters.machineId)
    if (filters.userId !== 'ALL') params.set('userId', filters.userId)
    if (filters.priority !== 'ALL') params.set('priority', filters.priority)

    try {
      const data = await api.get(`/analytics/kpis?${params.toString()}`)
      setKpis(data)
    } catch (e) { console.error(e) }
  }

  useEffect(() => { loadKpis() }, [filters])

  const exportPDF = () => {
    if (!kpis) return
    const doc = new jsPDF()
    const now = new Date().toLocaleDateString('fr-FR')
    const periodLabel = filters.period === 'today' ? "Aujourd'hui" : filters.period === 'week' ? 'Derniers 7 jours' : filters.period === 'month' ? 'Derniers 30 jours' : filters.period === 'quarter' ? 'Derniers 90 jours' : 'Toute la période'
    let y = 15

    // === PAGE 1 : HEADER + KPIs ===
    doc.setFillColor(5, 10, 18)
    doc.rect(0, 0, 210, 45, 'F')
    doc.setFontSize(24)
    doc.setTextColor(0, 229, 255)
    doc.text('EXCUBIA', 14, 18)
    doc.setFontSize(10)
    doc.setTextColor(200, 168, 78)
    doc.text('Factory AI Supervisor — Rapport complet', 14, 25)
    doc.setTextColor(150)
    doc.setFontSize(9)
    doc.text(`Généré le ${now} à ${new Date().toLocaleTimeString()}`, 14, 32)
    doc.text(`Période : ${periodLabel}`, 14, 38)
    if (filters.zone !== 'ALL') doc.text(`Zone : ${filters.zone}`, 100, 38)
    if (filters.machineId !== 'ALL') doc.text(`Machine : ${machines.find(m => m.id === filters.machineId)?.name || ''}`, 100, 32)
    doc.setTextColor(74, 94, 128)
    doc.text('Powered by FIXTRONIX — Industrial Repair Services', 14, 43)

    y = 52

    // KPIs principaux
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('1. Indicateurs clés de performance (KPIs)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Indicateur', 'Valeur', 'Objectif', 'Statut']],
      body: [
        ['Temps arrêt total', formatMinutes(kpis.summary.totalDowntimeMinutes), '< 8h/mois', kpis.summary.totalDowntimeMinutes < 480 ? '✓ OK' : '✗ Dépassé'],
        ['MTTR moyen', `${kpis.summary.mttr} min`, '< 30 min', kpis.summary.mttr < 30 ? '✓ OK' : '✗ À améliorer'],
        ['MTBF moyen', `${kpis.summary.mtbf} jours`, '> 3 jours', kpis.summary.mtbf > 3 ? '✓ OK' : '✗ Trop fréquent'],
        ['Alertes totales', String(kpis.summary.totalAlerts), '—', '—'],
        ['Tickets créés', String(kpis.summary.totalTickets), '—', '—'],
        ['Tickets ouverts', String(kpis.summary.openTickets), '0', kpis.summary.openTickets === 0 ? '✓ OK' : '✗ En attente'],
        ['Tickets résolus', String(kpis.summary.resolvedTickets), '—', '—'],
        ['Incohérences détectées', String(kpis.summary.inconsistencies), '0', kpis.summary.inconsistencies === 0 ? '✓ OK' : '✗ À investiguer'],
        ['Taux de résolution', `${kpis.summary.totalTickets > 0 ? Math.round((kpis.summary.resolvedTickets / kpis.summary.totalTickets) * 100) : 0}%`, '> 95%', '—'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === Alertes par jour ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('2. Alertes par jour', 14, y)
    y += 5

    if (kpis.alertsByDay.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Nombre d\'alertes', 'Tendance']],
        body: kpis.alertsByDay.map((a: any, i: number) => {
          const prev = i > 0 ? kpis.alertsByDay[i - 1].count : a.count
          const trend = a.count > prev ? '↑ Hausse' : a.count < prev ? '↓ Baisse' : '→ Stable'
          return [a.day, String(a.count), trend]
        }),
        theme: 'grid',
        headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
        bodyStyles: { fontSize: 8 },
        alternateRowStyles: { fillColor: [12, 19, 34] },
        styles: { textColor: [200, 213, 225] },
      })
    }

    // === PAGE 2 : MACHINES ===
    doc.addPage()
    y = 15
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('3. Performance par machine (détaillé)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Machine', 'Zone', 'Marque', 'Alertes', 'Arrêt total', 'MTTR', 'Statut', 'Score']],
      body: kpis.machineStats.map((m: any) => {
        const score = m.totalAlerts === 0 ? 'A+' : m.mttr < 15 ? 'A' : m.mttr < 30 ? 'B' : m.mttr < 45 ? 'C' : 'D'
        return [m.machineName, m.zone, m.brand, String(m.totalAlerts), formatMinutes(m.totalDowntime), `${m.mttr} min`, m.status, score]
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === DOWNTIME PAR JOUR ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('4. Temps d\'arrêt par jour (minutes)', 14, y)
    y += 5

    if (kpis.downtimeByDay.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Durée arrêt (min)', 'Coût estimé (DT)']],
        body: kpis.downtimeByDay.map((d: any) => [d.day, `${d.minutes} min`, `${Math.round(d.minutes * 58)} DT`]),
        theme: 'grid',
        headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
        bodyStyles: { fontSize: 8 },
        alternateRowStyles: { fillColor: [12, 19, 34] },
        styles: { textColor: [200, 213, 225] },
      })
    }

    // === PAGE 3 : TECHNICIENS ===
    doc.addPage()
    y = 15
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('5. Performance par technicien (détaillé)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Technicien', 'Zone', 'Tickets', 'Résolus', 'MTTR', 'Réussite', 'Incohérences', 'Score']],
      body: kpis.techStats.map((t: any) => {
        const score = t.successRate >= 95 && t.mttr < 20 ? 'A+' : t.successRate >= 90 ? 'A' : t.successRate >= 80 ? 'B' : t.successRate >= 70 ? 'C' : 'D'
        return [t.userName, t.zone, String(t.totalTickets), String(t.resolved), `${t.mttr} min`, `${t.successRate}%`, String(t.inconsistencies), score]
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === ALERTES PAR TYPE CAPTEUR ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('6. Répartition des alertes par capteur', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Type capteur', 'Nombre', 'Pourcentage']],
      body: Object.entries(kpis.alertsByType).map(([type, count]) => {
        const pct = kpis.summary.totalAlerts > 0 ? Math.round(((count as number) / kpis.summary.totalAlerts) * 100) : 0
        return [type, String(count), `${pct}%`]
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === RECOMMANDATIONS ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(200, 168, 78)
    doc.text('7. Recommandations FIXTRONIX', 14, y)
    y += 8
    doc.setFontSize(10)
    doc.setTextColor(200, 213, 225)

    // Machine la plus problématique
    if (kpis.machineStats.length > 0) {
      const worst = kpis.machineStats[0]
      doc.text(`• Machine prioritaire : ${worst.machineName} (${worst.totalAlerts} alertes, ${formatMinutes(worst.totalDowntime)} d'arrêt)`, 14, y)
      y += 6
      doc.text(`  → Recommandation : maintenance préventive à planifier`, 18, y)
      y += 8
    }

    // MTTR
    if (kpis.summary.mttr > 30) {
      doc.text(`• MTTR élevé (${kpis.summary.mttr} min) — Formation techniciens recommandée`, 14, y)
      y += 8
    }

    // Incohérences
    if (kpis.summary.inconsistencies > 0) {
      doc.text(`• ${kpis.summary.inconsistencies} incohérence(s) détectée(s) — Vérifier la qualité des interventions`, 14, y)
      y += 8
    }

    // Tickets ouverts
    if (kpis.summary.openTickets > 0) {
      doc.text(`• ${kpis.summary.openTickets} ticket(s) ouvert(s) — Interventions en attente`, 14, y)
      y += 8
    }

    doc.text(`• Prochain rapport : ${new Date(Date.now() + 30 * 86400000).toLocaleDateString('fr-FR')}`, 14, y)

    // === FOOTER sur chaque page ===
    const totalPages = doc.getNumberOfPages()
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i)
      doc.setFontSize(8)
      doc.setTextColor(74, 94, 128)
      doc.text(`EXCUBIA — Rapport confidentiel — Page ${i}/${totalPages}`, 14, 290)
      doc.text('Powered by FIXTRONIX — Industrial Repair Services', 120, 290)
    }

    doc.save(`excubia-rapport-complet-${new Date().toISOString().split('T')[0]}.pdf`)
  }

 const exportExcel = () => {
    if (!kpis) return
    const wb = XLSX.utils.book_new()

    // Sheet 1 — KPIs
    const kpiData = [
      ['EXCUBIA — Rapport Analytics'],
      ['Généré le', new Date().toLocaleDateString('fr-FR')],
      ['Période', filters.period === 'today' ? "Aujourd'hui" : filters.period === 'week' ? '7 jours' : filters.period === 'month' ? '30 jours' : 'Tout'],
      [],
      ['Indicateur', 'Valeur', 'Objectif', 'Statut'],
      ['Temps arrêt total (min)', kpis.summary.totalDowntimeMinutes, 480, kpis.summary.totalDowntimeMinutes < 480 ? 'OK' : 'Dépassé'],
      ['MTTR moyen (min)', kpis.summary.mttr, 30, kpis.summary.mttr < 30 ? 'OK' : 'À améliorer'],
      ['MTBF moyen (jours)', kpis.summary.mtbf, 3, kpis.summary.mtbf > 3 ? 'OK' : 'Trop fréquent'],
      ['Alertes totales', kpis.summary.totalAlerts],
      ['Tickets créés', kpis.summary.totalTickets],
      ['Tickets ouverts', kpis.summary.openTickets, 0, kpis.summary.openTickets === 0 ? 'OK' : 'En attente'],
      ['Tickets résolus', kpis.summary.resolvedTickets],
      ['Incohérences', kpis.summary.inconsistencies, 0, kpis.summary.inconsistencies === 0 ? 'OK' : 'À investiguer'],
      ['Taux résolution (%)', kpis.summary.totalTickets > 0 ? Math.round((kpis.summary.resolvedTickets / kpis.summary.totalTickets) * 100) : 0, 95],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(kpiData), 'KPIs')

    // Sheet 2 — Machines
    const machData = [
      ['Machine', 'Zone', 'Marque', 'Alertes', 'Arrêt total (min)', 'MTTR (min)', 'Statut', 'Score'],
      ...kpis.machineStats.map((m: any) => {
        const score = m.totalAlerts === 0 ? 'A+' : m.mttr < 15 ? 'A' : m.mttr < 30 ? 'B' : m.mttr < 45 ? 'C' : 'D'
        return [m.machineName, m.zone, m.brand, m.totalAlerts, m.totalDowntime, m.mttr, m.status, score]
      })
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(machData), 'Machines')

    // Sheet 3 — Techniciens
    const techData = [
      ['Technicien', 'Zone', 'Tickets', 'Résolus', 'MTTR (min)', 'Réussite (%)', 'Incohérences', 'Score'],
      ...kpis.techStats.map((t: any) => {
        const score = t.successRate >= 95 && t.mttr < 20 ? 'A+' : t.successRate >= 90 ? 'A' : t.successRate >= 80 ? 'B' : 'C'
        return [t.userName, t.zone, t.totalTickets, t.resolved, t.mttr, t.successRate, t.inconsistencies, score]
      })
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(techData), 'Techniciens')

    // Sheet 4 — Alertes par jour
    const alertData = [
      ['Date', 'Nombre alertes', 'Tendance'],
      ...kpis.alertsByDay.map((a: any, i: number) => {
        const prev = i > 0 ? kpis.alertsByDay[i - 1].count : a.count
        return [a.day, a.count, a.count > prev ? 'Hausse' : a.count < prev ? 'Baisse' : 'Stable']
      })
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(alertData), 'Alertes par jour')

    // Sheet 5 — Downtime par jour
    const downData = [
      ['Date', 'Durée arrêt (min)', 'Coût estimé (DT)'],
      ...kpis.downtimeByDay.map((d: any) => [d.day, d.minutes, Math.round(d.minutes * 58)])
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(downData), 'Downtime par jour')

    // Sheet 6 — Alertes par capteur
    const sensorData = [
      ['Type capteur', 'Nombre', 'Pourcentage (%)'],
      ...Object.entries(kpis.alertsByType).map(([type, count]) => [type, count, kpis.summary.totalAlerts > 0 ? Math.round(((count as number) / kpis.summary.totalAlerts) * 100) : 0])
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sensorData), 'Par capteur')

    XLSX.writeFile(wb, `excubia-rapport-complet-${new Date().toISOString().split('T')[0]}.xlsx`)
  }

  const formatMinutes = (min: number) => {
    if (min < 60) return `${min} min`
    const h = Math.floor(min / 60)
    const m = min % 60
    return `${h}h ${m}min`
  }

  return (
    <div>
      <SectionHeader title="📊 Analytics" subtitle="KPIs et performance de l'usine"
        action={<div style={{ marginRight: 50, display: 'flex', gap: 8 }}>
          <Btn onClick={exportPDF} color={C.rd} variant="outline" size="sm">📄 PDF</Btn>
          <Btn onClick={exportExcel} color={C.gn} variant="outline" size="sm">📊 Excel</Btn>
          <Btn onClick={loadKpis} color={C.cy} variant="outline" size="sm">🔄 Rafraîchir</Btn>
        </div>} />

      {/* Filtres */}
      <Card style={{ marginBottom: 20, padding: 16 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>PÉRIODE</div>
            <div style={{ display: 'flex', gap: 4 }}>
              {[{ v: 'today', l: "Aujourd'hui" }, { v: 'week', l: '7 jours' }, { v: 'month', l: '30 jours' }, { v: 'quarter', l: '90 jours' }, { v: 'all', l: 'Tout' }].map(p => (
                <Btn key={p.v} onClick={() => setFilters(f => ({ ...f, period: p.v }))} variant={filters.period === p.v ? 'filled' : 'outline'} size="sm">{p.l}</Btn>
              ))}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>ZONE</div>
            <div style={{ display: 'flex', gap: 4 }}>
              <Btn onClick={() => setFilters(f => ({ ...f, zone: 'ALL' }))} variant={filters.zone === 'ALL' ? 'filled' : 'outline'} size="sm">Toutes</Btn>
              {zones.map(z => <Btn key={z} onClick={() => setFilters(f => ({ ...f, zone: z }))} variant={filters.zone === z ? 'filled' : 'outline'} size="sm">📍 {z}</Btn>)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>MACHINE</div>
            <select value={filters.machineId} onChange={e => setFilters(f => ({ ...f, machineId: e.target.value }))}
              style={{ padding: '4px 8px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 12, fontFamily: 'inherit' }}>
              <option value="ALL">Toutes</option>
              {machines.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>TECHNICIEN</div>
            <select value={filters.userId} onChange={e => setFilters(f => ({ ...f, userId: e.target.value }))}
              style={{ padding: '4px 8px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 12, fontFamily: 'inherit' }}>
              <option value="ALL">Tous</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>PRIORITÉ</div>
            <div style={{ display: 'flex', gap: 4 }}>
              {['ALL', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(p => (
                <Btn key={p} onClick={() => setFilters(f => ({ ...f, priority: p }))} color={p === 'ALL' ? C.cy : priorityColor[p] || C.td}
                  variant={filters.priority === p ? 'filled' : 'outline'} size="sm">{p === 'ALL' ? 'Toutes' : p}</Btn>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {!kpis ? <EmptyState icon="⏳" text="Chargement..." /> : (
        <>
          {/* KPIs globaux */}
          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
            <StatCard label="Temps d'arrêt" value={formatMinutes(kpis.summary.totalDowntimeMinutes)} color={kpis.summary.totalDowntimeMinutes > 300 ? C.rd : C.am} icon="⏱️" />
            <StatCard label="MTTR moyen" value={`${kpis.summary.mttr} min`} color={kpis.summary.mttr > 30 ? C.am : C.gn} icon="🔧" />
            <StatCard label="MTBF moyen" value={`${kpis.summary.mtbf} j`} color={kpis.summary.mtbf < 2 ? C.rd : C.gn} icon="📅" />
            <StatCard label="Alertes" value={kpis.summary.totalAlerts} color={C.cy} icon="🔔" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
            <StatCard label="Tickets total" value={kpis.summary.totalTickets} color={C.wh} icon="🎫" />
            <StatCard label="Tickets ouverts" value={kpis.summary.openTickets} color={kpis.summary.openTickets > 0 ? C.am : C.gn} icon="📬" />
            <StatCard label="Résolus" value={kpis.summary.resolvedTickets} color={C.gn} icon="✅" />
            <StatCard label="Incohérences" value={kpis.summary.inconsistencies} color={kpis.summary.inconsistencies > 0 ? C.rd : C.gn} icon="⚠️" />
          </div>

          {/* Graphiques */}
          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16, marginBottom: 20 }}>
            {/* Alertes par jour */}
            <Card>
              <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📈 Alertes par jour</h3>
              {kpis.alertsByDay.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={kpis.alertsByDay}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="day" tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 12 }} />
                    <Bar dataKey="count" fill={C.cy} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyState icon="📈" text="Aucune donnée" />}
            </Card>

            {/* Downtime par jour */}
            <Card>
              <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>⏱️ Temps d'arrêt par jour (min)</h3>
              {kpis.downtimeByDay.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={kpis.downtimeByDay}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="day" tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} unit=" min" />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 12 }} />
                    <Bar dataKey="minutes" fill={C.am} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyState icon="⏱️" text="Aucune donnée" />}
            </Card>
          </div>

          {/* Alertes par type capteur */}
          <Card style={{ marginBottom: 20 }}>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Alertes par type de capteur</h3>
            {Object.keys(kpis.alertsByType).length > 0 ? (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={Object.entries(kpis.alertsByType).map(([type, count]) => ({ type, count }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                  <XAxis dataKey="type" tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} />
                  <YAxis tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} />
                  <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 12 }} />
                  <Bar dataKey="count" fill={C.pu} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <EmptyState icon="📡" text="Aucune donnée" />}
          </Card>

          {/* Stats par machine */}
          <Card style={{ marginBottom: 20 }}>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🏭 Performance par machine</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Machine', 'Zone', 'Alertes', 'Arrêt total', 'MTTR', 'Statut'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '8px 12px', color: C.td, fontSize: 11, fontWeight: 600, borderBottom: `1px solid ${C.b}`, textTransform: 'uppercase' as const }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {kpis.machineStats.map((m: any) => (
                    <tr key={m.machineId} style={{ borderBottom: `1px solid ${C.b}` }}>
                      <td style={{ padding: '10px 12px', color: C.wh, fontSize: 13, fontWeight: 600 }}>{m.machineName}</td>
                      <td style={{ padding: '10px 12px', color: C.td, fontSize: 12 }}>📍 {m.zone}</td>
                      <td style={{ padding: '10px 12px', color: C.cy, fontSize: 13, fontWeight: 600 }}>{m.totalAlerts}</td>
                      <td style={{ padding: '10px 12px', color: m.totalDowntime > 120 ? C.rd : C.am, fontSize: 13, fontWeight: 600 }}>{formatMinutes(m.totalDowntime)}</td>
                      <td style={{ padding: '10px 12px', color: m.mttr > 30 ? C.am : C.gn, fontSize: 13, fontWeight: 600 }}>{m.mttr} min</td>
                      <td style={{ padding: '10px 12px' }}><Badge text={m.status} color={statusColor[m.status] || C.td} /></td>
                    </tr>
                  ))}
                  {kpis.machineStats.length === 0 && (
                    <tr><td colSpan={6} style={{ padding: 20, textAlign: 'center', color: C.td }}>Aucune donnée</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Stats par technicien */}
          <Card>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>👷 Performance par technicien</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Technicien', 'Zone', 'Tickets', 'Résolus', 'MTTR', 'Réussite', 'Incohérences'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '8px 12px', color: C.td, fontSize: 11, fontWeight: 600, borderBottom: `1px solid ${C.b}`, textTransform: 'uppercase' as const }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {kpis.techStats.map((t: any) => (
                    <tr key={t.userId} style={{ borderBottom: `1px solid ${C.b}` }}>
                      <td style={{ padding: '10px 12px', color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.userName}</td>
                      <td style={{ padding: '10px 12px', color: C.td, fontSize: 12 }}>{t.zone}</td>
                      <td style={{ padding: '10px 12px', color: C.cy, fontSize: 13, fontWeight: 600 }}>{t.totalTickets}</td>
                      <td style={{ padding: '10px 12px', color: C.gn, fontSize: 13, fontWeight: 600 }}>{t.resolved}</td>
                      <td style={{ padding: '10px 12px', color: t.mttr > 30 ? C.am : C.gn, fontSize: 13, fontWeight: 600 }}>{t.mttr} min</td>
                      <td style={{ padding: '10px 12px', color: t.successRate >= 90 ? C.gn : t.successRate >= 70 ? C.am : C.rd, fontSize: 13, fontWeight: 600 }}>{t.successRate}%</td>
                      <td style={{ padding: '10px 12px', color: t.inconsistencies > 0 ? C.rd : C.gn, fontSize: 13, fontWeight: 600 }}>{t.inconsistencies}</td>
                    </tr>
                  ))}
                  {kpis.techStats.length === 0 && (
                    <tr><td colSpan={7} style={{ padding: 20, textAlign: 'center', color: C.td }}>Aucune donnée</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
// ============================================
// CAMERA GRID
// ============================================
function CameraGrid({ jetsonIp, sensors }: { jetsonIp: string; sensors: string[] }) {
  const [cameras, setCameras] = useState<any[]>([])
  const [fullscreen, setFullscreen] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const loadCameras = async () => {
      try {
        const r = await fetch(`http://${jetsonIp}:8080/api/cameras`)
        const data = await r.json()
        setCameras(data.cameras || [])
      } catch {
        // Caméras par défaut si le Jetson ne répond pas
        setCameras([
          { id: 'csi0', type: 'CSI', role: 'screen', label: '📷 Écran HMI', status: 'offline', port: 8081 },
          { id: 'usb_thermo', type: 'USB', role: 'thermal', label: '🔥 Thermique', status: 'offline', port: 8082 },
          { id: 'usb_inside', type: 'USB', role: 'inside', label: '🔍 Intérieur', status: 'offline', port: 8083 },
        ])
      }
      setLoading(false)
    }
    loadCameras()
    const interval = setInterval(loadCameras, 30000)
    return () => clearInterval(interval)
  }, [jetsonIp])

  const roleIcon: Record<string, string> = { screen: '📷', thermal: '🔥', inside: '🔍', global: '🌐', unknown: '🔌' }
  const roleLabel: Record<string, string> = { screen: 'Écran HMI', thermal: 'Thermique', inside: 'Intérieur machine', global: 'Vue globale', unknown: 'Non assigné' }

  if (loading) return <EmptyState icon="⏳" text="Connexion aux caméras..." />

  // Fullscreen mode
  if (fullscreen) {
    const cam = cameras.find(c => c.id === fullscreen)
    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={() => setFullscreen(null)} style={{ background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, padding: '6px 12px', color: C.cy, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>← Mosaïque</button>
            <span style={{ color: C.wh, fontSize: 15, fontWeight: 600 }}>{cam?.label}</span>
            <Badge text="LIVE" color={C.gn} />
          </div>
          <Badge text={cam?.status || 'unknown'} color={cam?.status === 'simulated' ? C.am : cam?.status === 'detected' ? C.gn : C.rd} />
        </div>
        <div style={{ background: '#000', borderRadius: 10, overflow: 'hidden', position: 'relative', width: '100%', aspectRatio: '16/9' }}>
          {cam?.status !== 'offline' ? (
            <img src={`http://${jetsonIp}:${cam?.port}/video?device=${cam?.device || 0}`} alt={cam?.label}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
          ) : null}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            {cam?.status === 'offline' && (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 40 }}>{roleIcon[cam?.role] || '📷'}</div>
                <div style={{ color: C.td, fontSize: 13, marginTop: 8 }}>Caméra hors ligne</div>
              </div>
            )}
          </div>
          {/* Overlay info */}
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '8px 12px', background: 'linear-gradient(transparent, rgba(0,0,0,0.8))' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: C.wh, fontSize: 11 }}>{roleLabel[cam?.role] || cam?.role}</span>
              <span style={{ color: C.td, fontSize: 10 }}>{new Date().toLocaleTimeString()}</span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Grid mode
  return (
    <div style={{ display: 'grid', gridTemplateColumns: cameras.length > 2 ? 'repeat(3, 1fr)' : cameras.length === 2 ? '1fr 1fr' : '1fr', gap: 12 }}>
      {cameras.map(cam => (
        <div key={cam.id} onClick={() => setFullscreen(cam.id)}
          style={{ background: '#000', borderRadius: 10, overflow: 'hidden', position: 'relative', cursor: 'pointer', aspectRatio: '16/9', border: `1px solid ${C.b}`, transition: 'all 0.3s' }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = C.cy + '50' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = C.b }}>

          {/* Stream ou placeholder */}
          {cam.status !== 'offline' ? (
            <img src={`http://${jetsonIp}:${cam.port}/video?device=${cam.device || 0}`} alt={cam.label}
              style={{ width: '100%', height: '100%', objectFit: 'contain', position: 'absolute', top: 0, left: 0 }}
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
          ) : null}

          {/* Placeholder quand offline ou en attente */}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {(cam.status === 'offline' || cam.status === 'simulated') && (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 30, opacity: 0.5 }}>{roleIcon[cam.role] || '📷'}</div>
                <div style={{ color: C.td, fontSize: 10, marginTop: 4 }}>{cam.status === 'simulated' ? 'Simulé' : 'Hors ligne'}</div>
              </div>
            )}
          </div>

          {/* Top overlay — label + status */}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: '6px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: C.wh, fontSize: 10, fontWeight: 600, textShadow: '0 1px 3px rgba(0,0,0,0.8)' }}>{cam.label}</span>
            <Badge text={cam.status === 'detected' ? 'LIVE' : cam.status === 'simulated' ? 'SIM' : 'OFF'} color={cam.status === 'detected' ? C.gn : cam.status === 'simulated' ? C.am : C.rd} />
          </div>

          {/* Bottom overlay — role */}
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '4px 8px', background: 'linear-gradient(transparent, rgba(0,0,0,0.7))' }}>
            <span style={{ color: C.td, fontSize: 9 }}>{roleLabel[cam.role] || cam.role} • Port {cam.port}</span>
          </div>
        </div>
      ))}
    </div>
  )
}
// ============================================
// TICKET DETAIL MODAL (ADMIN) — COMPLET
// ============================================
function TicketDetailModal({ ticket: t, onClose }: { ticket: Ticket; onClose: () => void }) {
  const [knowledge, setKnowledge] = useState<any>(null)
  const [prevTickets, setPrevTickets] = useState<any[]>([])
  const [escalationHistory, setEscalationHistory] = useState<any[]>([])
  const [matchingRule, setMatchingRule] = useState<any>(null)
  const [allUsers, setAllUsers] = useState<any[]>([])

  useEffect(() => {
    if (t.errorCode) {
      api.get('/knowledge').then(data => {
        const match = data.find((k: any) => k.errorCode === t.errorCode)
        setKnowledge(match)
      }).catch(() => {})
      api.get('/tickets').then(data => {
        const matching = data.filter((tk: any) =>
          tk.errorCode === t.errorCode &&
          tk.id !== t.id &&
          tk.machine?.id === t.machine?.id &&
          tk.report
        ).sort((a: any, b: any) => new Date(b.resolvedAt || b.createdAt).getTime() - new Date(a.resolvedAt || a.createdAt).getTime())
        setPrevTickets(matching)
      }).catch(() => {})
    }
    // Charger l'historique d'escalade réel
    api.get(`/escalation/history/${t.id}`).then(data => setEscalationHistory(data || [])).catch(() => {})
    // Charger la règle d'escalade qui s'applique à cette machine
    api.get('/escalation/rules').then(rules => {
      const machine = t.machine
      if (!machine) return
      // Chercher la règle la plus spécifique : zone + brand + type
      let rule = rules.find((r: any) => r.zone === machine.zone && r.brand === machine.brand && r.machineType === machine.type)
      if (!rule) rule = rules.find((r: any) => r.zone === machine.zone && r.brand === machine.brand)
      if (!rule) rule = rules.find((r: any) => r.zone === machine.zone)
      if (!rule) rule = rules.find((r: any) => r.isDefault)
      setMatchingRule(rule)
    }).catch(() => {})
    api.get('/users').then(data => setAllUsers(data || [])).catch(() => {})
  }, [t.id, t.errorCode])

  const duration = t.resolvedAt ? Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000) : null
  const assignedAt = (t as any).assignedAt || (t.userId ? t.createdAt : null)
  const waitTime = assignedAt && t.resolvedAt ? Math.round((new Date(assignedAt).getTime() - new Date(t.createdAt).getTime()) / 60000) : null
  const repairTime = assignedAt && t.resolvedAt ? Math.round((new Date(t.resolvedAt).getTime() - new Date(assignedAt).getTime()) / 60000) : null

  // Construire la timeline du ticket
  const timeline: { time: Date; icon: string; label: string; color: string; detail?: string }[] = []

  timeline.push({ time: new Date(t.createdAt), icon: '🎫', label: 'Ticket créé automatiquement', color: C.am, detail: `${t.errorCode ? '#' + t.errorCode + ' — ' : ''}${t.description}` })

  // Escalade basée sur la vraie règle d'escalade
  const createdTime = new Date(t.createdAt).getTime()
  const assignedTime = t.assignedAt ? new Date(t.assignedAt).getTime() : Infinity

  if (matchingRule && matchingRule.levels) {
    const sortedLevels = [...matchingRule.levels].sort((a: any, b: any) => a.level - b.level)
    sortedLevels.forEach((level: any) => {
      const escTimeMs = createdTime + (level.delayMinutes * 60000)
      const now = Date.now()
      const shouldHaveTriggered = escTimeMs < assignedTime && escTimeMs < now

      // Chercher les notifications réelles pour ce niveau
      const sentNotifs = escalationHistory.filter((n: any) => n.levelId === level.id)

      // Assignees pour ce niveau (lookup via userId)
      const assignees = level.users?.map((lu: any) => {
        const user = allUsers.find(u => u.id === lu.userId)
        return user
      }).filter(Boolean) || []
      const assigneeNames = assignees.length > 0
        ? assignees.map((u: any) => `${u.name} (${u.role})`).join(', ')
        : 'Aucun destinataire configuré'

        // Déterminer si escalade déclenchée ou non
      const resolvedBeforeEscalation = t.resolvedAt && new Date(t.resolvedAt).getTime() < escTimeMs
      const assignedBeforeEscalation = t.assignedAt && assignedTime < escTimeMs

      // Canaux
      const channels = level.channels || []
      const channelDetail = channels.map((ch: string) => {
      const notif = sentNotifs.find((n: any) => n.channel === ch)
        if (notif) {
          return `✅ ${ch.toUpperCase()} envoyé à ${notif.user?.name || 'inconnu'} (${new Date(notif.sentAt).toLocaleTimeString()})`
        } else if (resolvedBeforeEscalation || assignedBeforeEscalation) {
          return `⏭️ ${ch.toUpperCase()} non déclenché`
        } else if (shouldHaveTriggered) {
          return `⚠️ ${ch.toUpperCase()} non confirmé`
        } else {
          return `⏳ ${ch.toUpperCase()} prévu`
        }
      }).join('\n')

      const status = sentNotifs.length > 0
        ? '✅ NOTIFIÉ'
        : resolvedBeforeEscalation
          ? '⏭️ NON DÉCLENCHÉ (résolu avant)'
          : assignedBeforeEscalation
            ? '⏭️ NON DÉCLENCHÉ (pris en charge avant)'
            : shouldHaveTriggered
              ? '⚠️ NON NOTIFIÉ (vérifier système notifications)'
              : '⏳ EN ATTENTE'

      timeline.push({
        time: new Date(escTimeMs),
        icon: level.level === 1 ? '📢' : level.level === 2 ? '⚠️' : level.level === 3 ? '🚨' : '🔴',
        label: `Niveau ${level.level} — ${level.name}`,
        color: level.level === 1 ? C.am : level.level === 2 ? '#f97316' : level.level === 3 ? C.rd : C.rd,
        detail: `⏱️ Après ${level.delayMinutes} min\n👥 Destinataires : ${assigneeNames}\n📡 Statut : ${status}\n${channelDetail}`
      })
    })
  } else {
    // Pas de règle trouvée
    timeline.push({
      time: new Date(createdTime),
      icon: '⚠️',
      label: 'Aucune règle d\'escalade configurée',
      color: C.am,
      detail: 'Aucune règle d\'escalade ne correspond à cette machine. Configurez une règle dans Admin → Règles d\'escalade.'
    })
  }

  if (t.assignedAt) {
    timeline.push({ time: new Date(t.assignedAt), icon: '👤', label: `Pris en charge par ${t.assignedTo?.name || 'Technicien'}`, color: C.cy, detail: `Temps d'attente : ${waitTime} min` })
  }

  if (t.resolvedAt) {
    timeline.push({ time: new Date(t.resolvedAt), icon: '✅', label: 'Déclaré résolu par le technicien', color: C.gn, detail: `Temps de réparation : ${repairTime} min` })
  }

  if (t.verificationStatus === 'PASSED') {
    timeline.push({ time: new Date(t.resolvedAt || t.createdAt), icon: '🔍', label: 'Vérification capteurs — PASSED', color: C.gn, detail: 'Les 4 capteurs confirment la réparation' })
  }
  if (t.verificationStatus === 'FAILED' || t.inconsistencyDetected) {
    timeline.push({ time: new Date(t.resolvedAt || t.createdAt), icon: '❌', label: 'Vérification capteurs — ÉCHOUÉE', color: C.rd, detail: 'Incohérence : capteurs contredisent le technicien' })
  }

  if (t.status === 'REOPENED' && (t as any).reopenedAt) {
    timeline.push({ time: new Date((t as any).reopenedAt), icon: '🔄', label: 'Ticket réouvert automatiquement', color: C.rd, detail: (t as any).reopenReason || 'Capteurs détectent toujours le problème' })
  }

  if (t.status === 'CLOSED') {
    timeline.push({ time: new Date(t.resolvedAt || t.createdAt), icon: '🔒', label: 'Ticket fermé', color: C.td, detail: 'Période d\'observation terminée sans récidive' })
  }

  timeline.sort((a, b) => a.time.getTime() - b.time.getTime())

  // Export PDF du ticket
  const exportTicketPDF = () => {
    const doc = new jsPDF()
    const now = new Date().toLocaleDateString('fr-FR')

    // Header
    doc.setFillColor(5, 10, 18)
    doc.rect(0, 0, 210, 40, 'F')
    doc.setFontSize(20)
    doc.setTextColor(0, 229, 255)
    doc.text('EXCUBIA', 14, 16)
    doc.setFontSize(10)
    doc.setTextColor(200, 168, 78)
    doc.text('Fiche détaillée d\'intervention', 14, 23)
    doc.setTextColor(150)
    doc.setFontSize(9)
    doc.text(`Généré le ${now}`, 14, 30)
    doc.text(`Ticket ID : ${t.id.substring(0, 8)}...`, 14, 36)
    doc.setTextColor(74, 94, 128)
    doc.text('CONFIDENTIEL — Powered by FIXTRONIX', 100, 36)

    let y = 48

    // Machine
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('1. Machine', 14, y)
    y += 5
    autoTable(doc, {
      startY: y,
      body: [
        ['Machine', t.machine?.name || '—'],
        ['Marque / Type', `${t.machine?.brand} • ${t.machine?.type}`],
        ['Zone / Ligne', `${t.machine?.zone} • Ligne ${t.machine?.line || '—'}`],
        ['Statut actuel', t.machine?.status || '—'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80] },
      bodyStyles: { fontSize: 9 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } },
      styles: { textColor: [200, 213, 225] },
      alternateRowStyles: { fillColor: [12, 19, 34] },
    })

    // Ticket
    y = (doc as any).lastAutoTable.finalY + 8
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('2. Détails du ticket', 14, y)
    y += 5
    autoTable(doc, {
      startY: y,
      body: [
        ['Code erreur', t.errorCode ? `#${t.errorCode}` : 'Aucun'],
        ['Description', t.description || '—'],
        ['Priorité', t.priority],
        ['Statut', t.status],
        ['Créé le', new Date(t.createdAt).toLocaleString()],
        ['Assigné à', t.assignedTo?.name || 'Non assigné'],
        ['Temps d\'attente', waitTime !== null ? `${waitTime} min` : 'N/A'],
        ['Temps de réparation', repairTime !== null ? `${repairTime} min` : 'N/A'],
        ['Durée totale', duration !== null ? `${duration} min` : 'En cours'],
        ['Résolu le', t.resolvedAt ? new Date(t.resolvedAt).toLocaleString() : 'Non résolu'],
      ],
      theme: 'grid',
      bodyStyles: { fontSize: 9 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } },
      styles: { textColor: [200, 213, 225] },
      alternateRowStyles: { fillColor: [12, 19, 34] },
    })

    // Rapport
    if (t.report) {
      y = (doc as any).lastAutoTable.finalY + 8
      doc.setFontSize(13)
      doc.setTextColor(16, 185, 129)
      doc.text('3. Rapport du technicien', 14, y)
      y += 6
      doc.setFontSize(10)
      doc.setTextColor(200, 213, 225)
      doc.text(t.report, 14, y, { maxWidth: 180 })
      y += Math.ceil(t.report.length / 80) * 6 + 4
    }

    // Vérification
    y += 4
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('4. Vérification capteurs', 14, y)
    y += 6
    doc.setFontSize(10)
    if (t.verificationStatus === 'PASSED') {
      doc.setTextColor(16, 185, 129)
      doc.text('PASSED — Les capteurs confirment la réparation', 14, y)
    } else if (t.verificationStatus === 'FAILED' || t.inconsistencyDetected) {
      doc.setTextColor(239, 68, 68)
      doc.text('ÉCHOUÉ — Incohérence détectée entre le rapport et les capteurs', 14, y)
    } else {
      doc.setTextColor(150)
      doc.text('En attente de vérification', 14, y)
    }

    // Timeline
    y += 10
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('5. Chronologie de l\'intervention', 14, y)
    y += 5
    autoTable(doc, {
      startY: y,
      head: [['Heure', 'Événement', 'Détail']],
      body: timeline.map(e => [e.time.toLocaleTimeString(), `${e.icon} ${e.label}`, e.detail || '']),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      styles: { textColor: [200, 213, 225] },
      alternateRowStyles: { fillColor: [12, 19, 34] },
    })

    // Knowledge
    if (knowledge) {
      doc.addPage()
      y = 15
      doc.setFontSize(13)
      doc.setTextColor(0, 229, 255)
      doc.text(`6. Fiche base de connaissances — #${t.errorCode}`, 14, y)
      y += 5
      autoTable(doc, {
        startY: y,
        body: [
          ['Titre', knowledge.title],
          ['Occurrences', String(knowledge.occurrences || 0)],
          ['Temps moyen', knowledge.avgRepairTime || '—'],
          ['Symptômes', (knowledge.symptoms || []).join(', ')],
          ['Causes', (knowledge.causes || []).join(', ')],
          ['Solutions', (knowledge.solutions || []).join(' | ')],
          ['Pièces', (knowledge.partsNeeded || []).join(', ')],
        ],
        theme: 'grid',
        bodyStyles: { fontSize: 9 },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
        styles: { textColor: [200, 213, 225] },
        alternateRowStyles: { fillColor: [12, 19, 34] },
      })

      // Interventions précédentes
      if (prevTickets.length > 0) {
        y = (doc as any).lastAutoTable.finalY + 10
        doc.setFontSize(13)
        doc.setTextColor(139, 92, 246)
        doc.text(`7. Interventions précédentes pour #${t.errorCode}`, 14, y)
        y += 5
        autoTable(doc, {
          startY: y,
          head: [['Date', 'Technicien', 'Rapport', 'Durée', 'Vérifié']],
          body: prevTickets.map((pt: any) => {
            const d = pt.resolvedAt ? `${Math.round((new Date(pt.resolvedAt).getTime() - new Date(pt.createdAt).getTime()) / 60000)} min` : '—'
            return [new Date(pt.createdAt).toLocaleDateString(), pt.assignedTo?.name || '—', (pt.report || '').substring(0, 50), d, pt.verificationStatus === 'PASSED' ? '✓' : '✗']
          }),
          theme: 'grid',
          headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
          bodyStyles: { fontSize: 8 },
          styles: { textColor: [200, 213, 225] },
          alternateRowStyles: { fillColor: [12, 19, 34] },
        })
      }
    }

    // Footer
    const totalPages = doc.getNumberOfPages()
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i)
      doc.setFontSize(8)
      doc.setTextColor(74, 94, 128)
      doc.text(`EXCUBIA — Fiche intervention confidentielle — Page ${i}/${totalPages}`, 14, 290)
      doc.text('Powered by FIXTRONIX — Industrial Repair Services', 110, 290)
    }

    doc.save(`excubia-ticket-${t.errorCode || t.id.substring(0, 8)}-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  // Imprimer
  const printTicket = () => {
    exportTicketPDF()
  }

  return (
    <Modal open={true} onClose={onClose} title={`🎫 Ticket — ${t.machine?.name}`} width={750}>
      {/* Actions en haut */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, justifyContent: 'flex-end' }}>
        <Btn onClick={exportTicketPDF} color={C.rd} variant="outline" size="sm">📄 Export PDF</Btn>
        <Btn onClick={printTicket} color={C.td} variant="outline" size="sm">🖨️ Imprimer</Btn>
        <Btn onClick={() => { navigator.clipboard.writeText(`Ticket ${t.errorCode ? '#' + t.errorCode : ''} — ${t.machine?.name}\n${t.description}\nStatut: ${t.status}\nTechnicien: ${t.assignedTo?.name || 'Non assigné'}\nRapport: ${t.report || 'Aucun'}`) }} color={C.td} variant="outline" size="sm">📋 Copier</Btn>
      </div>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, color: C.wh }}>{t.machine?.name}</div>
          <div style={{ color: C.td, fontSize: 12, marginTop: 4 }}>{t.machine?.brand} • {t.machine?.type} • 📍 {t.machine?.zone} • Ligne {t.machine?.line || '—'}</div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
          <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
        </div>
      </div>

      {/* Info ticket — grille 4 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 16 }}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>CODE ERREUR</div>
          <div style={{ color: t.errorCode ? C.rd : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{t.errorCode ? `#${t.errorCode}` : '—'}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>TEMPS D'ATTENTE</div>
          <div style={{ color: waitTime !== null ? (waitTime > 10 ? C.am : C.gn) : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{waitTime !== null ? `${waitTime} min` : '—'}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>RÉPARATION</div>
          <div style={{ color: repairTime !== null ? (repairTime > 30 ? C.am : C.gn) : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{repairTime !== null ? `${repairTime} min` : '—'}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>DURÉE TOTALE</div>
          <div style={{ color: duration !== null ? (duration > 45 ? C.rd : C.gn) : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{duration !== null ? `${duration} min` : 'En cours'}</div>
        </div>
      </div>

      {/* Info détaillée — grille 2 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 4 }}>ASSIGNÉ À</div>
          <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{t.assignedTo?.name || 'Non assigné'}</div>
          {t.assignedTo && <div style={{ color: C.td, fontSize: 11 }}>{t.assignedTo.role} • {t.assignedTo.zone}</div>}
          {t.assignedAt && <div style={{ color: C.cy, fontSize: 10, marginTop: 4 }}>Pris en charge : {new Date(t.assignedAt).toLocaleString()}</div>}
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 4 }}>DATES</div>
          <div style={{ color: C.wh, fontSize: 11 }}>📅 Créé : {new Date(t.createdAt).toLocaleString()}</div>
          {t.resolvedAt && <div style={{ color: C.gn, fontSize: 11, marginTop: 2 }}>✅ Résolu : {new Date(t.resolvedAt).toLocaleString()}</div>}
          {(t as any).reopenedAt && <div style={{ color: C.rd, fontSize: 11, marginTop: 2 }}>🔄 Réouvert : {new Date((t as any).reopenedAt).toLocaleString()}</div>}
        </div>
      </div>

      {/* Description */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 14, marginBottom: 16 }}>
        <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 6 }}>DESCRIPTION DE LA PANNE</div>
        <div style={{ color: C.wh, fontSize: 13 }}>{t.description || 'Aucune description'}</div>
      </div>
      {/* Snapshot capteurs avant la panne */}
      {(t as any).sensorSnapshot && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ color: C.cy, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📡 DONNÉES CAPTEURS — 30s avant la panne</div>

          {/* Résumé pics */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 12 }}>
            <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${(t as any).sensorSnapshot.peakValues?.current > 10 ? C.rd : C.gn}` }}>
              <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>⚡ COURANT PIC</div>
              <div style={{ color: (t as any).sensorSnapshot.peakValues?.current > 10 ? C.rd : C.gn, fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                {((t as any).sensorSnapshot.peakValues?.current || 0).toFixed(1)}A
              </div>
              <div style={{ color: C.td, fontSize: 9, marginTop: 2 }}>Normal: {(t as any).sensorSnapshot.reference?.current || 3.5}A</div>
              {(t as any).sensorSnapshot.peakValues?.current > 0 && (
                <div style={{ color: (t as any).sensorSnapshot.peakValues.current > (t as any).sensorSnapshot.reference?.current * 1.5 ? C.rd : C.am, fontSize: 10, fontWeight: 600, marginTop: 2 }}>
                  +{Math.round(((t as any).sensorSnapshot.peakValues.current / ((t as any).sensorSnapshot.reference?.current || 3.5) - 1) * 100)}%
                </div>
              )}
            </div>
            <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${(t as any).sensorSnapshot.peakValues?.vibration > 0.5 ? C.rd : C.gn}` }}>
              <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>📳 VIBRATION PIC</div>
              <div style={{ color: (t as any).sensorSnapshot.peakValues?.vibration > 0.5 ? C.rd : C.gn, fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                {((t as any).sensorSnapshot.peakValues?.vibration || 0).toFixed(2)}
              </div>
              <div style={{ color: C.td, fontSize: 9, marginTop: 2 }}>Normal: {(t as any).sensorSnapshot.reference?.vibration || 0.12}</div>
              {(t as any).sensorSnapshot.peakValues?.vibration > 0 && (
                <div style={{ color: (t as any).sensorSnapshot.peakValues.vibration > (t as any).sensorSnapshot.reference?.vibration * 3 ? C.rd : C.am, fontSize: 10, fontWeight: 600, marginTop: 2 }}>
                  +{Math.round(((t as any).sensorSnapshot.peakValues.vibration / ((t as any).sensorSnapshot.reference?.vibration || 0.12) - 1) * 100)}%
                </div>
              )}
            </div>
            <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.am}` }}>
              <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>🚦 TRIGGER</div>
              <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginTop: 4 }}>{(t as any).sensorSnapshot.triggerType || '—'}</div>
              <div style={{ color: C.td, fontSize: 9, marginTop: 2 }}>{new Date((t as any).sensorSnapshot.triggerTime).toLocaleTimeString()}</div>
            </div>
          </div>

          {/* Graphique timeline capteurs */}
          {(t as any).sensorSnapshot.timeline && (t as any).sensorSnapshot.timeline.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {/* Courbe courant */}
              <Card>
                <div style={{ color: C.wh, fontSize: 12, fontWeight: 600, marginBottom: 8 }}>⚡ Courant avant la panne</div>
                <ResponsiveContainer width="100%" height={150}>
                  <LineChart data={(t as any).sensorSnapshot.timeline.filter((e: any) => e.type === 'CURRENT').map((e: any) => ({
                    time: new Date(e.time).toLocaleTimeString().slice(0, 8),
                    value: e.data?.rms || 0,
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="time" tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                    <YAxis tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                    <Line type="monotone" dataKey="value" stroke={C.cy} strokeWidth={2} dot={{ fill: C.cy, r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </Card>

              {/* Courbe vibration */}
              <Card>
                <div style={{ color: C.wh, fontSize: 12, fontWeight: 600, marginBottom: 8 }}>📳 Vibration avant la panne</div>
                <ResponsiveContainer width="100%" height={150}>
                  <LineChart data={(t as any).sensorSnapshot.timeline.filter((e: any) => e.type === 'VIBRATION').map((e: any) => ({
                    time: new Date(e.time).toLocaleTimeString().slice(0, 8),
                    value: e.data?.anomaly_score || 0,
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="time" tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                    <YAxis tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} domain={[0, 1]} />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                    <Line type="monotone" dataKey="value" stroke="#f97316" strokeWidth={2} dot={{ fill: '#f97316', r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* Chronologie de l'intervention */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ color: C.cy, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📜 CHRONOLOGIE DE L'INTERVENTION</div>
        <div style={{ position: 'relative', paddingLeft: 24 }}>
          <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, width: 2, background: C.b }} />
          {timeline.map((e, i) => (
            <div key={i} style={{ position: 'relative', marginBottom: 8 }}>
              <div style={{ position: 'absolute', left: -20, top: 6, width: 8, height: 8, borderRadius: '50%', background: e.color }} />
              <div style={{ background: C.s2, borderRadius: 6, padding: '8px 12px', borderLeft: `2px solid ${e.color}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{e.icon} {e.label}</span>
                  <span style={{ color: C.td, fontSize: 10 }}>{e.time.toLocaleTimeString()}</span>
                </div>
                {e.detail && (
                  <div style={{ marginTop: 6 }}>
                    {e.detail.split('\n').map((line: string, j: number) => (
                      <div key={j} style={{ color: line.startsWith('📞') ? C.rd : line.startsWith('📧') ? C.am : line.startsWith('📲') ? '#f97316' : line.startsWith('📱') ? C.cy : C.td, fontSize: 11, marginTop: 2, paddingLeft: 4 }}>
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Canaux d'alerte utilisés */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 14, marginBottom: 16 }}>
        <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 8 }}>📡 CANAUX D'ALERTE</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Badge text="📱 Push notification" color={C.gn} />
          <Badge text="🔔 Dashboard temps réel" color={C.gn} />
          <Badge text="📧 Email (prévu)" color={C.td} />
          <Badge text="📲 SMS (prévu)" color={C.td} />
          <Badge text="📞 Appel (prévu)" color={C.td} />
        </div>
      </div>

      {/* Rapport du technicien — Détaillé */}
      <div style={{ background: t.report ? C.gn + '08' : C.s2, border: `1px solid ${t.report ? C.gn + '20' : C.b}`, borderRadius: 8, padding: 16, marginBottom: 16 }}>
        <div style={{ color: t.report ? C.gn : C.td, fontSize: 11, fontWeight: 600, marginBottom: 10 }}>📝 RAPPORT D'INTERVENTION</div>

        {t.report ? (
          <div>
            {/* Technicien */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '10px 12px', background: C.s2, borderRadius: 8 }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: C.cy + '20', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.cy, fontWeight: 700, fontSize: 14 }}>
                {t.assignedTo?.name?.charAt(0) || '?'}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.assignedTo?.name || 'Technicien'}</div>
                <div style={{ color: C.td, fontSize: 10 }}>{t.assignedTo?.role || ''} • {t.assignedTo?.zone || ''}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {t.resolvedAt && <div style={{ color: C.gn, fontSize: 10 }}>Résolu le {new Date(t.resolvedAt).toLocaleDateString()}</div>}
                {t.resolvedAt && <div style={{ color: C.td, fontSize: 10 }}>à {new Date(t.resolvedAt).toLocaleTimeString()}</div>}
              </div>
            </div>

            {/* Action effectuée */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ color: C.cy, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>ACTION EFFECTUÉE</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {t.report.split(' — ')[0] && (
                  <span style={{ background: C.cy + '15', color: C.cy, padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 600, border: `1px solid ${C.cy}25` }}>
                    {t.report.split(' — ')[0]}
                  </span>
                )}
              </div>
            </div>

            {/* Détails du rapport */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ color: C.td, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>DÉTAILS</div>
              <div style={{ color: C.wh, fontSize: 13, lineHeight: 1.6, padding: '8px 12px', background: C.s2, borderRadius: 6 }}>
                {t.report.split(' — ').slice(1).join(' — ') || t.report}
              </div>
            </div>

            {/* Métriques de l'intervention */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 10 }}>
              <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
                <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>TEMPS D'ATTENTE</div>
                <div style={{ color: waitTime !== null ? (waitTime > 10 ? C.am : C.gn) : C.td, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                  {waitTime !== null ? `${waitTime} min` : '—'}
                </div>
                <div style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Création → Prise en charge</div>
              </div>
              <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
                <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>RÉPARATION</div>
                <div style={{ color: repairTime !== null ? (repairTime > 30 ? C.am : C.gn) : C.td, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                  {repairTime !== null ? `${repairTime} min` : '—'}
                </div>
                <div style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Prise en charge → Résolu</div>
              </div>
              <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
                <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>TOTAL</div>
                <div style={{ color: duration !== null ? (duration > 45 ? C.rd : C.gn) : C.td, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                  {duration !== null ? `${duration} min` : '—'}
                </div>
                <div style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Création → Résolu</div>
              </div>
            </div>

            {/* Comparaison avec la moyenne */}
            {knowledge?.avgRepairTime && (
              <div style={{ background: C.s2, borderRadius: 6, padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>COMPARAISON AVEC LA MOYENNE</div>
                  <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>Temps moyen pour erreur #{t.errorCode} : {knowledge.avgRepairTime}</div>
                </div>
                {duration !== null && (
                  <div style={{ textAlign: 'right' }}>
                    {(() => {
                      const avg = parseInt(knowledge.avgRepairTime)
                      if (isNaN(avg)) return null
                      const diff = duration - avg
                      const pct = Math.round((diff / avg) * 100)
                      return (
                        <div style={{ color: diff <= 0 ? C.gn : diff < 10 ? C.am : C.rd, fontSize: 14, fontWeight: 700 }}>
                          {diff <= 0 ? `${Math.abs(pct)}% plus rapide ⚡` : `${pct}% plus lent ⚠️`}
                        </div>
                      )
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* Photos (structure prête — MinIO) */}
            <div style={{ marginTop: 12 }}>
              <div style={{ color: C.am, fontSize: 10, fontWeight: 600, marginBottom: 6 }}>📸 PHOTOS DE L'INTERVENTION</div>
              {(t as any).reportImages && (t as any).reportImages.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                  {(t as any).reportImages.map((photo: string, i: number) => (
                    <img key={i} src={photo} alt={`Photo ${i + 1}`} onClick={() => window.open(photo, '_blank')} style={{ width: 150, height: 100, objectFit: 'cover', borderRadius: 8, border: `1px solid ${C.b}`, cursor: 'pointer', transition: 'transform 0.2s' }} onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.05)')} onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')} title="Cliquer pour agrandir" />
                  ))}
                </div>
              ) : (
                <div style={{ color: C.td, fontSize: 11, padding: '8px 12px', background: C.s2, borderRadius: 6, fontStyle: 'italic' }}>
                  📷 Aucune photo jointe — En attente configuration MinIO
                </div>
              )}
            </div>

            {/* Audio (structure prête) */}
            <div style={{ marginTop: 10 }}>
              <div style={{ color: C.pu, fontSize: 10, fontWeight: 600, marginBottom: 6 }}>🎙️ MESSAGE VOCAL</div>
              {(t as any).reportAudio ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: C.s2, padding: 10, borderRadius: 6 }}>
                  <span style={{ fontSize: 20 }}>🎙️</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: C.wh, fontSize: 12 }}>Enregistré par {t.assignedTo?.name}</div>
                  </div>
                  <audio controls src={(t as any).reportAudio} style={{ height: 28 }} />
                </div>
              ) : (
                <div style={{ color: C.td, fontSize: 11, padding: '8px 12px', background: C.s2, borderRadius: 6, fontStyle: 'italic' }}>
                  🎙️ Aucun message vocal — En attente module audio
                </div>
              )}
            </div>

            {/* Captures caméra automatiques */}
            <div style={{ marginTop: 10 }}>
              <div style={{ color: C.cy, fontSize: 10, fontWeight: 600, marginBottom: 6 }}>📷 CAPTURES CAMÉRA AUTOMATIQUES</div>
              {(t as any).cameraCaptures && (t as any).cameraCaptures.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                  {(t as any).cameraCaptures.map((cap: any, i: number) => (
                    <div key={i} style={{ flexShrink: 0 }}>
                      <img src={cap.url} alt={cap.type} style={{ width: 180, height: 100, objectFit: 'cover', borderRadius: 8, border: `1px solid ${C.b}` }} />
                      <div style={{ color: C.td, fontSize: 9, marginTop: 4, textAlign: 'center' }}>{cap.type} • {cap.time}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: C.td, fontSize: 11, padding: '8px 12px', background: C.s2, borderRadius: 6, fontStyle: 'italic' }}>
                  📷 Aucune capture — En attente caméras live
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: 20 }}>
            <div style={{ fontSize: 30, opacity: 0.3 }}>📝</div>
            <div style={{ color: C.td, fontSize: 13, marginTop: 8 }}>Aucun rapport — Intervention en cours ou non documentée</div>
          </div>
        )}
      </div>

      {/* Vérification capteurs */}
      {t.verificationStatus && (
        <div style={{ background: t.verificationStatus === 'PASSED' ? C.gn + '10' : C.rd + '10', border: `1px solid ${t.verificationStatus === 'PASSED' ? C.gn : C.rd}25`, borderRadius: 8, padding: 14, marginBottom: 16 }}>
          <div style={{ color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontSize: 13, fontWeight: 700 }}>
            {t.verificationStatus === 'PASSED' ? '✅ VÉRIFICATION CAPTEURS — PASSED' : '❌ VÉRIFICATION CAPTEURS — ÉCHOUÉE'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 10 }}>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>⚡</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Courant ✓</div>
            </div>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>📳</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Vibration ✓</div>
            </div>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>🚦</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Tour ✓</div>
            </div>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>📷</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Vision ✓</div>
            </div>
          </div>
          {t.inconsistencyDetected && (
            <div style={{ color: C.rd, fontSize: 12, marginTop: 10, padding: 8, background: C.rd + '10', borderRadius: 6 }}>
              ⚠️ INCOHÉRENCE : le technicien déclare résolu mais les capteurs indiquent que le problème persiste
            </div>
          )}
        </div>
      )}

      {/* Knowledge base */}
      {knowledge && (
        <div style={{ background: C.gn + '08', border: `1px solid ${C.gn}20`, borderRadius: 8, padding: 14, marginBottom: 16 }}>
          <div style={{ color: C.gn, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📚 FICHE BASE DE CONNAISSANCES — #{t.errorCode}</div>
          <div style={{ color: C.wh, fontSize: 14, fontWeight: 600, marginBottom: 8 }}>{knowledge.title}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {knowledge.symptoms?.length > 0 && (
              <div>
                <div style={{ color: C.am, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>🔍 SYMPTÔMES</div>
                {knowledge.symptoms.map((s: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>• {s}</div>)}
              </div>
            )}
            {knowledge.causes?.length > 0 && (
              <div>
                <div style={{ color: '#f97316', fontSize: 10, fontWeight: 600, marginBottom: 4 }}>⚠️ CAUSES</div>
                {knowledge.causes.map((c: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>• {c}</div>)}
              </div>
            )}
            {knowledge.solutions?.length > 0 && (
              <div>
                <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>✅ SOLUTIONS</div>
                {knowledge.solutions.map((s: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>{i + 1}. {s}</div>)}
              </div>
            )}
            {knowledge.partsNeeded?.length > 0 && (
              <div>
                <div style={{ color: C.cy, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>🔧 PIÈCES</div>
                {knowledge.partsNeeded.map((p: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>• {p}</div>)}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Badge text={`${knowledge.occurrences || 0} occurrences`} color={C.pu} />
            {knowledge.avgRepairTime && <Badge text={`⏱️ ${knowledge.avgRepairTime}`} color={C.cy} />}
          </div>
        </div>
      )}

      {/* Interventions précédentes */}
      {prevTickets.length > 0 && (
        <div>
          <div style={{ color: C.pu, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📋 INTERVENTIONS PRÉCÉDENTES POUR #{t.errorCode} ({prevTickets.length})</div>
          {prevTickets.map((pt: any) => {
            const ptDur = pt.resolvedAt ? Math.round((new Date(pt.resolvedAt).getTime() - new Date(pt.createdAt).getTime()) / 60000) : null
            return (
              <div key={pt.id} style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 8, borderLeft: `3px solid ${pt.verificationStatus === 'PASSED' ? C.gn : C.am}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{pt.assignedTo?.name || 'Technicien'}</span>
                    {pt.verificationStatus === 'PASSED' && <Badge text="VÉRIFIÉ ✓" color={C.gn} />}
                    {pt.inconsistencyDetected && <Badge text="⚠️ INCOHÉRENCE" color={C.rd} />}
                  </div>
                  <span style={{ color: C.td, fontSize: 10 }}>{new Date(pt.createdAt).toLocaleDateString()} • {ptDur ? `${ptDur} min` : '—'}</span>
                </div>
                <div style={{ color: C.t, fontSize: 12 }}>📝 {pt.report}</div>

                {/* Photos */}
                {pt.reportImages && pt.reportImages.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    {pt.reportImages.map((p: string, j: number) => (
                      <img key={j} src={p} alt="" onClick={() => window.open(p, '_blank')} style={{ width: 80, height: 60, objectFit: 'cover', borderRadius: 6, cursor: 'pointer', border: `1px solid ${C.b}` }} title="Cliquer pour agrandir" />
                    ))}
                  </div>
                )}

                {/* Audio */}
                {pt.reportAudio && (
                  <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, background: C.s1, padding: 10, borderRadius: 6 }}>
                    <span style={{ fontSize: 18 }}>🎙️</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ color: C.wh, fontSize: 11, fontWeight: 600 }}>Vocal de {pt.assignedTo?.name || 'technicien'}</div>
                    </div>
                    <audio controls src={pt.reportAudio} style={{ height: 28 }} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
// ============================================
// SYSTEM HEALTH (FIXTRONIX ONLY)
// ============================================
function SystemHealthPage() {
  const [unlocked, setUnlocked] = useState(false)
  const [healthPass, setHealthPass] = useState('')
  const [healthData, setHealthData] = useState<any>(null)
  const [passError, setPassError] = useState('')
  const [heartbeats, setHeartbeats] = useState<any[]>([])

  const HEALTH_PASSWORD = 'fixtronix2026'

  const unlock = () => {
    if (healthPass === HEALTH_PASSWORD) {
      setUnlocked(true)
      setPassError('')
      loadHealth()
    } else {
      setPassError('Mot de passe incorrect')
    }
  }

  const loadHealth = async () => {
    try {
      const data = await api.get('/analytics/health')
      setHealthData(data)
      const hbs = await api.get('/machines/heartbeats').catch(() => [])
      setHeartbeats(hbs)
    } catch (e) { console.error(e) }
  }

  useEffect(() => {
    if (unlocked) {
      loadHealth()
      const interval = setInterval(loadHealth, 10000)
      return () => clearInterval(interval)
    }
  }, [unlocked])

  if (!unlocked) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <div style={{ width: 380, background: C.s1, border: `1px solid ${C.b}`, borderRadius: 14, padding: 32, textAlign: 'center' }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>🔒</div>
          <h2 style={{ color: C.wh, fontSize: 18, fontWeight: 700, marginBottom: 4 }}>Accès restreint</h2>
          <p style={{ color: C.td, fontSize: 13, marginBottom: 20 }}>Cette page est réservée à l'administrateur FIXTRONIX</p>
          <Input label="Mot de passe" value={healthPass} onChange={setHealthPass} type="password" placeholder="••••••••" required />
          {passError && <div style={{ color: C.rd, fontSize: 12, marginBottom: 10 }}>{passError}</div>}
          <button onClick={unlock} style={{ width: '100%', padding: 10, background: C.cy, color: '#000', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>🔓 Accéder</button>
        </div>
      </div>
    )
  }

  if (!healthData) return <EmptyState icon="⏳" text="Chargement..." />

  const mem = healthData.server?.memoryUsage || {}
  const heapUsedMB = Math.round((mem.heapUsed || 0) / 1024 / 1024)
  const heapTotalMB = Math.round((mem.heapTotal || 0) / 1024 / 1024)
  const rssMB = Math.round((mem.rss || 0) / 1024 / 1024)
  const uptimeHours = Math.round((healthData.server?.uptime || 0) / 3600)
  const uptimeDays = Math.floor(uptimeHours / 24)
  const uptimeH = uptimeHours % 24

  const ProgressBar = ({ value, max, color }: { value: number; max: number; color: string }) => (
    <div style={{ background: C.s2, borderRadius: 4, height: 8, width: '100%', marginTop: 4 }}>
      <div style={{ background: color, borderRadius: 4, height: '100%', width: `${Math.min((value / max) * 100, 100)}%`, transition: 'width 0.5s' }} />
    </div>
  )

  return (
    <div>
      <SectionHeader title="🔒 Santé Système" subtitle="Panneau de contrôle FIXTRONIX — Rafraîchissement toutes les 10s"
        action={<div style={{ marginRight: 50 }}><Btn onClick={loadHealth} color={C.cy} variant="outline" size="sm">🔄 Rafraîchir</Btn></div>} />

      {/* Serveur */}
      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16, marginBottom: 20 }}>
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🖥️ Serveur</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ padding: '8px 10px', background: C.s2, borderRadius: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: C.td }}>RAM utilisée</span>
                <span style={{ color: heapUsedMB > heapTotalMB * 0.8 ? C.rd : C.gn, fontWeight: 600 }}>{heapUsedMB} MB / {heapTotalMB} MB</span>
              </div>
              <ProgressBar value={heapUsedMB} max={heapTotalMB} color={heapUsedMB > heapTotalMB * 0.8 ? C.rd : C.gn} />
            </div>
            <div style={{ padding: '8px 10px', background: C.s2, borderRadius: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: C.td }}>RSS Mémoire</span>
                <span style={{ color: C.cy, fontWeight: 600 }}>{rssMB} MB</span>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: C.s2, borderRadius: 6, fontSize: 12 }}>
              <span style={{ color: C.td }}>Uptime</span>
              <span style={{ color: C.gn, fontWeight: 600 }}>{uptimeDays}j {uptimeH}h</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: C.s2, borderRadius: 6, fontSize: 12 }}>
              <span style={{ color: C.td }}>Node.js</span>
              <span style={{ color: C.cy, fontWeight: 600 }}>{healthData.server?.nodeVersion}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: C.s2, borderRadius: 6, fontSize: 12 }}>
              <span style={{ color: C.td }}>Plateforme</span>
              <span style={{ color: C.cy, fontWeight: 600 }}>{healthData.server?.platform}</span>
            </div>
          </div>
        </Card>

        {/* Base de données */}
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🗄️ Base de données</h3>
          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 10 }}>
            <div style={{ padding: '12px', background: C.s2, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ color: C.cy, fontSize: 24, fontWeight: 700 }}>{healthData.database?.totalMachines}</div>
              <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>MACHINES</div>
            </div>
            <div style={{ padding: '12px', background: C.s2, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ color: C.gn, fontSize: 24, fontWeight: 700 }}>{healthData.database?.totalEvents}</div>
              <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>ÉVÉNEMENTS</div>
            </div>
            <div style={{ padding: '12px', background: C.s2, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ color: C.am, fontSize: 24, fontWeight: 700 }}>{healthData.database?.totalTickets}</div>
              <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>TICKETS TOTAL</div>
            </div>
            <div style={{ padding: '12px', background: C.s2, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ color: healthData.database?.openTickets > 0 ? C.rd : C.gn, fontSize: 24, fontWeight: 700 }}>{healthData.database?.openTickets}</div>
              <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>TICKETS OUVERTS</div>
            </div>
            <div style={{ padding: '12px', background: C.s2, borderRadius: 6, textAlign: 'center', gridColumn: 'span 2' }}>
              <div style={{ color: C.pu, fontSize: 24, fontWeight: 700 }}>{healthData.database?.totalUsers}</div>
              <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>UTILISATEURS</div>
            </div>
          </div>
        </Card>
      </div>

      {/* Jetsons */}
      <Card style={{ marginBottom: 20 }}>
        <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Jetsons connectés ({healthData.jetsons?.length || 0})</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {healthData.jetsons?.map((j: any) => {
            const hb = heartbeats.find(h => h.machineId === j.machineId)
            const isOnline = hb?.online === true
            const borderColor = !hb ? C.td : isOnline ? C.gn : C.rd
            return (
              <div key={j.machineId} style={{ padding: '12px 14px', background: C.s2, borderRadius: 8, borderLeft: `3px solid ${borderColor}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{j.machineName}</div>
                      {!hb && <Badge text="❓ Aucun heartbeat" color={C.td} />}
                      {hb && isOnline && <Badge text={`✓ ONLINE • ${hb.ageSeconds}s`} color={C.gn} />}
                      {hb && !isOnline && <Badge text={`✗ OFFLINE • ${Math.floor(hb.ageSeconds / 60)}min`} color={C.rd} />}
                    </div>
                    <div style={{ color: C.td, fontSize: 12, marginTop: 2 }}>📍 {j.zone} • IP: <span style={{ color: C.cy }}>{j.ip}</span></div>

                    {hb && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 10, padding: '8px 10px', background: C.s3, borderRadius: 6 }}>
                        <div>
                          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>⏱️ UPTIME</div>
                          <div style={{ color: C.cy, fontSize: 12, fontWeight: 700 }}>{Math.floor(hb.uptimeSeconds / 3600)}h {Math.floor((hb.uptimeSeconds % 3600) / 60)}m</div>
                        </div>
                        <div>
                          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>🌡️ TEMP</div>
                          <div style={{ color: (hb.cpuTempC || 0) > 75 ? C.rd : (hb.cpuTempC || 0) > 60 ? C.am : C.gn, fontSize: 12, fontWeight: 700 }}>{hb.cpuTempC?.toFixed(1) || '—'}°C</div>
                        </div>
                        <div>
                          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>💻 CPU</div>
                          <div style={{ color: (hb.cpuPercent || 0) > 80 ? C.rd : (hb.cpuPercent || 0) > 60 ? C.am : C.gn, fontSize: 12, fontWeight: 700 }}>{hb.cpuPercent?.toFixed(1) || '—'}%</div>
                        </div>
                        <div>
                          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>🧠 RAM</div>
                          <div style={{ color: (hb.memoryPercent || 0) > 80 ? C.rd : (hb.memoryPercent || 0) > 60 ? C.am : C.gn, fontSize: 12, fontWeight: 700 }}>{hb.memoryPercent?.toFixed(1) || '—'}%</div>
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                      {j.sensors?.map((s: string) => (
                        <Badge key={s} text={`${sensorIcon[s.toUpperCase()] || '📡'} ${s}`} color={C.gn} />
                      ))}
                      {hb?.camerasConfigured > 0 && <Badge text={`📷 ${hb.camerasConfigured} cam`} color={C.cy} />}
                      {hb?.ocrActive && <Badge text="🔍 OCR" color={C.pu} />}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <Badge text={j.status} color={statusColor[j.status] || C.td} />
                    <div style={{ color: C.td, fontSize: 10, marginTop: 6 }}>Enregistré: {j.registeredAt ? new Date(j.registeredAt).toLocaleDateString() : '—'}</div>
                    <a href={`http://${j.ip}:8080`} target="_blank" rel="noreferrer" style={{ color: C.cy, fontSize: 11, textDecoration: 'none', marginTop: 4, display: 'inline-block' }}>🖥️ Dashboard Jetson</a>
                  </div>
                </div>
              </div>
            )
          })}
          {(!healthData.jetsons || healthData.jetsons.length === 0) && <EmptyState icon="📡" text="Aucun Jetson enregistré" />}
        </div>
      </Card>

      {/* Machines sans Jetson */}
      {healthData.machinesWithoutJetson?.length > 0 && (
        <Card>
          <h3 style={{ color: C.am, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>⚠️ Machines sans Jetson ({healthData.machinesWithoutJetson.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {healthData.machinesWithoutJetson.map((m: any) => (
              <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: C.s2, borderRadius: 6, borderLeft: `3px solid ${C.am}` }}>
                <div>
                  <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{m.name}</span>
                  <span style={{ color: C.td, fontSize: 12, marginLeft: 8 }}>📍 {m.zone}</span>
                </div>
                <Badge text="⏳ En attente de Jetson" color={C.am} />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
// ============================================
// MY ACTIVITY PAGE (TECHNICIAN)
// ============================================
function MyActivityPage({ tickets, user }: { tickets: Ticket[]; user: any }) {
  if (!user) return <EmptyState icon="👤" text="Non connecté" />

  const myTickets = tickets.filter(t => t.assignedTo?.id === user.id)
  const resolved = myTickets.filter(t => ['RESOLVED', 'VERIFIED', 'CLOSED'].includes(t.status))
  const inProgress = myTickets.filter(t => ['ASSIGNED', 'IN_PROGRESS'].includes(t.status))
  const reopened = myTickets.filter(t => t.status === 'REOPENED')

  const totalRepairTime = resolved.filter(t => t.resolvedAt).reduce((sum, t) => {
    const created = new Date(t.createdAt).getTime()
    const resolvedAt = new Date(t.resolvedAt!).getTime()
    return sum + (resolvedAt - created) / 60000
  }, 0)

  const avgRepairTime = resolved.length > 0 ? Math.round(totalRepairTime / resolved.length) : 0

  return (
    <div>
      <SectionHeader title={`👤 Mon activité — ${user.name}`} subtitle={`${user.role} • ${user.zone || 'Toutes zones'}`} />

      {/* Stats perso */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
        <StatCard label="Tickets assignés" value={myTickets.length} color={C.cy} icon="🎫" />
        <StatCard label="Résolus" value={resolved.length} color={C.gn} icon="✅" />
        <StatCard label="En cours" value={inProgress.length} color={inProgress.length > 0 ? C.am : C.gn} icon="🔧" />
        <StatCard label="MTTR moyen" value={`${avgRepairTime} min`} color={avgRepairTime > 30 ? C.am : C.gn} icon="⏱️" />
      </div>

      {/* En cours */}
      {inProgress.length > 0 && (
        <Card style={{ marginBottom: 16, borderLeft: `3px solid ${C.am}` }}>
          <h3 style={{ color: C.am, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🔧 En cours ({inProgress.length})</h3>
          {inProgress.map(t => (
            <div key={t.id} style={{ padding: '10px 12px', background: C.s2, borderRadius: 6, marginBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.machine?.name}</span>
                  <span style={{ color: C.rd, fontSize: 12, marginLeft: 8 }}>{t.errorCode && `#${t.errorCode}`}</span>
                </div>
                <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
              </div>
              <div style={{ color: C.td, fontSize: 11, marginTop: 4 }}>{t.description}</div>
            </div>
          ))}
        </Card>
      )}

      {/* Historique */}
      <Card>
        <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📋 Historique des interventions ({resolved.length})</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {resolved.map(t => (
            <div key={t.id} style={{ padding: '10px 12px', background: C.s2, borderRadius: 6, borderLeft: `3px solid ${t.inconsistencyDetected ? C.rd : C.gn}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.machine?.name}</span>
                  <span style={{ color: C.rd, fontSize: 12, marginLeft: 8 }}>{t.errorCode && `#${t.errorCode}`}</span>
                  {t.inconsistencyDetected && <span style={{ color: C.rd, fontSize: 11, marginLeft: 8 }}>⚠️ Incohérence</span>}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                  <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
                </div>
              </div>
              {t.report && <div style={{ color: C.gn, fontSize: 12, marginTop: 6 }}>📝 {t.report}</div>}
              {t.verificationStatus && (
                <div style={{ color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontSize: 11, marginTop: 4 }}>
                  {t.verificationStatus === 'PASSED' ? '✅ Vérifié par capteurs' : '❌ Vérification échouée'}
                </div>
              )}
              <div style={{ color: C.td, fontSize: 10, marginTop: 4 }}>
                Créé: {new Date(t.createdAt).toLocaleString()}
                {t.resolvedAt && ` • Résolu: ${new Date(t.resolvedAt).toLocaleString()}`}
                {t.resolvedAt && ` • Durée: ${Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000)} min`}
              </div>
            </div>
          ))}
          {resolved.length === 0 && <EmptyState icon="📋" text="Aucune intervention résolue" />}
        </div>
      </Card>

      {/* Réouvertures */}
      {reopened.length > 0 && (
        <Card style={{ marginTop: 16, borderLeft: `3px solid ${C.rd}` }}>
          <h3 style={{ color: C.rd, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🔄 Tickets réouverts ({reopened.length})</h3>
          {reopened.map(t => (
            <div key={t.id} style={{ padding: '10px 12px', background: C.s2, borderRadius: 6, marginBottom: 6 }}>
              <span style={{ color: C.wh, fontSize: 13 }}>{t.machine?.name}</span>
              <span style={{ color: C.rd, fontSize: 12, marginLeft: 8 }}>{t.errorCode && `#${t.errorCode}`} — {t.reopenReason || 'Capteurs contredisent'}</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
// ============================================
// MACHINE DETAIL PAGE
// ============================================
function SleepDetailBanner({ machine, onWake, onExtend }: { machine: Machine; onWake: () => void; onExtend: (minutes: number) => void }) {
  const [now, setNow] = useState(Date.now())
  // Timeout PENDING (à terme : lire depuis Settings)
  const PENDING_TIMEOUT_MIN = 15
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const fmt = (ms: number) => {
    const s = Math.floor(Math.abs(ms) / 1000)
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = s % 60
    if (h > 0) return `${h}h ${m}min ${sec}s`
    if (m > 0) return `${m}min ${sec}s`
    return `${sec}s`
  }

  // ═══════════════════════════════════════
  // ÉTAT 2 — WAKE_PENDING (priorité d'affichage)
  // ═══════════════════════════════════════
  if (machine.sleepMode && machine.wakeMode === 'PENDING' && machine.wakePendingSince) {
    const pendingStart = new Date(machine.wakePendingSince).getTime()
    const pendingDeadline = pendingStart + PENDING_TIMEOUT_MIN * 60 * 1000
    const remainingPending = Math.max(0, pendingDeadline - now)
    const isUrgent = remainingPending < 5 * 60 * 1000  // < 5 min restantes
    const color = isUrgent ? C.rd : '#f97316'  // orange par défaut, rouge si urgent
    const bgColor = isUrgent ? 'rgba(239,68,68,0.15)' : 'rgba(249,115,22,0.13)'
    return (
      <div className="sleep-overdue" style={{ background: bgColor, borderRadius: 12, padding: 18, marginBottom: 20, borderLeft: `4px solid ${color}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <span style={{ fontSize: 24 }}>⏰</span>
          <span style={{ color, fontSize: 17, fontWeight: 700, letterSpacing: 0.5 }}>
            {machine.name} — DÉCISION REQUISE
          </span>
        </div>
        <div style={{ color: C.wh, fontSize: 14, marginBottom: 6 }}>
          La durée de sommeil est dépassée. La maintenance est-elle terminée ?
        </div>
        {machine.sleepReason && (
          <div style={{ color: C.td, fontSize: 12, marginBottom: 10, fontStyle: 'italic' }}>
            Raison : {machine.sleepReason}
          </div>
        )}
        <div style={{ background: 'rgba(0,0,0,0.2)', borderRadius: 8, padding: 10, marginBottom: 12 }}>
          <div style={{ color, fontSize: 13, fontWeight: 600 }}>
            ⚠️ Réveil automatique dans : <span style={{ fontFamily: 'monospace', fontSize: 15 }}>{fmt(remainingPending)}</span>
          </div>
          <div style={{ color: C.td, fontSize: 11, marginTop: 3 }}>
            Sans action, la machine sera marquée ACTIVE automatiquement
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn onClick={onWake} color={C.gn} variant="filled" size="md">
            ☀️ Réveiller maintenant
          </Btn>
          <Btn onClick={() => onExtend(30)} color={C.am} variant="outline" size="md">
            ⏰ +30 min
          </Btn>
          <Btn onClick={() => onExtend(60)} color={C.am} variant="outline" size="md">
            ⏰ +1 h
          </Btn>
        </div>
      </div>
    )
  }

  // ═══════════════════════════════════════
  // ÉTAT 1 — SLEEPING (sleepMode=true, wakeMode=NONE)
  // ═══════════════════════════════════════
  if (machine.sleepMode) {
    const expectedEnd = machine.sleepExpectedEndAt ? new Date(machine.sleepExpectedEndAt).getTime() : null
    const isOverdue = expectedEnd !== null && expectedEnd < now
    const remainingMs = expectedEnd ? expectedEnd - now : 0
    const overdueMs = expectedEnd ? now - expectedEnd : 0
    const color = isOverdue ? C.rd : C.am
    const bgColor = isOverdue ? 'rgba(220,38,38,0.12)' : 'rgba(251,191,36,0.10)'
    const sleepClass = isOverdue ? 'sleep-overdue' : 'sleep-normal'
    return (
      <div className={sleepClass} style={{ background: bgColor, borderRadius: 12, padding: 18, marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <span style={{ fontSize: 22 }}>💤</span>
              <span style={{ color, fontSize: 16, fontWeight: 700, letterSpacing: 0.5 }}>
                {machine.name} {isOverdue ? '— DURÉE DÉPASSÉE' : 'EN SOMMEIL'}
              </span>
            </div>
            {machine.sleepReason && (
              <div style={{ color: C.wh, fontSize: 14, marginBottom: 10, opacity: 0.9 }}>
                {machine.sleepReason}
              </div>
            )}
            {expectedEnd && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <div style={{ color: C.wh }}>
                  <span style={{ color: C.td }}>⏱ Temps {isOverdue ? 'dépassé' : 'restant'} : </span>
                  <strong style={{ color }}>{fmt(isOverdue ? overdueMs : remainingMs)}</strong>
                </div>
                <div style={{ color: C.td, fontSize: 12 }}>
                  📅 Fin prévue : {new Date(expectedEnd).toLocaleString('fr-FR')}
                </div>
                {machine.sleepStartedFrom && (
                  <div style={{ color: C.td, fontSize: 12 }}>
                    📍 Activé depuis : {machine.sleepStartedFrom === 'TECH_JETSON' ? 'Tech (Jetson)' : machine.sleepStartedFrom === 'TECH_MOBILE' ? 'Tech (mobile)' : 'Admin (dashboard)'}
                  </div>
                )}
                {machine.sleepAutoWake && (
                  <div style={{ color: C.td, fontSize: 12 }}>
                    🔔 Réveil auto activé si activité capteur détectée
                  </div>
                )}
              </div>
            )}
            {!expectedEnd && (
              <div style={{ color: C.td, fontSize: 13 }}>
                Sommeil manuel sans durée définie — réveil manuel requis
              </div>
            )}
          </div>
          <Btn onClick={onWake} color={color} variant="filled" size="md">
            ☀️ Réveiller maintenant
          </Btn>
        </div>
      </div>
    )
  }

  // ═══════════════════════════════════════
  // ÉTAT 3 — RECENTLY_WOKEN (wakeMode=DONE, optionnel, disparaît après 5 min)
  // ═══════════════════════════════════════
  if (!machine.sleepMode && machine.wakeMode === 'DONE' && machine.sleepWokeAt) {
    const wokeAt = new Date(machine.sleepWokeAt).getTime()
    const sinceWokeMs = now - wokeAt
    if (sinceWokeMs > 5 * 60 * 1000) return null  // disparaît après 5 min
    const methodLabel: Record<string, string> = {
      ADMIN_DASHBOARD: 'admin (dashboard)',
      TECH_JETSON: 'tech (Jetson)',
      TECH_MOBILE: 'tech (mobile)',
      AUTO_TIMEOUT: 'automatique (timeout)',
      AUTO_ACTIVITY: 'automatique (activité capteur)',
      ADMIN_EXTEND: 'admin (snooze)',
    }
    const label = methodLabel[machine.wakeMethod || ''] || 'inconnu'
    const isAuto = machine.wakeMethod === 'AUTO_TIMEOUT'
    const color = isAuto ? C.am : C.gn
    const bgColor = isAuto ? 'rgba(251,191,36,0.10)' : 'rgba(16,185,129,0.10)'
    return (
      <div style={{ background: bgColor, borderRadius: 12, padding: 14, marginBottom: 20, borderLeft: `4px solid ${color}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20 }}>{isAuto ? '⚠️' : '✅'}</span>
          <div style={{ flex: 1 }}>
            <div style={{ color, fontSize: 14, fontWeight: 600 }}>
              {machine.name} — réveillée par {label}
            </div>
            <div style={{ color: C.td, fontSize: 11, marginTop: 2 }}>
              Il y a {fmt(sinceWokeMs)}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return null
}

function MachineDetailPage({ machine, tickets, events, onBack, onWake, onExtend }: {
  machine: Machine; tickets: Ticket[]; events: Event[]; onBack: () => void; onWake: () => void; onExtend: (minutes: number) => void
}) {
  if (!machine) return <EmptyState icon="🏭" text="Machine non trouvée" />

  const config = machine.config as any || {}
  const sensorTypes = [...new Set(events.map(e => e.sensorType))]
  const latestBySensor = sensorTypes.reduce((acc: Record<string, Event>, type) => {
    const latest = events.filter(e => e.sensorType === type).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
    if (latest) acc[type] = latest
    return acc
  }, {})

  const openTickets = tickets.filter(t => !['CLOSED', 'VERIFIED'].includes(t.status))
  const totalDowntime = tickets.filter(t => t.resolvedAt).reduce((sum, t) => {
    const created = new Date(t.createdAt).getTime()
    const resolved = new Date(t.resolvedAt!).getTime()
    return sum + (resolved - created) / 60000
  }, 0)

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <button onClick={onBack} style={{ background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, padding: '8px 14px', color: C.cy, cursor: 'pointer', fontSize: 14, fontFamily: 'inherit' }}>← Retour</button>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h2 style={{ color: C.wh, fontSize: 22, fontWeight: 700 }}>{machine.name}</h2>
            <Badge text={machine.status} color={statusColor[machine.status] || C.td} />
          </div>
          <div style={{ color: C.td, fontSize: 13, marginTop: 2 }}>
            {machine.brand} • {machine.type} • 📍 {machine.zone} • Ligne {machine.line || '—'}
          </div>
        </div>
        {config.jetsonIp && (
          <a href={`http://${config.jetsonIp}:8080`} target="_blank" rel="noreferrer"
            style={{ background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8, padding: '8px 14px', color: C.cy, textDecoration: 'none', fontSize: 13, fontWeight: 600 }}>
            🖥️ Dashboard Jetson
          </a>
        )}
      </div>
      {/* Sleep banner */}
      <SleepDetailBanner machine={machine} onWake={onWake} onExtend={onExtend} />
      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
        <StatCard label="Statut" value={machine.status} color={statusColor[machine.status] || C.td} icon="🏭" />
        <StatCard label="Tickets ouverts" value={openTickets.length} color={openTickets.length > 0 ? C.am : C.gn} icon="🎫" />
        <StatCard label="Événements" value={events.length} color={C.cy} icon="📡" />
        <StatCard label="Downtime total" value={`${Math.round(totalDowntime)} min`} color={totalDowntime > 60 ? C.rd : C.am} icon="⏱️" />
      </div>

      {/* Jetson Info + Capteurs en direct */}
      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16, marginBottom: 20 }}>
        {/* Jetson */}
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🖥️ Jetson</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: C.s2, borderRadius: 6 }}>
              <span style={{ color: C.td, fontSize: 12 }}>IP</span>
              <span style={{ color: C.cy, fontSize: 12, fontWeight: 600 }}>{config.jetsonIp || '—'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: C.s2, borderRadius: 6 }}>
              <span style={{ color: C.td, fontSize: 12 }}>Capteurs actifs</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {(config.sensors || []).map((s: string) => <Badge key={s} text={sensorIcon[s.toUpperCase()] || s} color={C.cy} />)}
                {(!config.sensors || config.sensors.length === 0) && <span style={{ color: C.td, fontSize: 11 }}>Non configuré</span>}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: C.s2, borderRadius: 6 }}>
              <span style={{ color: C.td, fontSize: 12 }}>Enregistré</span>
              <span style={{ color: C.gn, fontSize: 12 }}>{config.registeredAt ? new Date(config.registeredAt).toLocaleString() : '—'}</span>
            </div>
          </div>
        </Card>

        {/* Capteurs en direct */}
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Capteurs en direct</h3>
          {(() => {
            const currentData = events.filter(e => e.sensorType === 'CURRENT').slice(0, 20).reverse()
            const vibData = events.filter(e => e.sensorType === 'VIBRATION').slice(0, 20).reverse()
            const lastCurrent = currentData.length > 0 ? (currentData[currentData.length - 1].data as any)?.rms || 0 : null
            const lastVib = vibData.length > 0 ? (vibData[vibData.length - 1].data as any)?.anomaly_score || 0 : null

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Résumé valeurs actuelles */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center', borderTop: `2px solid ${lastCurrent !== null ? (lastCurrent > 8 ? C.rd : lastCurrent > 5 ? C.am : C.gn) : C.td}` }}>
                    <div style={{ color: C.td, fontSize: 8, fontWeight: 600 }}>⚡ COURANT</div>
                    <div style={{ color: lastCurrent !== null ? (lastCurrent > 8 ? C.rd : C.gn) : C.td, fontSize: 18, fontWeight: 700, marginTop: 2 }}>{lastCurrent !== null ? `${lastCurrent.toFixed(1)}A` : '—'}</div>
                  </div>
                  <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center', borderTop: `2px solid ${C.cy}` }}>
                    <div style={{ color: C.td, fontSize: 8, fontWeight: 600 }}>🔌 TENSION</div>
                    <div style={{ color: C.cy, fontSize: 18, fontWeight: 700, marginTop: 2 }}>
                      {(() => { const v = (currentData[currentData.length-1]?.data as any)?.voltage; return v ? `${v.toFixed(0)}V` : '—' })()}
                    </div>
                  </div>
                  <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center', borderTop: `2px solid ${C.pu}` }}>
                    <div style={{ color: C.td, fontSize: 8, fontWeight: 600 }}>💡 PUISSANCE</div>
                    <div style={{ color: C.pu, fontSize: 18, fontWeight: 700, marginTop: 2 }}>
                      {(() => { const p = (currentData[currentData.length-1]?.data as any)?.power; return p ? `${p.toFixed(0)}W` : '—' })()}
                    </div>
                  </div>
                  <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center', borderTop: `2px solid ${lastVib !== null ? (lastVib > 0.8 ? C.rd : lastVib > 0.5 ? C.am : C.gn) : C.td}` }}>
                    <div style={{ color: C.td, fontSize: 8, fontWeight: 600 }}>📳 VIBRATION</div>
                    <div style={{ color: lastVib !== null ? (lastVib > 0.8 ? C.rd : C.gn) : C.td, fontSize: 18, fontWeight: 700, marginTop: 2 }}>{lastVib !== null ? lastVib.toFixed(2) : '—'}</div>
                  </div>
                  <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center', borderTop: `2px solid ${C.am}` }}>
                    <div style={{ color: C.td, fontSize: 8, fontWeight: 600 }}>⚙️ FRÉQUENCE</div>
                    <div style={{ color: C.am, fontSize: 18, fontWeight: 700, marginTop: 2 }}>
                      {(() => { const f = (currentData[currentData.length-1]?.data as any)?.frequency; return f ? `${f.toFixed(1)}Hz` : '—' })()}
                    </div>
                  </div>
                  <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center', borderTop: `2px solid ${C.gn}` }}>
                    <div style={{ color: C.td, fontSize: 8, fontWeight: 600 }}>📊 COS φ</div>
                    <div style={{ color: C.gn, fontSize: 18, fontWeight: 700, marginTop: 2 }}>
                      {(() => { const pf = (currentData[currentData.length-1]?.data as any)?.pf; return pf ? pf.toFixed(2) : '—' })()}
                    </div>
                  </div>
                </div>

                {/* Énergie + Coût */}
                <div style={{ background: C.s2, borderRadius: 8, padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>🔋 ÉNERGIE CUMULÉE</div>
                    <div style={{ color: C.cy, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                      {(() => { const e = (currentData[currentData.length-1]?.data as any)?.energy; return e ? `${(e/1000).toFixed(1)} kWh` : '—' })()}
                    </div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>🚦 TOUR</div>
                    <div style={{ color: machine.status === 'ERROR' ? C.rd : machine.status === 'RUNNING' ? C.gn : C.td, fontSize: 12, fontWeight: 700, marginTop: 2 }}>{machine.status === 'ERROR' ? '🔴 ROUGE' : machine.status === 'RUNNING' ? '🟢 VERT' : '⚪ OFF'}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ color: C.td, fontSize: 10 }}>Coût estimé</div>
                    <div style={{ color: C.am, fontSize: 12, fontWeight: 600 }}>
                      {(() => { const e = (currentData[currentData.length-1]?.data as any)?.energy; return e ? `${((e/1000) * 0.35).toFixed(2)} DT` : '—' })()}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ color: C.td, fontSize: 10 }}>Messages</div>
                    <div style={{ color: C.cy, fontSize: 12, fontWeight: 600 }}>{events.length}</div>
                  </div>
                </div>

                {/* Graphique Courant temps réel */}
                <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>⚡ Courant (temps réel)</span>
                    {lastCurrent !== null && (
                      <span style={{ color: lastCurrent > 8 ? C.rd : lastCurrent > 5 ? C.am : C.gn, fontSize: 11, fontWeight: 600 }}>
                        {lastCurrent.toFixed(1)}A {lastCurrent > 8 ? '🔴 ALERTE' : lastCurrent > 5 ? '⚠️' : '✅'}
                      </span>
                    )}
                  </div>
                  {currentData.length > 1 ? (
                    <ResponsiveContainer width="100%" height={120}>
                      <LineChart data={currentData.map(e => ({ time: new Date(e.createdAt).toLocaleTimeString().slice(0, 8), rms: (e.data as any)?.rms || 0 }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                        <XAxis dataKey="time" tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                        <YAxis tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} unit="A" />
                        <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                        <Line type="monotone" dataKey="rms" stroke={C.cy} strokeWidth={2} dot={{ fill: C.cy, r: 2 }} animationDuration={300} />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : <div style={{ color: C.td, fontSize: 11, textAlign: 'center', padding: 20 }}>En attente de données...</div>}
                </div>

                {/* Graphique Vibration temps réel */}
                <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>📳 Vibration (temps réel)</span>
                    {lastVib !== null && (
                      <span style={{ color: lastVib > 0.8 ? C.rd : lastVib > 0.5 ? C.am : C.gn, fontSize: 11, fontWeight: 600 }}>
                        {lastVib.toFixed(2)} {lastVib > 0.8 ? '🔴 ANOMALIE' : lastVib > 0.5 ? '⚠️' : '✅'}
                      </span>
                    )}
                  </div>
                  {vibData.length > 1 ? (
                    <ResponsiveContainer width="100%" height={120}>
                      <LineChart data={vibData.map(e => ({ time: new Date(e.createdAt).toLocaleTimeString().slice(0, 8), score: (e.data as any)?.anomaly_score || 0 }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                        <XAxis dataKey="time" tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                        <YAxis tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} domain={[0, 1]} />
                        <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                        <Line type="monotone" dataKey="score" stroke="#f97316" strokeWidth={2} dot={{ fill: '#f97316', r: 2 }} animationDuration={300} />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : <div style={{ color: C.td, fontSize: 11, textAlign: 'center', padding: 20 }}>En attente de données...</div>}
                </div>

                {/* Dernière mise à jour */}
                {events.length > 0 && (
                  <div style={{ color: C.td, fontSize: 10, textAlign: 'right' }}>
                    Dernière donnée : {new Date(events[0].createdAt).toLocaleString()} • {events.length} événements
                  </div>
                )}
              </div>
            )
          })()}
        </Card>
      </div>

      {/* Caméras Live */}
      {(machine.config as any)?.jetsonIp && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600 }}>📷 Caméras Live</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <Badge text="LIVE" color={C.gn} />
              <Badge text={`Jetson ${(machine.config as any).jetsonIp}`} color={C.cy} />
            </div>
          </div>
          <CameraGrid jetsonIp={(machine.config as any).jetsonIp} sensors={(machine.config as any)?.sensors || []} />
        </Card>
      )}

      {/* Tickets + Événements */}
      <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16 }}>
        {/* Tickets */}
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🎫 Tickets ({tickets.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {tickets.slice(0, 10).map(t => (
              <div key={t.id} style={{ padding: '8px 10px', background: C.s2, borderRadius: 6, borderLeft: `3px solid ${ticketStatusColor[t.status] || C.td}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>
                      {t.errorCode && <span style={{ color: C.rd, marginRight: 6 }}>#{t.errorCode}</span>}
                      {t.description?.substring(0, 35)}
                      {t.inconsistencyDetected && <span style={{ color: C.rd, marginLeft: 6 }}>⚠️</span>}
                    </div>
                    <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>{new Date(t.createdAt).toLocaleString()}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
                    <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
                  </div>
                </div>
                {t.report && <div style={{ color: C.gn, fontSize: 10, marginTop: 4 }}>📝 {t.report.substring(0, 50)}</div>}
              </div>
            ))}
            {tickets.length === 0 && <EmptyState icon="🎫" text="Aucun ticket pour cette machine" />}
          </div>
        </Card>

        {/* Événements */}
        <Card>
          <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Événements récents ({events.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {events.slice(0, 12).map(e => (
              <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '5px 10px', background: C.s2, borderRadius: 6 }}>
                <span style={{ fontSize: 16 }}>{sensorIcon[e.sensorType] || '📡'}</span>
                <Badge text={e.sensorType} color={C.cy} />
                <span style={{ color: e.state === 'ERROR' || e.state === 'RED' || e.state === 'OVERCURRENT' ? C.rd : e.state === 'WARNING' || e.state === 'ORANGE' ? C.am : C.gn, fontSize: 11, fontWeight: 600 }}>{e.state}</span>
                <span style={{ color: C.td, fontSize: 10, marginLeft: 'auto' }}>{new Date(e.createdAt).toLocaleTimeString()}</span>
              </div>
            ))}
            {events.length === 0 && <EmptyState icon="📡" text="Aucun événement" />}
          </div>
        </Card>
      </div>
    </div>
  )
}
