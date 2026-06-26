import { useState, useEffect } from 'react'
import { View, Text, ScrollView, TouchableOpacity, Image } from 'react-native'
import { API } from '../../config'
import { C } from '../constants/colors'
import { AudioPlayer } from './AudioPlayer'

export function PreviousInterventions({ errorCode, machineId, token }: { errorCode: string; machineId?: string; token: string }) {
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
