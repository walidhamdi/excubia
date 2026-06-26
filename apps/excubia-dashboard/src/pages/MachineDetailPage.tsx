import { useState, useEffect } from 'react'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { C, priorityColor, sensorIcon, statusColor, ticketStatusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import { StatCard } from '../components/ui/StatCard'
import { CameraGrid } from '../components/CameraGrid'
import { SleepDetailBanner } from '../components/SleepDetailBanner'
import { api } from '../services/apiClient'
import type { Event, Machine, Ticket } from '../types/domain'

export function MachineDetailPage({ machine, tickets, events, onBack, onWake, onExtend }: {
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
