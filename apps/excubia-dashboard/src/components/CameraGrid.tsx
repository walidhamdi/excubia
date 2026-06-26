import { useState, useEffect } from 'react'
import { C } from '../constants/colors'
import { Btn } from './ui/Btn'
import { Badge } from './ui/Badge'
import { Card } from './ui/Card'
import { EmptyState } from './ui/EmptyState'

export function CameraGrid({ jetsonIp, sensors }: { jetsonIp: string; sensors: string[] }) {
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
