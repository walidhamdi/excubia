import React from 'react'
import {
  View, Text, ScrollView, TouchableOpacity, StatusBar, RefreshControl, ActivityIndicator,
} from 'react-native'
import { C } from '../constants/colors'
import { s } from '../styles'
import type { ValidationRequest } from '../hooks/useValidationRequests'
import type { User } from '../types/domain'
import type { ScreenName } from '../navigation/screens'

/**
 * « À valider » — les questions posées au technicien sur SES machines.
 *
 * Deux règles de conception, et elles se voient à l'écran :
 *
 *  1. **Une réponse = un geste.** Le technicien a les mains sales, il est
 *     debout devant une machine. Pas de formulaire, pas de champ de saisie, pas
 *     d'écran de confirmation : deux gros boutons, on tape, c'est fini.
 *
 *  2. **Langage d'atelier.** « Cette panne était-elle réelle ? » et non
 *     « Confirmer le label FAULT_REAL ». Le libellé de la question vient du
 *     serveur : le mobile ne traduit aucun code, il affiche une phrase.
 */

/** Les réponses possibles, par type de question. Deux à quatre choix, jamais plus. */
const CHOICES: Record<string, { value: string; label: string; color: string }[]> = {
  FAULT_REAL: [
    { value: 'REAL', label: '⚠️ Vraie panne', color: C.rd },
    { value: 'FALSE_ALARM', label: '✅ Fausse alerte', color: C.gn },
  ],
  STOP_REASON: [
    { value: 'BREAKDOWN', label: '⚠️ Panne', color: C.rd },
    { value: 'MAINTENANCE', label: '🔧 Maintenance', color: C.cy },
    { value: 'SHIFT_END', label: '🕐 Fin de poste', color: C.gn },
    { value: 'OTHER', label: '❓ Autre', color: C.td },
  ],
}

const QUESTION: Record<string, string> = {
  FAULT_REAL: 'Cette panne était-elle réelle ?',
  STOP_REASON: "Pourquoi la machine s'est-elle arrêtée ?",
}

const METRIC_LABEL: Record<string, string> = {
  CURRENT: '⚡ Courant',
  VIBRATION: '📳 Vibration',
  TOWER: '🚦 Tour lumineuse',
  VISION: '📷 Vision',
  FUSION: '🔗 Fusion',
}

/** « il y a 3 min » — repère plus utile qu'une heure absolue dans un atelier. */
const ago = (iso: string): string => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (min < 1) return "à l'instant"
  if (min < 60) return `il y a ${min} min`
  const h = Math.round(min / 60)
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`
}

export function ValidationScreen({
  user, requests, loading, error, onRefresh, onAnswer, setScreen,
}: {
  user: User | null
  requests: ValidationRequest[]
  loading: boolean
  error: string
  onRefresh: () => void
  onAnswer: (id: string, value: string) => void
  setScreen: React.Dispatch<React.SetStateAction<ScreenName>>
}) {
  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" />

      <View style={s.header}>
        <View>
          <Text style={s.headerTitle}>À VALIDER</Text>
          <Text style={{ color: C.td, fontSize: 11 }}>
            {user?.name} • {requests.length} question{requests.length > 1 ? 's' : ''} en attente
          </Text>
        </View>
        <TouchableOpacity onPress={() => setScreen('tickets')}>
          <Text style={{ color: C.cy, fontSize: 14 }}>Tickets →</Text>
        </TouchableOpacity>
      </View>

      {error !== '' && (
        <View style={{ backgroundColor: `${C.am}22`, padding: 10, margin: 12, borderRadius: 8 }}>
          <Text style={{ color: C.am, fontSize: 12 }}>⚠️ {error}</Text>
        </View>
      )}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={C.cy} />}
      >
        {loading && requests.length === 0 && (
          <ActivityIndicator color={C.cy} style={{ marginTop: 40 }} />
        )}

        {!loading && requests.length === 0 && (
          <View style={{ alignItems: 'center', marginTop: 60 }}>
            <Text style={{ fontSize: 44 }}>✅</Text>
            <Text style={{ color: C.t, fontSize: 15, marginTop: 12 }}>Rien à valider</Text>
            <Text style={{ color: C.td, fontSize: 12, marginTop: 6, textAlign: 'center', paddingHorizontal: 40 }}>
              Les questions sur vos machines apparaîtront ici, même si vous étiez
              hors ligne au moment où elles ont été posées.
            </Text>
          </View>
        )}

        {requests.map(r => {
          const choices = CHOICES[r.kind] ?? CHOICES.FAULT_REAL
          return (
            <View
              key={r.id}
              style={{
                backgroundColor: C.s1, borderRadius: 12, padding: 14, marginBottom: 12,
                borderWidth: 1, borderColor: r.escalatedToAdmin ? `${C.am}55` : C.b,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <Text style={{ color: C.wh, fontSize: 16, fontWeight: '700' }}>{r.machine.name}</Text>
                <Text style={{ color: C.td, fontSize: 11 }}>{r.machine.matricule}</Text>
                {r.machine.zone ? <Text style={{ color: C.td, fontSize: 11 }}>• {r.machine.zone}</Text> : null}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <Text style={{ color: C.cy, fontSize: 12 }}>{METRIC_LABEL[r.metric] ?? r.metric}</Text>
                <Text style={{ color: C.td, fontSize: 11 }}>{ago(r.windowStart)}</Text>
                {/* Fenêtre encore ouverte = la machine est toujours en défaut.
                    Le dire change la réponse du technicien. */}
                {r.windowEnd === null && (
                  <Text style={{ color: C.am, fontSize: 11 }}>• toujours en cours</Text>
                )}
              </View>

              {r.escalatedToAdmin && (
                <Text style={{ color: C.am, fontSize: 11, marginTop: 6 }}>
                  ⚠️ Aucun technicien assigné à cette machine — vous la recevez comme responsable.
                </Text>
              )}

              {r.repairOrder?.description ? (
                <Text style={{ color: C.t, fontSize: 12, marginTop: 8 }} numberOfLines={2}>
                  {r.repairOrder.description}
                </Text>
              ) : null}

              <Text style={{ color: C.wh, fontSize: 14, marginTop: 12, marginBottom: 10 }}>
                {QUESTION[r.kind] ?? 'Votre avis ?'}
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {choices.map(c => (
                  <TouchableOpacity
                    key={c.value}
                    onPress={() => onAnswer(r.id, c.value)}
                    // Cible tactile généreuse : on répond avec des gants.
                    style={{
                      flexGrow: 1, minWidth: 130, paddingVertical: 14, paddingHorizontal: 12,
                      borderRadius: 10, alignItems: 'center',
                      backgroundColor: `${c.color}1e`, borderWidth: 1, borderColor: `${c.color}88`,
                    }}
                  >
                    <Text style={{ color: c.color, fontSize: 14, fontWeight: '700' }}>{c.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )
        })}
      </ScrollView>
    </View>
  )
}
