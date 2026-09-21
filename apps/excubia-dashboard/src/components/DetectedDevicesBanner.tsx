import { C } from '../constants/colors'
import { Badge } from './ui/Badge'

export type DetectedDevice = {
  id: string
  deviceId: string
  name: string | null
  ip: string | null
  machineId: string | null
  linked: boolean
  online: boolean
  source: string
}

/**
 * Normalise un appareil détecté, qu'il vienne du socket (`device:detected`,
 * champs `machineId` / `linked`) ou de `GET /jetsons` (champs
 * `reportedMachineId` / `linkedMachineId`). Une seule forme pour l'UI.
 */
export function normalizeDetected(d: any): DetectedDevice {
  return {
    id: d.id,
    deviceId: d.deviceId,
    name: d.name ?? null,
    ip: d.ip ?? null,
    machineId: d.machineId ?? d.reportedMachineId ?? null,
    linked: typeof d.linked === 'boolean' ? d.linked : d.linkedMachineId != null,
    online: typeof d.online === 'boolean' ? d.online : true,
    source: d.source ?? 'probe',
  }
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center', fontSize: 11 }}>
      <span style={{ color: C.td }}>{label}</span>
      <code style={{ color: C.wh, fontFamily: 'monospace', fontSize: 11 }}>{value}</code>
    </span>
  )
}

/**
 * Bannière d'onboarding des Jetson détectés sur le réseau (SUPER_ADMIN).
 * Purement présentationnel : la donnée et les actions viennent d'App.
 */
export function DetectedDevicesBanner({
  devices,
  onDismiss,
  onConfigure,
}: {
  devices: DetectedDevice[]
  onDismiss: (id: string) => void
  onConfigure?: () => void
}) {
  if (devices.length === 0) return null
  return (
    <div
      style={{
        marginBottom: 16,
        background: 'rgba(0,229,255,0.06)',
        border: `1px solid ${C.cy}40`,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          borderBottom: `1px solid ${C.b}`,
        }}
      >
        <span style={{ fontSize: 16 }}>🛰️</span>
        <span style={{ color: C.wh, fontSize: 14, fontWeight: 700 }}>
          {devices.length} Jetson détecté{devices.length > 1 ? 's' : ''} sur le réseau
        </span>
        <span style={{ color: C.td, fontSize: 11 }}>— à configurer</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {devices.map((d) => (
          <div
            key={d.deviceId}
            style={{
              padding: '12px 16px',
              borderBottom: `1px solid ${C.b}`,
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              opacity: d.online ? 1 : 0.6,
            }}
          >
            <div style={{ minWidth: 220, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                <span style={{ color: C.wh, fontSize: 14, fontWeight: 700 }}>
                  {d.name || 'Jetson sans nom'}
                </span>
                {d.online ? (
                  <Badge text="🟢 en ligne" color={C.gn} />
                ) : (
                  <Badge text="⚪ hors ligne" color={C.td} />
                )}
                {d.linked ? (
                  <Badge text="déjà lié" color={C.gn} />
                ) : (
                  <Badge text="nouveau" color={C.am} />
                )}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 8 }}>
                <Chip label="IP" value={d.ip || '—'} />
                <Chip
                  label="ID"
                  value={(d.machineId || d.deviceId).slice(0, 8) + '…'}
                />
                <Chip label="source" value={d.source} />
              </div>

              <div style={{ fontSize: 12, color: C.td, lineHeight: 1.6 }}>
                {d.linked ? (
                  <>✓ Déjà rattaché à une machine existante — aucune action requise.</>
                ) : (
                  <>
                    <div style={{ color: C.t, marginBottom: 2 }}>Étapes de configuration :</div>
                    1. <b>Gestion Machines</b> → « + Machine » : créez la machine.
                    <br />
                    2. Flashez le <b>matricule</b> généré sur le Jetson.
                    <br />
                    3. Le Jetson se lie automatiquement à sa prochaine connexion.
                  </>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {!d.linked && onConfigure && (
                <button
                  onClick={onConfigure}
                  style={{
                    background: C.cy,
                    color: '#000',
                    border: 'none',
                    borderRadius: 8,
                    padding: '7px 14px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  Configurer
                </button>
              )}
              <button
                onClick={() => onDismiss(d.id)}
                style={{
                  background: 'none',
                  color: C.td,
                  border: `1px solid ${C.b}`,
                  borderRadius: 8,
                  padding: '7px 12px',
                  fontSize: 12,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                Ignorer
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
