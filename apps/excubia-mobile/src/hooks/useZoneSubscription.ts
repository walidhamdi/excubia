import { useEffect } from 'react'
import { socket } from '../services/socket'
import type { User } from '../types/domain'

/**
 * Joins the Socket.IO room for the current user's zone. Mobile only receives
 * `wake:*:zone` events targeted at its joined room; without this hook the
 * sleep/wake alerts never reach the device.
 *
 * Preserves the original behavior exactly: if the user has multiple comma-
 * separated zones, only the first is joined (Phase 2 comment in original).
 */
export function useZoneSubscription(user: User | null) {
  useEffect(() => {
    if (!user || !user.zone) return
    const zones = user.zone.split(',').map(z => z.trim()).filter(Boolean)
    // Si plusieurs zones, on rejoint la première (Socket.IO room unique)
    // Phase 2 : émettre plusieurs join:zone si nécessaire
    if (zones.length === 0) return
    // Les rooms sont perdues à chaque reconnexion : on rejoint à chaque connect.
    const join = () => socket.emit('join:zone', zones[0])
    if (socket.connected) join()
    socket.on('connect', join)
    return () => { socket.off('connect', join) }
  }, [user])
}
