import React from 'react'
import { View, Text, ScrollView, TouchableOpacity, Image, StatusBar, Alert } from 'react-native'
import { C, priorityColor, statusColor } from '../constants/colors'
import { s } from '../styles'
import { KnowledgeGuide } from '../components/KnowledgeGuide'
import { PreviousInterventions } from '../components/PreviousInterventions'
import { AudioPlayer } from '../components/AudioPlayer'
import { INITIAL_INTERVENTION_FORM, type InterventionFormState } from '../types/reportForm.types'
import type { Ticket, User } from '../types/domain'
import type { ScreenName } from '../navigation/screens'

export function TicketDetailScreen({
  selectedTicket, user, token, setScreen, setReportForm, takeCharge, requestReinforcement, decline,
}: {
  selectedTicket: Ticket
  user: User | null
  token: string
  setScreen: React.Dispatch<React.SetStateAction<ScreenName>>
  setReportForm: React.Dispatch<React.SetStateAction<InterventionFormState>>
  takeCharge: (id: string) => Promise<void>
  requestReinforcement: () => Promise<void>
  decline: (id: string) => Promise<void>
}) {
  const t = selectedTicket
  const isAssignedToMe = t.assignedTo?.id === user?.id
  const canTakeCharge = t.status === 'OPEN' || t.status === 'REOPENED'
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

              {/* Dire non tout de suite plutot que laisser courir le delai : quand
                  tous les techniciens ont refuse, le controleur est alerte sans
                  attendre. */}
              {canTakeCharge && (
                <TouchableOpacity
                  style={[s.btnAction, { backgroundColor: C.s2, borderWidth: 1, borderColor: C.rd }]}
                  onPress={() => Alert.alert(
                    'Je ne peux pas intervenir',
                    "Vous ne serez plus relancé pour cette alerte. Si personne ne peut, votre responsable est prévenu tout de suite.",
                    [{ text: 'Annuler', style: 'cancel' }, { text: 'Confirmer', style: 'destructive', onPress: () => decline(t.id) }],
                  )}
                >
                  <Text style={[s.btnActionText, { color: C.rd }]}>🚫 Je ne peux pas intervenir</Text>
                </TouchableOpacity>
              )}

              {canResolve && (
                <TouchableOpacity style={[s.btnAction, { backgroundColor: C.gn }]} onPress={() => { setReportForm(INITIAL_INTERVENTION_FORM); setScreen('report') }}>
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
