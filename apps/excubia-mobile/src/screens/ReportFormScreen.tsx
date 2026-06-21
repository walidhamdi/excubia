import React from 'react'
import { View, Text, TextInput, ScrollView, TouchableOpacity, Image, StatusBar } from 'react-native'
import { C } from '../constants/colors'
import { s } from '../styles'
import { VoiceRecorder } from '../components/VoiceRecorder'
import { REPORT_ACTIONS } from '../constants/reportActions.constants'
import type { ReportFormState } from '../types/reportForm.types'
import type { Ticket } from '../types/domain'
import type { ScreenName } from '../navigation/screens'

export function ReportFormScreen({
  selectedTicket, reportForm, setReportForm, setScreen, submitReport, pickImage,
}: {
  selectedTicket: Ticket
  reportForm: ReportFormState
  setReportForm: React.Dispatch<React.SetStateAction<ReportFormState>>
  setScreen: React.Dispatch<React.SetStateAction<ScreenName>>
  submitReport: () => Promise<void>
  pickImage: () => Promise<void>
}) {
    const actions = REPORT_ACTIONS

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
