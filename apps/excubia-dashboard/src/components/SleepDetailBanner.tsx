import { useState, useEffect } from 'react'
import { C } from '../constants/colors'
import { Btn } from './ui/Btn'
import type { Machine } from '../types/domain'

export function SleepDetailBanner({ machine, onWake, onExtend }: { machine: Machine; onWake: () => void; onExtend: (minutes: number) => void }) {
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

