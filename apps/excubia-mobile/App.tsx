import React, { useState, useEffect } from 'react'
import { View, Text, ScrollView, TouchableOpacity, TextInput, Image, StyleSheet, Alert, StatusBar, Vibration } from 'react-native'
import { io } from 'socket.io-client'
import * as ImagePicker from 'expo-image-picker'
import { Audio } from 'expo-av'

const API = 'http://localhost:3001'
const socket = io(API, { transports: ['websocket'], reconnection: true, reconnectionDelay: 5000 })

// ============================================
// TYPES
// ============================================
type User = { id: string; name: string; email: string; role: string; zone: string; skills: string[] }
type Machine = {
  id: string; name: string; brand: string; type: string; zone: string; line: string; status: string;
  sleepMode?: boolean;
  sleepReason?: string | null;
  sleepStartedAt?: string | null;
  sleepExpectedEndAt?: string | null;
  sleepDurationMinutes?: number | null;
  sleepAutoWake?: boolean;
}
type Ticket = {
  id: string; status: string; priority: string; description: string; errorCode: string;
  createdAt: string; machine: Machine; assignedTo: User | null; report: string | null;
  inconsistencyDetected: boolean; verificationStatus: string | null
}

// ============================================
// COLORS
// ============================================
const C = {
  bg: '#050a12', s1: '#0c1322', s2: '#131d33', b: '#1c2e50',
  cy: '#00e5ff', gn: '#10b981', rd: '#ef4444', am: '#f59e0b',
  pu: '#8b5cf6', wh: '#f1f5f9', t: '#cbd5e1', td: '#4a5e80'
}

const priorityColor: Record<string, string> = { LOW: C.td, MEDIUM: C.am, HIGH: '#f97316', CRITICAL: C.rd }
const statusColor: Record<string, string> = { OPEN: C.am, ASSIGNED: '#3b82f6', IN_PROGRESS: C.pu, RESOLVED: '#06b6d4', VERIFIED: C.gn, CLOSED: C.td, REOPENED: C.rd }

// ============================================
// SLEEP HELPERS
// ============================================
function getSleepState(m?: Machine | null): 'none' | 'sleeping' | 'overdue' {
  if (!m || !m.sleepMode) return 'none'
  if (!m.sleepExpectedEndAt) return 'sleeping' // ∞ Manuel
  return new Date(m.sleepExpectedEndAt).getTime() < Date.now() ? 'overdue' : 'sleeping'
}

function fmtSleepRemaining(m?: Machine | null, now: number = Date.now()): string {
  if (!m?.sleepExpectedEndAt) return '∞ Manuel'
  const diff = new Date(m.sleepExpectedEndAt).getTime() - now
  const abs = Math.abs(diff)
  const h = Math.floor(abs / 3600000)
  const min = Math.floor((abs % 3600000) / 60000)
  const prefix = diff < 0 ? '+' : ''
  if (h > 0) return `${prefix}${h}h ${min}min`
  return `${prefix}${min}min`
}

// ============================================
// API
// ============================================
const api = {
  post: async (path: string, data: any, token?: string) => {
    const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) })
    return r.json()
  },
  get: async (path: string, token?: string) => {
    const r = await fetch(`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    return r.json()
  },
  put: async (path: string, data: any, token?: string) => {
    const r = await fetch(`${API}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) })
    return r.json()
  },
}

// ============================================
// MAIN APP
// ============================================
export default function App() {
  const [screen, setScreen] = useState<'login' | 'tickets' | 'ticket-detail' | 'report' | 'camera'>('login')
  const [token, setToken] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null)
  const [loginForm, setLoginForm] = useState({ email: '', password: '' })
  const [loginError, setLoginError] = useState('')
  const [reportForm, setReportForm] = useState({ 
    action: '', 
    report: '', 
    photo: '',
    feedbackType: 'TRUE_POSITIVE' as 'TRUE_POSITIVE' | 'FALSE_POSITIVE_SENSOR' | 'FALSE_POSITIVE_STOP' | 'FALSE_POSITIVE_ENV' | 'FALSE_POSITIVE_OTHER' | 'PREVENTIVE',
    feedbackSubcategory: '',
    feedbackComment: '',
  })
  const [connected, setConnected] = useState(false)

  // WebSocket
  const wakeMachine = async (machineId: string) => {
    try {
      await fetch(`${API}/machines/${machineId}/wake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ method: 'TECH_MOBILE', userId: user?.id }),
      })
      Alert.alert('✅', 'Machine réveillée')
      loadTickets()
    } catch {
      Alert.alert('❌', 'Erreur lors du réveil')
    }
  }

  const wakeExtend = async (machineId: string, additionalMinutes: number) => {
    try {
      await fetch(`${API}/machines/${machineId}/wake-extend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ additionalMinutes, userId: user?.id }),
      })
      Alert.alert('⏰', `Sommeil prolongé de ${additionalMinutes} min`)
      loadTickets()
    } catch {
      Alert.alert('❌', 'Erreur lors de la prolongation')
    }
  }

  useEffect(() => {
    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('ticket:new', (t: Ticket) => {
      setTickets(prev => [t, ...prev])
      Vibration.vibrate(500)
      Alert.alert('🔴 Nouvelle alerte', `${t.machine?.name}\n${t.errorCode ? '#' + t.errorCode : ''} ${t.description || ''}`)
    })
    socket.on('ticket:update', (t: Ticket) => {
      setTickets(prev => prev.map(x => x.id === t.id ? t : x))
      if (selectedTicket?.id === t.id) setSelectedTicket(t)
    })
    // Wake events ciblés par zone (mobile reçoit uniquement sa/ses zone(s))
    socket.on('wake:pending:zone', (data: any) => {
      Vibration.vibrate([0, 500, 200, 500])
      Alert.alert(
        '⏰ Décision attendue',
        `${data.machineName} (${data.zone})\n\nLa durée de sommeil est dépassée. Réveiller la machine ou prolonger la maintenance ?`,
        [
          { text: '+30 min', onPress: () => wakeExtend(data.machineId, 30) },
          { text: '+1h', onPress: () => wakeExtend(data.machineId, 60) },
          { text: '☀️ Réveiller', onPress: () => wakeMachine(data.machineId), style: 'default' },
          { text: 'Plus tard', style: 'cancel' },
        ],
      )
      // Refresh tickets pour reflect machine state
      loadTickets()
    })
    socket.on('wake:done:zone', (data: any) => {
      const isAuto = data.wakeMethod === 'AUTO_TIMEOUT'
      if (isAuto) {
        Vibration.vibrate(300)
        Alert.alert('⚠️ Réveil automatique', `${data.machineName} (${data.zone})\nRéveillée par timeout sans réponse.`)
      }
      loadTickets()
    })
    return () => { socket.removeAllListeners() }
  }, [selectedTicket])

  // Rejoindre les rooms zone à la connexion / changement user
  useEffect(() => {
    if (!user || !user.zone) return
    const zones = user.zone.split(',').map(z => z.trim()).filter(Boolean)
    // Si plusieurs zones, on rejoint la première (Socket.IO room unique)
    // Phase 2 : émettre plusieurs join:zone si nécessaire
    if (zones.length > 0) {
      socket.emit('join:zone', zones[0])
    }
  }, [user])

  // Login
  const handleLogin = async () => {
    try {
      setLoginError('')
      const data = await api.post('/auth/login', loginForm)
      if (data.token) {
        setToken(data.token)
        setUser(data.user)
        setScreen('tickets')
        loadTickets(data.token)
      } else {
        setLoginError('Email ou mot de passe incorrect')
      }
    } catch { setLoginError('Erreur de connexion au serveur') }
  }

  const loadTickets = async (t?: string) => {
    try {
      const data = await api.get('/tickets', t || token)
      setTickets(data)
    } catch (e) { console.error(e) }
  }

  const takeCharge = async (ticketId: string) => {
    if (!user) return
    await api.put(`/tickets/${ticketId}/assign`, { userId: user.id }, token)
    await api.put(`/tickets/${ticketId}/start`, {}, token)
    const updatedTickets = await api.get('/tickets', token)
    setTickets(updatedTickets)
    const updated = updatedTickets.find((t: Ticket) => t.id === ticketId)
    if (updated) setSelectedTicket(updated)
    Alert.alert('✅', 'Vous avez pris en charge ce ticket')
  }

  const submitReport = async () => {
    if (!selectedTicket || !reportForm.action) return

    let photoUrl = ''
    let audioUrl = ''

    // Upload photo
    if (reportForm.photo) {
      try {
        const response = await fetch(reportForm.photo)
        const blob = await response.blob()
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onloadend = () => {
            const result = reader.result as string
            const b64 = result.includes(',') ? result.split(',')[1] : result
            resolve(b64)
          }
          reader.onerror = reject
          reader.readAsDataURL(blob)
        })
        const result = await fetch(`${API}/upload/photo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ base64, filename: `ticket-${selectedTicket.id}-photo.jpg` })
        }).then(r => r.json())
        photoUrl = result.url || ''
        console.log('Photo uploaded:', photoUrl)
      } catch (e) { console.log('Photo upload error:', e) }
    }

    // Upload audio
    if ((reportForm as any).audio) {
      try {
        const response = await fetch((reportForm as any).audio)
        const blob = await response.blob()
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onloadend = () => {
            const result = reader.result as string
            const b64 = result.includes(',') ? result.split(',')[1] : result
            resolve(b64)
          }
          reader.onerror = reject
          reader.readAsDataURL(blob)
        })
        const result = await fetch(`${API}/upload/audio`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ base64, filename: `ticket-${selectedTicket.id}-audio.m4a` })
        }).then(r => r.json())
        audioUrl = result.url || ''
        console.log('Audio uploaded:', audioUrl)
      } catch (e) { console.log('Audio upload error:', e) }
    }

    // Résoudre le ticket
    const report = `${reportForm.action}${reportForm.report ? ' — ' + reportForm.report : ''}`

    try {
      await fetch(`${API}/tickets/${selectedTicket.id}/resolve`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          report,
          photos: photoUrl ? [photoUrl] : [],
          audioUrl: audioUrl || null,
          feedbackType: reportForm.feedbackType || 'TRUE_POSITIVE',
          feedbackSubcategory: reportForm.feedbackSubcategory || null,
          feedbackComment: reportForm.feedbackComment || null,
          feedbackBy: user?.id || null,
        })
      })
      console.log('Ticket resolved with:', { report, photoUrl, audioUrl })
    } catch (e) { console.log('Resolve error:', e) }

    setReportForm({ action: '', report: '', photo: '', feedbackType: 'TRUE_POSITIVE', feedbackSubcategory: '', feedbackComment: '' })
    setSelectedTicket(null)
    setScreen('tickets')
    loadTickets()
      Alert.alert('✅', 'Rapport envoyé. Vérification capteurs en cours...')
  }

  const pickImage = async () => {
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: false })
    if (!result.canceled && result.assets[0]) {
      setReportForm(prev => ({ ...prev, photo: result.assets[0].uri }))
    }
  }

  const requestReinforcement = async () => {
    if (!selectedTicket || !user) return
    Alert.alert('🔧 Demande de renfort', 'Envoyer une demande de renfort aux techniciens disponibles ?', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Envoyer', onPress: async () => {
          try {
            // Envoyer à tous les techniciens de la zone
            Alert.alert('✅', 'Demande de renfort envoyée')
          } catch { Alert.alert('❌', 'Erreur') }
        }
      },
    ])
  }

  const handleLogout = () => {
    setToken('')
    setUser(null)
    setScreen('login')
    setTickets([])
  }

  const myTickets = tickets.filter(t => {
    if (!user) return false
    if (t.assignedTo?.id === user.id) return true
    const userZones = (user.zone || '').split(',').map((z: string) => z.trim())
    if (t.status === 'OPEN' && t.machine?.zone && userZones.includes(t.machine.zone)) return true
    return false
  })

  const openCount = myTickets.filter(t => t.status === 'OPEN').length
  const inProgressCount = myTickets.filter(t => t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED').length

  // ============================================
  // LOGIN SCREEN
  // ============================================
  if (screen === 'login') {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" />
        <View style={s.loginBox}>
          <Text style={s.logoText}>EXCUBIA</Text>
          <Text style={s.logoSub}>FACTORY AI SUPERVISOR</Text>

          <View style={{ marginTop: 30 }}>
            <Text style={s.label}>Email</Text>
            <TextInput style={s.input} value={loginForm.email} onChangeText={v => setLoginForm(p => ({ ...p, email: v }))}
              placeholder="ahmed@excubia.ai" placeholderTextColor={C.td} keyboardType="email-address" autoCapitalize="none" />

            <Text style={s.label}>Mot de passe</Text>
            <TextInput style={s.input} value={loginForm.password} onChangeText={v => setLoginForm(p => ({ ...p, password: v }))}
              placeholder="••••••••" placeholderTextColor={C.td} secureTextEntry />

            {loginError ? <Text style={s.error}>{loginError}</Text> : null}

            <TouchableOpacity style={s.btnPrimary} onPress={handleLogin}>
              <Text style={s.btnPrimaryText}>Se connecter</Text>
            </TouchableOpacity>
          </View>

          <Text style={{ color: C.td, fontSize: 10, textAlign: 'center', marginTop: 20 }}>Powered by FIXTRONIX</Text>
        </View>
      </View>
    )
  }

  // ============================================
  // TICKETS LIST SCREEN
  // ============================================
  if (screen === 'tickets') {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" />
        {/* Header */}
        <View style={s.header}>
          <View>
            <Text style={s.headerTitle}>EXCUBIA</Text>
            <Text style={{ color: C.td, fontSize: 11 }}>{user?.name} • {user?.role} • {user?.zone || 'Toutes zones'}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connected ? C.gn : C.rd }} />
            <TouchableOpacity onPress={handleLogout}>
              <Text style={{ color: C.td, fontSize: 20 }}>🚪</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Stats */}
        <View style={{ flexDirection: 'row', gap: 10, padding: 16 }}>
          <View style={[s.statCard, { flex: 1 }]}>
            <Text style={{ color: C.td, fontSize: 10 }}>À PRENDRE</Text>
            <Text style={{ color: openCount > 0 ? C.am : C.gn, fontSize: 28, fontWeight: '700' }}>{openCount}</Text>
          </View>
          <View style={[s.statCard, { flex: 1 }]}>
            <Text style={{ color: C.td, fontSize: 10 }}>EN COURS</Text>
            <Text style={{ color: inProgressCount > 0 ? C.pu : C.gn, fontSize: 28, fontWeight: '700' }}>{inProgressCount}</Text>
          </View>
          <View style={[s.statCard, { flex: 1 }]}>
            <Text style={{ color: C.td, fontSize: 10 }}>TOTAL</Text>
            <Text style={{ color: C.cy, fontSize: 28, fontWeight: '700' }}>{myTickets.length}</Text>
          </View>
        </View>

        {/* Refresh */}
        <TouchableOpacity onPress={() => loadTickets()} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          <Text style={{ color: C.cy, fontSize: 12 }}>🔄 Rafraîchir</Text>
        </TouchableOpacity>

        {/* Sleep Banner Global */}
        {(() => {
          const sleepingMachines = [...new Map(
            myTickets
              .map(t => t.machine)
              .filter((m): m is Machine => !!m && !!m.sleepMode)
              .map(m => [m.id, m])
          ).values()]
          if (sleepingMachines.length === 0) return null
          const hasOverdue = sleepingMachines.some(m => getSleepState(m) === 'overdue')
          const bannerColor = hasOverdue ? C.rd : C.am
          const bannerBg = hasOverdue ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)'
          return (
            <View style={{ marginHorizontal: 16, marginBottom: 12, padding: 12, backgroundColor: bannerBg, borderRadius: 10, borderLeftWidth: 4, borderLeftColor: bannerColor }}>
              <Text style={{ color: bannerColor, fontSize: 13, fontWeight: '700', marginBottom: 4 }}>
                💤 {sleepingMachines.length} machine{sleepingMachines.length > 1 ? 's' : ''} en sommeil
              </Text>
              {sleepingMachines.slice(0, 3).map(m => (
                <Text key={m.id} style={{ color: C.wh, fontSize: 11, marginTop: 2 }}>
                  • {m.name} — {fmtSleepRemaining(m)}{getSleepState(m) === 'overdue' ? ' ⚠️ DÉPASSÉ' : ''}
                </Text>
              ))}
              {sleepingMachines.length > 3 && (
                <Text style={{ color: C.td, fontSize: 11, marginTop: 2 }}>
                  ... et {sleepingMachines.length - 3} autre{sleepingMachines.length - 3 > 1 ? 's' : ''}
                </Text>
              )}
            </View>
          )
        })()}

        {/* Tickets List */}
        <ScrollView style={{ flex: 1, paddingHorizontal: 16 }}>
          {myTickets.length === 0 && (
            <View style={{ alignItems: 'center', paddingTop: 60 }}>
              <Text style={{ fontSize: 40 }}>🎫</Text>
              <Text style={{ color: C.td, fontSize: 14, marginTop: 8 }}>Aucun ticket pour vous</Text>
            </View>
          )}
          {myTickets.map(t => {
            const isActive = !['RESOLVED', 'VERIFIED', 'CLOSED'].includes(t.status)
            const sleepState = isActive ? getSleepState(t.machine) : 'none'
            const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[t.status] || C.td)
            return (
            <TouchableOpacity key={t.id} onPress={async () => {
              try {
                const fresh = await fetch(`${API}/tickets/${t.id}`, { headers: { Authorization: `Bearer ${token}` }}).then(r => r.json())
                setSelectedTicket(fresh)
              } catch { setSelectedTicket(t) }
              setScreen('ticket-detail')
            }}
              style={[s.ticketCard, { borderLeftColor: sleepBorderColor, borderLeftWidth: sleepState !== 'none' ? 4 : 3 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={s.ticketMachine}>{t.machine?.name}</Text>
                    {sleepState === 'sleeping' && (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: C.am, backgroundColor: 'transparent' }}>
                        <Text style={{ color: C.am, fontSize: 10, fontStyle: 'italic', fontWeight: '600' }}>💤 sommeil</Text>
                      </View>
                    )}
                    {sleepState === 'overdue' && (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: C.rd, backgroundColor: 'transparent' }}>
                        <Text style={{ color: C.rd, fontSize: 10, fontStyle: 'italic', fontWeight: '600' }}>💤 oublié</Text>
                      </View>
                    )}
                  </View>
                  <Text style={s.ticketDesc}>
                    {t.errorCode ? `#${t.errorCode} ` : ''}{t.description?.substring(0, 40)}
                  </Text>
                  <Text style={{ color: C.td, fontSize: 10, marginTop: 4 }}>{new Date(t.createdAt).toLocaleString()}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <View style={[s.badge, { backgroundColor: priorityColor[t.priority] + '30' }]}>
                    <Text style={[s.badgeText, { color: priorityColor[t.priority] }]}>{t.priority}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: (statusColor[t.status] || C.td) + '30' }]}>
                    <Text style={[s.badgeText, { color: statusColor[t.status] || C.td }]}>{t.status}</Text>
                  </View>
                </View>
              </View>
              {t.inconsistencyDetected && <Text style={{ color: C.rd, fontSize: 11, marginTop: 6 }}>⚠️ Incohérence détectée</Text>}
            </TouchableOpacity>
            )
          })}
          <View style={{ height: 30 }} />
        </ScrollView>
      </View>
    )
  }

  // ============================================
  // TICKET DETAIL SCREEN
  // ============================================
  if (screen === 'ticket-detail' && selectedTicket) {
    const t = selectedTicket
    const isAssignedToMe = t.assignedTo?.id === user?.id
    const canTakeCharge = t.status === 'OPEN'
    const canResolve = isAssignedToMe && (t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED')

    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" />
        <ScrollView>
          {/* Header */}
          <View style={s.header}>
            <TouchableOpacity onPress={() => setScreen('tickets')}>
              <Text style={{ color: C.cy, fontSize: 16 }}>← Retour</Text>
            </TouchableOpacity>
            <View style={[s.badge, { backgroundColor: (statusColor[t.status] || C.td) + '30' }]}>
              <Text style={[s.badgeText, { color: statusColor[t.status] || C.td }]}>{t.status}</Text>
            </View>
          </View>

          <View style={{ padding: 16 }}>
            {/* Machine info */}
            <View style={s.detailCard}>
              <Text style={s.detailTitle}>{t.machine?.name}</Text>
              <Text style={{ color: C.td, fontSize: 13 }}>{t.machine?.brand} • {t.machine?.type} • 📍 {t.machine?.zone}</Text>
              {t.errorCode && <Text style={{ color: C.rd, fontSize: 18, fontWeight: '700', marginTop: 10 }}>#{t.errorCode}</Text>}
              <Text style={{ color: C.t, fontSize: 14, marginTop: 6 }}>{t.description}</Text>
              <Text style={{ color: C.td, fontSize: 11, marginTop: 8 }}>Créé : {new Date(t.createdAt).toLocaleString()}</Text>
            </View>

            {/* Guide — Historique de cette erreur */}
            {t.errorCode && <KnowledgeGuide errorCode={t.errorCode} token={token} />}
            {t.errorCode && <PreviousInterventions errorCode={t.errorCode} machineId={t.machine?.id} token={token} />}

            {/* Snapshot capteurs */}
            {(t as any).sensorSnapshot && (
              <View style={[s.detailCard, { borderLeftColor: C.cy, borderLeftWidth: 3 }]}>
                <Text style={{ color: C.cy, fontSize: 11, fontWeight: '600', marginBottom: 10 }}>📡 DONNÉES CAPTEURS — Avant la panne</Text>

                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <View style={{ flex: 1, backgroundColor: C.s2, borderRadius: 6, padding: 8, alignItems: 'center' }}>
                    <Text style={{ color: C.td, fontSize: 8, fontWeight: '600' }}>⚡ COURANT PIC</Text>
                    <Text style={{ color: (t as any).sensorSnapshot.peakValues?.current > 10 ? C.rd : C.gn, fontSize: 18, fontWeight: '700', marginTop: 2 }}>
                      {((t as any).sensorSnapshot.peakValues?.current || 0).toFixed(1)}A
                    </Text>
                    <Text style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Normal: {(t as any).sensorSnapshot.reference?.current || 3.5}A</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: C.s2, borderRadius: 6, padding: 8, alignItems: 'center' }}>
                    <Text style={{ color: C.td, fontSize: 8, fontWeight: '600' }}>📳 VIBRATION PIC</Text>
                    <Text style={{ color: (t as any).sensorSnapshot.peakValues?.vibration > 0.5 ? C.rd : C.gn, fontSize: 18, fontWeight: '700', marginTop: 2 }}>
                      {((t as any).sensorSnapshot.peakValues?.vibration || 0).toFixed(2)}
                    </Text>
                    <Text style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Normal: {(t as any).sensorSnapshot.reference?.vibration || 0.12}</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: C.s2, borderRadius: 6, padding: 8, alignItems: 'center' }}>
                    <Text style={{ color: C.td, fontSize: 8, fontWeight: '600' }}>🚦 TRIGGER</Text>
                    <Text style={{ color: C.am, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{(t as any).sensorSnapshot.triggerType || '—'}</Text>
                    <Text style={{ color: C.td, fontSize: 8, marginTop: 2 }}>{new Date((t as any).sensorSnapshot.triggerTime).toLocaleTimeString()}</Text>
                  </View>
                </View>

                <Text style={{ color: C.td, fontSize: 10, fontStyle: 'italic' }}>
                  💡 Basé sur les {(t as any).sensorSnapshot.timeline?.length || 0} dernières mesures avant la panne
                </Text>
              </View>
            )}

            {/* Priorité */}
            <View style={[s.detailCard, { flexDirection: 'row', justifyContent: 'space-between' }]}>
              <View>
                <Text style={{ color: C.td, fontSize: 11 }}>PRIORITÉ</Text>
                <Text style={{ color: priorityColor[t.priority], fontSize: 20, fontWeight: '700' }}>{t.priority}</Text>
              </View>
              <View>
                <Text style={{ color: C.td, fontSize: 11 }}>ASSIGNÉ À</Text>
                <Text style={{ color: C.wh, fontSize: 14, fontWeight: '600' }}>{t.assignedTo?.name || 'Non assigné'}</Text>
              </View>
            </View>

            {/* Rapport existant */}
            {t.report && (
              <View style={[s.detailCard, { borderLeftColor: C.gn, borderLeftWidth: 3 }]}>
                <Text style={{ color: C.gn, fontSize: 12, fontWeight: '600', marginBottom: 4 }}>📝 RAPPORT</Text>
                <Text style={{ color: C.t, fontSize: 13 }}>{t.report}</Text>
                
                {/* Photos du rapport */}
                {(t as any).reportImages && (t as any).reportImages.length > 0 && (
                  <View style={{ marginTop: 10 }}>
                    <Text style={{ color: C.am, fontSize: 11, fontWeight: '600', marginBottom: 6 }}>📸 Photos :</Text>
                    <ScrollView horizontal>
                      {(t as any).reportImages.map((photo: string, i: number) => (
                        <TouchableOpacity key={i} onPress={() => Alert.alert('📸 Photo', '', [{ text: 'Fermer' }])}>
                          <Image source={{ uri: photo }} style={{ width: 120, height: 80, borderRadius: 8, marginRight: 8 }} resizeMode="cover" />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {/* Audio du rapport */}
                {(t as any).reportAudio && (
                  <AudioPlayer uri={(t as any).reportAudio} label="Message vocal du technicien" />
                )}
              </View>
            )}

            {/* Vérification */}
            {t.verificationStatus && (
              <View style={[s.detailCard, { borderLeftColor: t.verificationStatus === 'PASSED' ? C.gn : C.rd, borderLeftWidth: 3 }]}>
                <Text style={{ color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontSize: 13, fontWeight: '700' }}>
                  {t.verificationStatus === 'PASSED' ? '✅ Vérifié par les capteurs' : '❌ Vérification échouée — Capteurs contredisent'}
                </Text>
              </View>
            )}

            {/* Actions */}
            <View style={{ gap: 10, marginTop: 10 }}>
              {canTakeCharge && (
                <TouchableOpacity style={[s.btnAction, { backgroundColor: C.cy }]} onPress={() => takeCharge(t.id)}>
                  <Text style={s.btnActionText}>👤 Prendre en charge</Text>
                </TouchableOpacity>
              )}

              {canResolve && (
                <TouchableOpacity style={[s.btnAction, { backgroundColor: C.gn }]} onPress={() => { setReportForm({ action: '', report: '', photo: '', feedbackType: 'TRUE_POSITIVE', feedbackSubcategory: '', feedbackComment: '' }); setScreen('report') }}>
                  <Text style={s.btnActionText}>✅ Résoudre — Faire le rapport</Text>
                </TouchableOpacity>
              )}

              {isAssignedToMe && canResolve && (
                <TouchableOpacity style={[s.btnAction, { backgroundColor: C.am }]} onPress={requestReinforcement}>
                  <Text style={s.btnActionText}>🔧 Demander du renfort</Text>
                </TouchableOpacity>
              )}
              {/* Voir caméra live */}
              {t.machine && canResolve && (
                <TouchableOpacity style={[s.btnAction, { backgroundColor: C.s2, borderWidth: 1, borderColor: C.cy }]} onPress={() => setScreen('camera')}>
                  <Text style={[s.btnActionText, { color: C.cy }]}>📷 Voir la caméra live</Text>
                </TouchableOpacity>
              )}

            </View>
          </View>
        </ScrollView>
      </View>
    )
  }

  // ============================================
  // REPORT SCREEN
  // ============================================
  if (screen === 'report' && selectedTicket) {
    const actions = ['Réglage', 'Remplacement pièce', 'Nettoyage', 'Calibration', 'Reset', 'Autre']

    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" />
        <ScrollView>
          <View style={s.header}>
            <TouchableOpacity onPress={() => setScreen('ticket-detail')}>
              <Text style={{ color: C.cy, fontSize: 16 }}>← Retour</Text>
            </TouchableOpacity>
            <Text style={{ color: C.wh, fontSize: 16, fontWeight: '700' }}>📝 Rapport</Text>
          </View>

          <View style={{ padding: 16 }}>
            {/* Machine */}
            <View style={s.detailCard}>
              <Text style={s.detailTitle}>{selectedTicket.machine?.name}</Text>
              <Text style={{ color: C.rd, fontSize: 14 }}>{selectedTicket.errorCode && `#${selectedTicket.errorCode}`} {selectedTicket.description}</Text>
            </View>

            {/* Action effectuée */}
            <Text style={[s.label, { marginTop: 16 }]}>Action effectuée *</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
              {actions.map(a => (
                <TouchableOpacity key={a} onPress={() => setReportForm(p => ({ ...p, action: a }))}
                  style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8,
                    backgroundColor: reportForm.action === a ? C.cy : C.s2,
                    borderWidth: 1, borderColor: reportForm.action === a ? C.cy : C.b }}>
                  <Text style={{ color: reportForm.action === a ? '#000' : C.td, fontSize: 13, fontWeight: '600' }}>{a}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Détails */}
            <Text style={s.label}>Détails (optionnel)</Text>
            <TextInput style={[s.input, { height: 80, textAlignVertical: 'top' }]} value={reportForm.report}
              onChangeText={v => setReportForm(p => ({ ...p, report: v }))}
              placeholder="Décrivez ce que vous avez fait..." placeholderTextColor={C.td}
              multiline numberOfLines={4} />

              {/* Message vocal */}
            <Text style={s.label}>Message vocal (optionnel)</Text>
            <VoiceRecorder onRecorded={(uri: string) => setReportForm(prev => ({ ...prev, audio: uri } as any))} />

            {/* Photo */}
            <Text style={s.label}>Photo de l'intervention</Text>
            <TouchableOpacity style={[s.detailCard, { alignItems: 'center', paddingVertical: 20 }]} onPress={pickImage}>
              {reportForm.photo ? (
                <Image source={{ uri: reportForm.photo }} style={{ width: 200, height: 200, borderRadius: 8 }} />
              ) : (
                <View style={{ alignItems: 'center' }}>
                  <Text style={{ fontSize: 40 }}>📸</Text>
                  <Text style={{ color: C.cy, fontSize: 13, marginTop: 8 }}>Prendre une photo</Text>
                </View>
              )}
            </TouchableOpacity>
             
             {/* Feedback Type — OBLIGATOIRE */}
            <View style={{ marginTop: 20, padding: 14, backgroundColor: '#1a2744', borderRadius: 10, borderLeftWidth: 3, borderLeftColor: '#8b5cf6' }}>
              <Text style={{ color: '#cbd5e1', fontSize: 13, fontWeight: '700', marginBottom: 4 }}>🎯 Type d'événement *</Text>
              <Text style={{ color: '#4a5e80', fontSize: 11, marginBottom: 12 }}>
                Aide Excubia à apprendre. Chaque retour améliore les futures alertes.
              </Text>

              {[
                { value: 'TRUE_POSITIVE', label: '✅ Vraie panne', color: '#10b981', desc: 'Anomalie réelle confirmée' },
                { value: 'FALSE_POSITIVE_SENSOR', label: '⚠️ Capteur défaillant', color: '#f59e0b', desc: 'Le capteur a dérapé, pas la machine' },
                { value: 'FALSE_POSITIVE_STOP', label: '⏸️ Arrêt non déclaré', color: '#f59e0b', desc: 'Pause/maintenance non programmée' },
                { value: 'FALSE_POSITIVE_ENV', label: '🌪️ Environnement', color: '#f59e0b', desc: 'Choc externe, caillou, vibration externe' },
                { value: 'FALSE_POSITIVE_OTHER', label: '❓ Autre faux positif', color: '#f59e0b', desc: 'Autre raison non répertoriée' },
                { value: 'PREVENTIVE', label: '🔧 Préventif', color: '#8b5cf6', desc: 'Maintenance proactive, pas de panne' },
              ].map(opt => (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => setReportForm(p => ({ ...p, feedbackType: opt.value as any }))}
                  style={{
                    padding: 12,
                    marginBottom: 6,
                    borderRadius: 8,
                    backgroundColor: reportForm.feedbackType === opt.value ? opt.color + '30' : '#0c1322',
                    borderWidth: 1,
                    borderColor: reportForm.feedbackType === opt.value ? opt.color : '#1c2e50',
                  }}>
                  <Text style={{ color: reportForm.feedbackType === opt.value ? opt.color : '#cbd5e1', fontSize: 13, fontWeight: '600' }}>
                    {opt.label}
                  </Text>
                  <Text style={{ color: '#4a5e80', fontSize: 10, marginTop: 2 }}>{opt.desc}</Text>
                </TouchableOpacity>
              ))}

              {/* Sous-catégorie si vraie panne */}
              {reportForm.feedbackType === 'TRUE_POSITIVE' && (
                <View style={{ marginTop: 10 }}>
                  <Text style={{ color: '#cbd5e1', fontSize: 12, fontWeight: '600', marginBottom: 6 }}>Composant concerné (optionnel)</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {['Roulement', 'Moteur', 'Applicateur', 'Capteur', 'Connecteur', 'Câblage', 'Autre'].map(sub => (
                      <TouchableOpacity
                        key={sub}
                        onPress={() => setReportForm(p => ({ ...p, feedbackSubcategory: sub }))}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 6,
                          backgroundColor: reportForm.feedbackSubcategory === sub ? '#10b981' : '#0c1322',
                          borderWidth: 1,
                          borderColor: reportForm.feedbackSubcategory === sub ? '#10b981' : '#1c2e50',
                        }}>
                        <Text style={{ color: reportForm.feedbackSubcategory === sub ? '#000' : '#cbd5e1', fontSize: 11, fontWeight: '600' }}>{sub}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {/* Commentaire libre */}
              <TextInput
                style={{
                  marginTop: 10,
                  padding: 10,
                  backgroundColor: '#0c1322',
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: '#1c2e50',
                  color: '#f1f5f9',
                  fontSize: 12,
                  minHeight: 50,
                  textAlignVertical: 'top',
                }}
                value={reportForm.feedbackComment}
                onChangeText={v => setReportForm(p => ({ ...p, feedbackComment: v }))}
                placeholder="Commentaire libre (optionnel)..."
                placeholderTextColor="#4a5e80"
                multiline
              />
            </View>
            {/* Submit */}
            <TouchableOpacity
              style={[s.btnAction, { backgroundColor: reportForm.action ? C.gn : C.td, marginTop: 16 }]}
              onPress={submitReport}
              disabled={!reportForm.action}>
              <Text style={s.btnActionText}>✅ Envoyer le rapport</Text>
            </TouchableOpacity>

            <Text style={{ color: C.td, fontSize: 11, textAlign: 'center', marginTop: 12 }}>
              Les capteurs vérifieront automatiquement après l'envoi
            </Text>
          </View>
        </ScrollView>
      </View>
    )
  }

  if (screen === 'camera' && selectedTicket) {
    return <CameraScreen ticket={selectedTicket} token={token} onBack={() => setScreen('ticket-detail')} />
  }

  
}
// ============================================
// CAMERA SCREEN COMPONENT
// ============================================
function CameraScreen({ ticket, token, onBack }: { ticket: Ticket; token: string; onBack: () => void }) {
  const [cameras, setCameras] = useState<any[]>([])
  const [selectedCam, setSelectedCam] = useState<string | null>(null)
  const [camLoading, setCamLoading] = useState(true)
  const [jetsonIp, setJetsonIp] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const m = await fetch(`${API}/machines/${ticket.machine?.id}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
        const ip = m?.config?.jetsonIp || ''
        setJetsonIp(ip)
        if (ip) {
          const r = await fetch(`http://${ip}:8080/api/cameras`)
          const data = await r.json()
          setCameras(data.cameras || [])
        }
      } catch {
        setCameras([
          { id: 'csi0', role: 'screen', label: 'Ecran HMI', status: 'offline', port: 8081 },
          { id: 'usb_thermo', role: 'thermal', label: 'Thermique', status: 'offline', port: 8082 },
          { id: 'usb_inside', role: 'inside', label: 'Interieur', status: 'offline', port: 8083 },
        ])
      }
      setCamLoading(false)
    }
    load()
  }, [])

  const roleIcon: Record<string, string> = { screen: '📷', thermal: '🔥', inside: '🔍', global: '🌐', unknown: '🔌' }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar barStyle="light-content" />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: C.b, paddingTop: 50 }}>
        <TouchableOpacity onPress={() => { setSelectedCam(null); onBack() }}>
          <Text style={{ color: C.cy, fontSize: 16 }}>← Retour</Text>
        </TouchableOpacity>
        <Text style={{ color: C.wh, fontSize: 16, fontWeight: '700' }}>📷 Caméras Live</Text>
      </View>

      <ScrollView style={{ flex: 1, padding: 16 }}>
        <View style={{ backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 16, marginBottom: 16 }}>
          <Text style={{ color: C.wh, fontSize: 16, fontWeight: '700' }}>{ticket.machine?.name}</Text>
          <Text style={{ color: C.td, fontSize: 12, marginTop: 4 }}>
            {jetsonIp ? `🖥️ Jetson: ${jetsonIp}` : '⚠️ Pas de Jetson configuré'}
          </Text>
        </View>

        {camLoading ? (
          <View style={{ alignItems: 'center', paddingTop: 40 }}>
            <Text style={{ fontSize: 30 }}>📡</Text>
            <Text style={{ color: C.td, fontSize: 14, marginTop: 8 }}>Connexion aux caméras...</Text>
          </View>
        ) : selectedCam ? (
          <View>
            <TouchableOpacity onPress={() => setSelectedCam(null)} style={{ marginBottom: 12 }}>
              <Text style={{ color: C.cy, fontSize: 13 }}>← Toutes les caméras</Text>
            </TouchableOpacity>
            <View style={{ backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', aspectRatio: 16 / 9, marginBottom: 12 }}>
              {cameras.find(c => c.id === selectedCam)?.status !== 'offline' ? (
                <Image
                  source={{ uri: `http://${jetsonIp}:${cameras.find(c => c.id === selectedCam)?.port}/video?device=${cameras.find(c => c.id === selectedCam)?.device || 0}` }}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="contain"
                />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 40, opacity: 0.5 }}>📷</Text>
                  <Text style={{ color: C.td, fontSize: 13, marginTop: 8 }}>Caméra hors ligne</Text>
                </View>
              )}
              <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: C.gn + '30', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20 }}>
                <Text style={{ color: C.gn, fontSize: 10, fontWeight: '700' }}>
                  {cameras.find(c => c.id === selectedCam)?.status === 'detected' ? 'LIVE' : 'SIM'}
                </Text>
              </View>
            </View>
            <View style={{ backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 14 }}>
              <Text style={{ color: C.wh, fontSize: 14, fontWeight: '600' }}>{cameras.find(c => c.id === selectedCam)?.label}</Text>
              <Text style={{ color: C.td, fontSize: 12, marginTop: 4 }}>Port: {cameras.find(c => c.id === selectedCam)?.port}</Text>
            </View>
          </View>
        ) : (
          <View>
            <Text style={{ color: C.wh, fontSize: 15, fontWeight: '700', marginBottom: 12 }}>
              {cameras.length} caméra{cameras.length > 1 ? 's' : ''} détectée{cameras.length > 1 ? 's' : ''}
            </Text>
            {cameras.map(cam => (
              <TouchableOpacity key={cam.id} onPress={() => setSelectedCam(cam.id)}
                style={{ backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', marginBottom: 12, borderWidth: 1, borderColor: C.b }}>
                <View style={{ aspectRatio: 16 / 9, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 30, opacity: 0.5 }}>{roleIcon[cam.role] || '📷'}</Text>
                  {cam.status === 'offline' && <Text style={{ color: C.td, fontSize: 11, marginTop: 4 }}>Hors ligne</Text>}
                </View>
                <View style={{ padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: C.s1, borderTopWidth: 1, borderTopColor: C.b }}>
                  <View>
                    <Text style={{ color: C.wh, fontSize: 13, fontWeight: '600' }}>{cam.label}</Text>
                    <Text style={{ color: C.td, fontSize: 10, marginTop: 2 }}>Port {cam.port}</Text>
                  </View>
                  <View style={{ backgroundColor: (cam.status === 'detected' ? C.gn : cam.status === 'simulated' ? C.am : C.rd) + '20', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20 }}>
                    <Text style={{ color: cam.status === 'detected' ? C.gn : cam.status === 'simulated' ? C.am : C.rd, fontSize: 10, fontWeight: '700' }}>
                      {cam.status === 'detected' ? 'LIVE' : cam.status === 'simulated' ? 'SIM' : 'OFF'}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}
// ============================================
// KNOWLEDGE GUIDE COMPONENT
// ============================================
function KnowledgeGuide({ errorCode, token }: { errorCode: string; token: string }) {
  const [knowledge, setKnowledge] = useState<any>(null)
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      try {
        const data = await fetch(`${API}/knowledge`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
        const match = data.find((k: any) => k.errorCode === errorCode)
        setKnowledge(match)
      } catch {}
      setLoading(false)
    }
    load()
  }, [errorCode])

  if (loading) return null
  if (!knowledge) return null

  return (
    <TouchableOpacity onPress={() => setExpanded(!expanded)}
      style={{ backgroundColor: '#10b98115', borderWidth: 1, borderColor: '#10b98130', borderRadius: 10, padding: 14, marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 18 }}>📚</Text>
          <View>
            <Text style={{ color: C.gn, fontSize: 13, fontWeight: '700' }}>Guide disponible — #{errorCode}</Text>
            <Text style={{ color: C.td, fontSize: 11 }}>{knowledge.occurrences || 0} occurrence{knowledge.occurrences > 1 ? 's' : ''} précédente{knowledge.occurrences > 1 ? 's' : ''}</Text>
          </View>
        </View>
        <Text style={{ color: C.td, fontSize: 14 }}>{expanded ? '▲' : '▼'}</Text>
      </View>

      {expanded && (
        <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#10b98120' }}>
          {/* Titre */}
          <Text style={{ color: C.wh, fontSize: 14, fontWeight: '700', marginBottom: 8 }}>{knowledge.title}</Text>

          {/* Symptômes */}
          {knowledge.symptoms && knowledge.symptoms.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: C.am, fontSize: 11, fontWeight: '600', marginBottom: 4 }}>🔍 SYMPTÔMES</Text>
              {knowledge.symptoms.map((s: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>• {s}</Text>
              ))}
            </View>
          )}

          {/* Causes */}
          {knowledge.causes && knowledge.causes.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: '#f97316', fontSize: 11, fontWeight: '600', marginBottom: 4 }}>⚠️ CAUSES PROBABLES</Text>
              {knowledge.causes.map((c: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>• {c}</Text>
              ))}
            </View>
          )}

          {/* Solutions */}
          {knowledge.solutions && knowledge.solutions.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: C.gn, fontSize: 11, fontWeight: '600', marginBottom: 4 }}>✅ SOLUTIONS</Text>
              {knowledge.solutions.map((s: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>{i + 1}. {s}</Text>
              ))}
            </View>
          )}

          {/* Pièces nécessaires */}
          {knowledge.partsNeeded && knowledge.partsNeeded.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: C.cy, fontSize: 11, fontWeight: '600', marginBottom: 4 }}>🔧 PIÈCES NÉCESSAIRES</Text>
              {knowledge.partsNeeded.map((p: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>• {p}</Text>
              ))}
            </View>
          )}

          {/* Temps moyen */}
          {knowledge.avgRepairTime && (
            <View style={{ backgroundColor: C.s2, borderRadius: 8, padding: 10, marginTop: 4 }}>
              <Text style={{ color: C.cy, fontSize: 12, fontWeight: '600' }}>⏱️ Temps moyen de réparation : {knowledge.avgRepairTime}</Text>
            </View>
          )}

          </View>
      )}
    </TouchableOpacity>
  )
}

// Wrapper qui affiche toujours l'historique, même sans knowledge
// ============================================
// PREVIOUS INTERVENTIONS
// ============================================
function PreviousInterventions({ errorCode, machineId, token }: { errorCode: string; machineId?: string; token: string }) {
  const [prevTickets, setPrevTickets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      try {
        const tickets = await fetch(`${API}/tickets`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
        // Remplacer localhost par l'IP du serveur dans les URLs des photos/audio
        const serverHost = API.replace('http://', '').replace(':3001', '')
        tickets.forEach((t: any) => {
          if (t.reportImages) {
            t.reportImages = t.reportImages.map((p: string) => p.replace('localhost:9000', `${serverHost}:9000`))
          }
          if (t.reportAudio) {
            t.reportAudio = t.reportAudio.replace('localhost:9000', `${serverHost}:9000`)
          }
        })
        const matching = tickets.filter((t: any) =>
          t.errorCode === errorCode &&
          t.machine?.id === machineId &&
          (t.status === 'VERIFIED' || t.status === 'CLOSED' || t.status === 'RESOLVED') &&
          t.report
        ).sort((a: any, b: any) => new Date(b.resolvedAt || b.createdAt).getTime() - new Date(a.resolvedAt || a.createdAt).getTime())
        setPrevTickets(matching)
      } catch {}
      setLoading(false)
    }
    load()
  }, [errorCode])

  if (loading || prevTickets.length === 0) return null

  return (
    <View style={{ marginTop: 12 }}>
      <Text style={{ color: C.pu, fontSize: 11, fontWeight: '600', marginBottom: 8 }}>📋 INTERVENTIONS PRÉCÉDENTES ({prevTickets.length})</Text>
      {prevTickets.map((t: any, i: number) => (
        <View key={t.id} style={{ backgroundColor: C.s2, borderRadius: 8, padding: 12, marginBottom: 8, borderLeftWidth: 3, borderLeftColor: t.verificationStatus === 'PASSED' ? C.gn : C.am }}>
          {/* Header */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ color: C.wh, fontSize: 12, fontWeight: '600' }}>{t.assignedTo?.name || 'Technicien'}</Text>
              {t.verificationStatus === 'PASSED' && (
                <View style={{ backgroundColor: C.gn + '20', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10 }}>
                  <Text style={{ color: C.gn, fontSize: 9, fontWeight: '700' }}>VÉRIFIÉ ✓</Text>
                </View>
              )}
            </View>
            <Text style={{ color: C.td, fontSize: 10 }}>{new Date(t.createdAt).toLocaleDateString()}</Text>
          </View>

          {/* Rapport */}
          <Text style={{ color: C.t, fontSize: 12, marginBottom: 6 }}>📝 {t.report}</Text>

          {/* Durée */}
          {t.resolvedAt && (
            <Text style={{ color: C.cy, fontSize: 10 }}>
              ⏱️ Durée : {Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000)} min
            </Text>
          )}

          {/* Photos */}
          {t.reportImages && t.reportImages.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <Text style={{ color: C.am, fontSize: 10, fontWeight: '600', marginBottom: 4 }}>📸 Photos de l'intervention :</Text>
              <ScrollView horizontal>
                {t.reportImages.map((photo: string, j: number) => (
                  <TouchableOpacity key={j} onPress={() => { if (typeof window !== 'undefined') window.open(photo, '_blank') }}>
                    <Image source={{ uri: photo }} style={{ width: 100, height: 70, borderRadius: 6, marginRight: 8 }} resizeMode="cover" />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Audio */}
          {t.reportAudio && (
            <AudioPlayer uri={t.reportAudio} label={`Vocal de ${t.assignedTo?.name || 'technicien'}`} />
          )}

          {/* Captures caméra automatiques */}
          {t.cameraCaptures && t.cameraCaptures.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <Text style={{ color: C.cy, fontSize: 10, fontWeight: '600', marginBottom: 4 }}>📷 Captures caméra (auto) :</Text>
              <ScrollView horizontal>
                {t.cameraCaptures.map((cap: any, j: number) => (
                  <View key={j} style={{ marginRight: 8 }}>
                    <Image source={{ uri: cap.url }} style={{ width: 100, height: 60, borderRadius: 6 }} />
                    <Text style={{ color: C.td, fontSize: 8, marginTop: 2, textAlign: 'center' }}>{cap.type} • {cap.time}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Incohérence */}
          {t.inconsistencyDetected && (
            <View style={{ marginTop: 6, backgroundColor: C.rd + '15', padding: 6, borderRadius: 6 }}>
              <Text style={{ color: C.rd, fontSize: 10, fontWeight: '600' }}>⚠️ Incohérence détectée lors de cette intervention</Text>
            </View>
          )}
        </View>
      ))}
    </View>
  )
}

// ============================================
// VOICE RECORDER COMPONENT (Web + Mobile)
// ============================================
function VoiceRecorder({ onRecorded }: { onRecorded: (uri: string) => void }) {
  const [isRecording, setIsRecording] = useState(false)
  const [recordingUri, setRecordingUri] = useState<string | null>(null)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const mediaRecorderRef = React.useRef<any>(null)
  const chunksRef = React.useRef<Blob[]>([])
  const timerRef = React.useRef<any>(null)
  const audioRef = React.useRef<HTMLAudioElement | null>(null)

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      mediaRecorderRef.current = mediaRecorder
      chunksRef.current = []

      mediaRecorder.ondataavailable = (e: any) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const url = URL.createObjectURL(blob)
        setRecordingUri(url)
        onRecorded(url)
        stream.getTracks().forEach(track => track.stop())
      }

      mediaRecorder.start()
      setIsRecording(true)
      setDuration(0)
      timerRef.current = setInterval(() => setDuration(d => d + 1), 1000)
    } catch (e) {
      Alert.alert('Erreur', 'Impossible d\'accéder au microphone. Vérifiez les permissions.')
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    clearInterval(timerRef.current)
    setIsRecording(false)
  }

  const playRecording = () => {
    if (!recordingUri) return
    if (playing && audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      setPlaying(false)
      return
    }
    const audio = new Audio(recordingUri)
    audioRef.current = audio
    setPlaying(true)
    audio.onended = () => setPlaying(false)
    audio.play()
  }

  const deleteRecording = () => {
    setRecordingUri(null)
    setDuration(0)
    onRecorded('')
  }

  const formatTime = (sec: number) => `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}`

  return (
    <View style={{ backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 16, marginBottom: 14 }}>
      {!recordingUri ? (
        <View style={{ alignItems: 'center' }}>
          {isRecording ? (
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.rd + '30', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                <View style={{ width: 24, height: 24, borderRadius: 4, backgroundColor: C.rd }} />
              </View>
              <Text style={{ color: C.rd, fontSize: 20, fontWeight: '700', marginBottom: 4 }}>{formatTime(duration)}</Text>
              <Text style={{ color: C.td, fontSize: 11, marginBottom: 12 }}>Enregistrement en cours...</Text>
              <TouchableOpacity onPress={stopRecording} style={{ backgroundColor: C.rd, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 8 }}>
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>⏹️ Arrêter</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ alignItems: 'center' }}>
              <TouchableOpacity onPress={startRecording} style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.cy + '20', alignItems: 'center', justifyContent: 'center', marginBottom: 8, borderWidth: 2, borderColor: C.cy }}>
                <Text style={{ fontSize: 24 }}>🎙️</Text>
              </TouchableOpacity>
              <Text style={{ color: C.td, fontSize: 11 }}>Appuyer pour enregistrer</Text>
            </View>
          )}
        </View>
      ) : (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TouchableOpacity onPress={playRecording} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: playing ? C.am + '20' : C.gn + '20', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20 }}>{playing ? '⏸️' : '▶️'}</Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.wh, fontSize: 13, fontWeight: '600' }}>Message vocal enregistré</Text>
              <Text style={{ color: C.td, fontSize: 11 }}>Durée : {formatTime(duration)}</Text>
            </View>
            <TouchableOpacity onPress={deleteRecording} style={{ padding: 8 }}>
              <Text style={{ color: C.rd, fontSize: 18 }}>🗑️</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  )
}
// ============================================
// AUDIO PLAYER COMPONENT
// ============================================
function AudioPlayer({ uri, label }: { uri: string; label: string }) {
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState<Audio.Sound | null>(null)

  const togglePlay = async () => {
    if (playing && sound) {
      await sound.stopAsync()
      setPlaying(false)
      return
    }
    try {
      const { sound: s } = await Audio.Sound.createAsync({ uri })
      setSound(s)
      setPlaying(true)
      s.setOnPlaybackStatusUpdate((status: any) => {
        if (status.didJustFinish) setPlaying(false)
      })
      await s.playAsync()
    } catch (e) {
      console.log('Audio play error:', e)
      Alert.alert('Erreur', 'Impossible de lire l\'audio')
    }
  }

  return (
    <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.s2, padding: 10, borderRadius: 8 }}>
      <TouchableOpacity onPress={togglePlay} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: playing ? C.am + '20' : C.gn + '20', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 16 }}>{playing ? '⏸️' : '▶️'}</Text>
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.wh, fontSize: 12, fontWeight: '600' }}>🎙️ {label}</Text>
        <Text style={{ color: C.td, fontSize: 10 }}>Appuyer pour {playing ? 'arrêter' : 'écouter'}</Text>
      </View>
    </View>
  )
}
// ============================================
// STYLES
// ============================================
const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  loginBox: { flex: 1, justifyContent: 'center', padding: 32 },
  logoText: { color: C.cy, fontSize: 32, fontWeight: '800', letterSpacing: 4, textAlign: 'center' },
  logoSub: { color: C.td, fontSize: 10, letterSpacing: 3, textAlign: 'center', marginTop: 4 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: C.b, paddingTop: 50 },
  headerTitle: { color: C.cy, fontSize: 18, fontWeight: '800', letterSpacing: 2 },
  label: { color: C.td, fontSize: 12, fontWeight: '500', marginBottom: 4 },
  input: { backgroundColor: C.s2, borderWidth: 1, borderColor: C.b, borderRadius: 8, padding: 12, color: C.wh, fontSize: 14, marginBottom: 14 },
  error: { color: C.rd, fontSize: 12, textAlign: 'center', marginBottom: 10 },
  btnPrimary: { backgroundColor: C.cy, borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 10 },
  btnPrimaryText: { color: '#000', fontSize: 16, fontWeight: '700' },
  statCard: { backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 14, alignItems: 'center' },
  ticketCard: { backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 14, marginBottom: 10, borderLeftWidth: 3 },
  ticketMachine: { color: C.wh, fontSize: 15, fontWeight: '700' },
  ticketDesc: { color: C.td, fontSize: 12, marginTop: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 4 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  detailCard: { backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 16, marginBottom: 12 },
  detailTitle: { color: C.wh, fontSize: 20, fontWeight: '700' },
  btnAction: { borderRadius: 10, padding: 16, alignItems: 'center' },
  btnActionText: { color: '#fff', fontSize: 16, fontWeight: '700' },
})