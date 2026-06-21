import { useState, useEffect } from 'react'
import { View, Text, ScrollView, TouchableOpacity, Image, StatusBar } from 'react-native'
import { API } from '../../config'
import { C } from '../constants/colors'
import { s } from '../styles'
import type { Ticket } from '../types/domain'

export function CameraScreen({ ticket, token, onBack }: { ticket: Ticket; token: string; onBack: () => void }) {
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
