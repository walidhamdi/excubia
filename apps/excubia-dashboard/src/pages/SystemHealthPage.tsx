import { useState, useEffect } from 'react'
import { C, statusColor, sensorIcon } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Input } from '../components/ui/Input'
import { api } from '../services/apiClient'

export function SystemHealthPage() {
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
