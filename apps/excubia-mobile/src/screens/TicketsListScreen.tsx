import React from 'react'
import { View, Text, ScrollView, TouchableOpacity, StatusBar, Alert } from 'react-native'
import { API } from '../../config'
import { C, priorityColor, statusColor } from '../constants/colors'
import { s } from '../styles'
import { getSleepState, fmtSleepRemaining } from '../utils/sleepState'
import { fetchTicket } from '../services/ticketsService'
import { duration } from '../utils/time'
import type { EscalationSummary, Machine, Ticket, User } from '../types/domain'
import type { ScreenName } from '../navigation/screens'

export function TicketsListScreen({
  user, connected, myTickets, openCount, inProgressCount, token,
  loadTickets, setSelectedTicket, setScreen, onLogout, pendingValidations = 0,
  escalations = [], onOpenEscalation,
}: {
  user: User | null
  connected: boolean
  myTickets: Ticket[]
  openCount: number
  inProgressCount: number
  token: string
  loadTickets: (t?: string) => Promise<void>
  setSelectedTicket: React.Dispatch<React.SetStateAction<Ticket | null>>
  setScreen: React.Dispatch<React.SetStateAction<ScreenName>>
  onLogout: () => void
  /** Nombre de questions en attente — la pastille du bouton « À valider ». */
  pendingValidations?: number
  /** Alertes escaladées jusqu'à moi (contrôleur, directeur). */
  escalations?: EscalationSummary[]
  onOpenEscalation?: (ticketId: string) => void
}) {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" />
        {/* Header */}
        <View style={s.header}>
          <View>
            <Text style={s.headerTitle}>EXCUBIA</Text>
            <Text style={{ color: C.td, fontSize: 11 }}>{user?.name} • {user?.role} • {user?.zone || 'Toutes zones'}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connected ? C.gn : C.rd }} />
            <TouchableOpacity onPress={onLogout}>
              <Text style={{ color: C.td, fontSize: 20 }}>🚪</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Entree vers la file « A valider ».
            Placee AVANT les statistiques et non dans un menu : une question
            sans reponse perd sa valeur en quelques heures, elle doit se voir
            des l'ouverture. Masquee quand il n'y a rien — un bouton toujours
            present finit par ne plus etre lu. */}
        {pendingValidations > 0 && (
          <TouchableOpacity
            onPress={() => setScreen('validation')}
            style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
              marginHorizontal: 16, marginTop: 16, padding: 14, borderRadius: 12,
              backgroundColor: `${C.am}1e`, borderWidth: 1, borderColor: `${C.am}77`,
            }}
          >
            <View>
              <Text style={{ color: C.am, fontSize: 15, fontWeight: '700' }}>
                ✋ {pendingValidations} question{pendingValidations > 1 ? 's' : ''} en attente
              </Text>
              <Text style={{ color: C.td, fontSize: 11, marginTop: 2 }}>
                Votre avis sur vos machines — 2 secondes
              </Text>
            </View>
            <Text style={{ color: C.am, fontSize: 20 }}>›</Text>
          </TouchableOpacity>
        )}

        {/* Alertes escaladees jusqu'a moi. EN TETE, avant tout le reste : ce
            sont des pannes que personne n'a prises, et c'est pour cela qu'elles
            arrivent ici. */}
        {escalations.length > 0 && (
          <View style={{ marginHorizontal: 16, marginTop: 16 }}>
            <Text style={{ color: C.rd, fontSize: 11, fontWeight: '700', marginBottom: 6 }}>
              ⚠️ ALERTES ESCALADÉES ({escalations.length})
            </Text>
            {escalations.map(e => {
              const color = e.acknowledgedBy ? C.cy : e.exhaustedAt ? C.rd : C.am
              return (
                <TouchableOpacity
                  key={e.repairOrderId}
                  onPress={() => onOpenEscalation?.(e.repairOrderId)}
                  style={[s.ticketCard, { borderLeftColor: color, backgroundColor: `${color}12` }]}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={s.ticketMachine}>{e.machine.name}</Text>
                    <Text style={{ color, fontSize: 13, fontWeight: '700' }}>{duration(e.minutesWithoutResponse)}</Text>
                  </View>
                  <Text style={s.ticketDesc} numberOfLines={1}>{e.description}</Text>
                  <Text style={{ color, fontSize: 11, marginTop: 4 }}>
                    {e.acknowledgedBy
                      ? `✋ ${e.acknowledgedBy.name} s'en occupe`
                      : `Techniciens sans réponse · ${e.currentLevelName ?? `niveau ${e.currentLevel}`} ${e.attempt}/${e.maxAttempts}`}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        )}

        {/* Stats */}
        <View style={{ flexDirection: 'row', gap: 10, padding: 16 }}>
          <View style={[s.statCard, { flex: 1 }]}>
            <Text style={{ color: C.td, fontSize: 10 }}>À PRENDRE</Text>
            <Text style={{ color: openCount > 0 ? C.am : C.gn, fontSize: 28, fontWeight: '700' }}>{openCount}</Text>
          </View>
          <View style={[s.statCard, { flex: 1 }]}>
            <Text style={{ color: C.td, fontSize: 10 }}>EN COURS</Text>
            <Text style={{ color: inProgressCount > 0 ? C.pu : C.gn, fontSize: 28, fontWeight: '700' }}>{inProgressCount}</Text>
          </View>
          <View style={[s.statCard, { flex: 1 }]}>
            <Text style={{ color: C.td, fontSize: 10 }}>TOTAL</Text>
            <Text style={{ color: C.cy, fontSize: 28, fontWeight: '700' }}>{myTickets.length}</Text>
          </View>
        </View>

        {/* Refresh */}
        <TouchableOpacity onPress={() => loadTickets()} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          <Text style={{ color: C.cy, fontSize: 12 }}>🔄 Rafraîchir</Text>
        </TouchableOpacity>

        {/* Sleep Banner Global */}
        {(() => {
          const sleepingMachines = [...new Map(
            myTickets
              .map(t => t.machine)
              .filter((m): m is Machine => !!m && !!m.sleepMode)
              .map(m => [m.id, m])
          ).values()]
          if (sleepingMachines.length === 0) return null
          const hasOverdue = sleepingMachines.some(m => getSleepState(m) === 'overdue')
          const bannerColor = hasOverdue ? C.rd : C.am
          const bannerBg = hasOverdue ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)'
          return (
            <View style={{ marginHorizontal: 16, marginBottom: 12, padding: 12, backgroundColor: bannerBg, borderRadius: 10, borderLeftWidth: 4, borderLeftColor: bannerColor }}>
              <Text style={{ color: bannerColor, fontSize: 13, fontWeight: '700', marginBottom: 4 }}>
                💤 {sleepingMachines.length} machine{sleepingMachines.length > 1 ? 's' : ''} en sommeil
              </Text>
              {sleepingMachines.slice(0, 3).map(m => (
                <Text key={m.id} style={{ color: C.wh, fontSize: 11, marginTop: 2 }}>
                  • {m.name} — {fmtSleepRemaining(m)}{getSleepState(m) === 'overdue' ? ' ⚠️ DÉPASSÉ' : ''}
                </Text>
              ))}
              {sleepingMachines.length > 3 && (
                <Text style={{ color: C.td, fontSize: 11, marginTop: 2 }}>
                  ... et {sleepingMachines.length - 3} autre{sleepingMachines.length - 3 > 1 ? 's' : ''}
                </Text>
              )}
            </View>
          )
        })()}

        {/* Tickets List */}
        <ScrollView style={{ flex: 1, paddingHorizontal: 16 }}>
          {myTickets.length === 0 && (
            <View style={{ alignItems: 'center', paddingTop: 60 }}>
              <Text style={{ fontSize: 40 }}>🎫</Text>
              <Text style={{ color: C.td, fontSize: 14, marginTop: 8 }}>Aucun ticket pour vous</Text>
            </View>
          )}
          {myTickets.map(t => {
            const isActive = !['RESOLVED', 'VERIFIED', 'CLOSED'].includes(t.status)
            const sleepState = isActive ? getSleepState(t.machine) : 'none'
            const sleepBorderColor = sleepState === 'overdue' ? C.rd : sleepState === 'sleeping' ? C.am : (statusColor[t.status] || C.td)
            return (
            <TouchableOpacity key={t.id} onPress={async () => {
              // Le detail complet porte le CONTEXTE DE DETECTION, que la liste
              // n'a pas. Sur echec on ouvre quand meme — un technicien devant
              // une machine reparee doit pouvoir rendre compte — mais on le DIT,
              // et le ticket de repli garde `detection` a `undefined`, ce que le
              // formulaire distingue d'une absence confirmee de fenetre.
              try {
                setSelectedTicket(await fetchTicket(t.id, token))
              } catch (e) {
                setSelectedTicket(t)
                Alert.alert(
                  'Contexte de detection indisponible',
                  `${(e as Error).message}\n\nVous pouvez cloturer, mais sans voir ce que le capteur a mesure.`,
                )
              }
              setScreen('ticket-detail')
            }}
              style={[s.ticketCard, { borderLeftColor: sleepBorderColor, borderLeftWidth: sleepState !== 'none' ? 4 : 3 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={s.ticketMachine}>{t.machine?.name}</Text>
                    {sleepState === 'sleeping' && (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: C.am, backgroundColor: 'transparent' }}>
                        <Text style={{ color: C.am, fontSize: 10, fontStyle: 'italic', fontWeight: '600' }}>💤 sommeil</Text>
                      </View>
                    )}
                    {sleepState === 'overdue' && (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: C.rd, backgroundColor: 'transparent' }}>
                        <Text style={{ color: C.rd, fontSize: 10, fontStyle: 'italic', fontWeight: '600' }}>💤 oublié</Text>
                      </View>
                    )}
                  </View>
                  <Text style={s.ticketDesc}>
                    {t.errorCode ? `#${t.errorCode} ` : ''}{t.description?.substring(0, 40)}
                  </Text>
                  <Text style={{ color: C.td, fontSize: 10, marginTop: 4 }}>{new Date(t.createdAt).toLocaleString()}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <View style={[s.badge, { backgroundColor: priorityColor[t.priority] + '30' }]}>
                    <Text style={[s.badgeText, { color: priorityColor[t.priority] }]}>{t.priority}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: (statusColor[t.status] || C.td) + '30' }]}>
                    <Text style={[s.badgeText, { color: statusColor[t.status] || C.td }]}>{t.status}</Text>
                  </View>
                </View>
              </View>
              {t.inconsistencyDetected && <Text style={{ color: C.rd, fontSize: 11, marginTop: 6 }}>⚠️ Incohérence détectée</Text>}
            </TouchableOpacity>
            )
          })}
          <View style={{ height: 30 }} />
        </ScrollView>
      </View>
    )
}
