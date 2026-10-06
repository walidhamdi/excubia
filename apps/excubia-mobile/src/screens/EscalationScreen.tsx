import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity, StatusBar, Alert, ActivityIndicator, RefreshControl } from 'react-native'
import { C, priorityColor } from '../constants/colors'
import { s } from '../styles'
import { socket } from '../services/socket'
import { acknowledgeEscalation, fetchEscalationStatus, relaunchTechnicians } from '../services/escalationService'
import { ago, clock, duration } from '../utils/time'
import type { EscalationStatus, EscalationTimelineEntry } from '../types/domain'

/**
 * L'écran du CONTRÔLEUR (et du directeur) : une alerte que les techniciens
 * n'ont pas prise.
 *
 * Volontairement réduit : ce qui se passe, deux gestes, l'historique. Le
 * contrôleur n'intervient pas sur la machine — il décide qui le fera.
 */
export function EscalationScreen({
  ticketId, token, onBack,
}: {
  ticketId: string
  token: string
  onBack: () => void
}) {
  const [st, setSt] = useState<EscalationStatus | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'ack' | 'relaunch' | null>(null)

  const load = useCallback(async () => {
    try {
      setSt(await fetchEscalationStatus(ticketId, token))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [ticketId, token])

  useEffect(() => {
    void load()
    const onUpdate = (u: { repairOrderId?: string; id?: string }) => {
      if ((u.repairOrderId ?? u.id) === ticketId) void load()
    }
    socket.on('escalation:update', onUpdate)
    socket.on('ticket:update', onUpdate)
    // « Sans réponse depuis X min » doit avancer même sans événement.
    const timer = setInterval(load, 60_000)
    return () => {
      socket.off('escalation:update', onUpdate)
      socket.off('ticket:update', onUpdate)
      clearInterval(timer)
    }
  }, [ticketId, load])

  const act = async (kind: 'ack' | 'relaunch') => {
    setBusy(kind)
    try {
      setSt(kind === 'ack'
        ? await acknowledgeEscalation(ticketId, token)
        : await relaunchTechnicians(ticketId, token))
      Alert.alert('✅', kind === 'ack'
        ? "Vous avez pris la main : l'escalade est arrêtée."
        : 'Les techniciens ont été relancés.')
    } catch (e) {
      Alert.alert('Impossible', (e as Error).message)
      void load()
    } finally {
      setBusy(null)
    }
  }

  const header = (
    <View style={s.header}>
      <TouchableOpacity onPress={onBack}>
        <Text style={{ color: C.cy, fontSize: 16 }}>← Retour</Text>
      </TouchableOpacity>
      <Text style={{ color: C.am, fontSize: 13, fontWeight: '700' }}>⚠️ ESCALADE</Text>
    </View>
  )

  if (!st) {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" />
        {header}
        <View style={{ padding: 24, alignItems: 'center' }}>
          {error
            ? <Text style={{ color: C.rd, textAlign: 'center' }}>{error}</Text>
            : <ActivityIndicator color={C.cy} />}
        </View>
      </View>
    )
  }

  const waiting = st.status === 'OPEN' || st.status === 'REOPENED'
  const techs = st.levels[0]
  const firstAlert = st.timeline.find(e => e.type === 'ALERT')

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" />
      {header}
      <ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.cy} />}>
        <View style={{ padding: 16 }}>
          {/* Ce qui se passe */}
          <View style={[s.detailCard, { borderLeftColor: priorityColor[st.priority] ?? C.am, borderLeftWidth: 3 }]}>
            <Text style={s.detailTitle}>{st.machine.name}</Text>
            <Text style={{ color: C.td, fontSize: 13 }}>📍 {st.machine.zone} • {st.priority}</Text>
            {!!st.description && <Text style={{ color: C.t, fontSize: 14, marginTop: 6 }}>{st.description}</Text>}
          </View>

          <StateBanner st={st} techCount={techs?.users.length ?? 0} firstAlertAt={firstAlert?.at ?? st.startedAt} />

          {/* Les deux gestes */}
          {waiting && (st.canAcknowledge || st.canRelaunch) && (
            <View style={{ gap: 10, marginBottom: 12 }}>
              {st.canAcknowledge && (
                <TouchableOpacity
                  disabled={busy !== null}
                  style={[s.btnAction, { backgroundColor: C.gn, opacity: busy ? 0.6 : 1 }]}
                  onPress={() => Alert.alert(
                    "Je m'en occupe",
                    "L'escalade s'arrête : vous prenez la main sur cette alerte.",
                    [{ text: 'Annuler', style: 'cancel' }, { text: 'Confirmer', onPress: () => act('ack') }],
                  )}
                >
                  <Text style={s.btnActionText}>{busy === 'ack' ? '…' : "✋ Je m'en occupe"}</Text>
                </TouchableOpacity>
              )}
              {st.canRelaunch && (
                <TouchableOpacity
                  disabled={busy !== null}
                  style={[s.btnAction, { backgroundColor: C.s2, borderWidth: 1, borderColor: C.am, opacity: busy ? 0.6 : 1 }]}
                  onPress={() => act('relaunch')}
                >
                  <Text style={[s.btnActionText, { color: C.am }]}>
                    {busy === 'relaunch' ? '…' : '📣 Relancer les techniciens'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Techniciens d'astreinte */}
          {techs && (
            <View style={s.detailCard}>
              <Text style={{ color: C.td, fontSize: 11, fontWeight: '600', marginBottom: 8 }}>
                {techs.name.toUpperCase()} — NIVEAU 1
              </Text>
              {techs.users.map(u => (
                <Text key={u.id} style={{ color: u.declined ? C.rd : C.t, fontSize: 14, marginBottom: 2 }}>
                  {u.declined ? '🚫' : '👤'} {u.name}{u.declined ? ' — ne peut pas intervenir' : ''}
                </Text>
              ))}
            </View>
          )}

          {/* Historique d'alerte */}
          <View style={s.detailCard}>
            <Text style={{ color: C.td, fontSize: 11, fontWeight: '600', marginBottom: 10 }}>HISTORIQUE D'ALERTE</Text>
            {[...st.timeline].reverse().map((e, i) => <TimelineRow key={i} e={e} />)}
            {st.timeline.length === 0 && <Text style={{ color: C.td }}>Aucune alerte envoyée.</Text>}
          </View>
        </View>
      </ScrollView>
    </View>
  )
}

function StateBanner({ st, techCount, firstAlertAt }: { st: EscalationStatus; techCount: number; firstAlertAt: string }) {
  let color = C.am
  let title: string
  let detail: string | null = null

  if (st.acceptedBy) {
    color = C.gn
    title = `✅ Pris en charge par ${st.acceptedBy.name}`
    detail = st.acceptedAt ? ago(st.acceptedAt) : null
  } else if (st.acknowledgedBy) {
    color = C.cy
    title = `✋ ${st.acknowledgedBy.name} s'en occupe`
    detail = `Escalade arrêtée ${st.acknowledgedAt ? ago(st.acknowledgedAt) : ''} — en attente d'un technicien.`
  } else if (st.pausedAt) {
    color = C.td
    title = '⏸ Escalade en pause'
    detail = 'Arrêt planifié ou machine en veille : le délai reprendra à la fin.'
  } else if (st.exhaustedAt) {
    color = C.rd
    title = '⛔ Personne n’a répondu'
    detail = 'Tous les niveaux ont été alertés.'
  } else {
    title = `${techCount} technicien${techCount > 1 ? 's' : ''} alerté${techCount > 1 ? 's' : ''} ${ago(firstAlertAt)} — aucune réponse`
    const level = st.currentLevelName ? `${st.currentLevelName} · alerte ${st.attempt}/${st.maxAttempts ?? 1}` : null
    const next = st.nextAt ? `prochaine étape à ${clock(st.nextAt)}` : null
    detail = [level, next].filter(Boolean).join(' — ')
  }

  return (
    <View style={[s.detailCard, { backgroundColor: `${color}1e`, borderColor: `${color}77` }]}>
      <Text style={{ color, fontSize: 16, fontWeight: '700' }}>{title}</Text>
      {st.minutesWithoutResponse !== null && !st.acceptedBy && (
        <Text style={{ color: C.wh, fontSize: 28, fontWeight: '800', marginTop: 6 }}>
          {duration(st.minutesWithoutResponse)}
          <Text style={{ color: C.td, fontSize: 13, fontWeight: '400' }}>  sans prise en charge</Text>
        </Text>
      )}
      {!!detail && <Text style={{ color: C.t, fontSize: 13, marginTop: 4 }}>{detail}</Text>}
    </View>
  )
}

const EVENT_LABEL: Record<string, { icon: string; text: string; color: string }> = {
  DECLINED: { icon: '🚫', text: 'ne peut pas intervenir', color: C.rd },
  ACKNOWLEDGED: { icon: '✋', text: "s'en occupe — escalade arrêtée", color: C.cy },
  RELAUNCHED: { icon: '📣', text: 'a relancé les techniciens', color: C.am },
  PAUSED: { icon: '⏸', text: 'Escalade en pause (arrêt planifié / veille)', color: C.td },
  RESUMED: { icon: '▶️', text: 'Escalade reprise', color: C.td },
  EXHAUSTED: { icon: '⛔', text: 'Tous les niveaux alertés, sans réponse', color: C.rd },
}

function TimelineRow({ e }: { e: EscalationTimelineEntry }) {
  if ('users' in e) {
    const label = e.type === 'ALERT'
      ? `🔔 ${e.levelName} alerté${e.attempt > 1 ? ` (${e.attempt}e fois)` : ''}`
      : e.type === 'REMINDER'
        ? `🔁 Rappel — ${e.levelName}`
        : `📣 Relance — ${e.levelName}`
    return (
      <View style={{ flexDirection: 'row', marginBottom: 10 }}>
        <Text style={{ color: C.td, fontSize: 12, width: 48 }}>{clock(e.at)}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ color: e.type === 'ALERT' ? C.wh : C.t, fontSize: 13, fontWeight: e.type === 'ALERT' ? '700' : '400' }}>
            {label}
          </Text>
          <Text style={{ color: C.td, fontSize: 12 }}>
            {e.users.map(u => `${u.name}${u.responded ? ' ✓' : ''}`).join(', ') || 'aucun destinataire'}
          </Text>
        </View>
      </View>
    )
  }
  const l = EVENT_LABEL[e.type] ?? { icon: '•', text: e.type, color: C.t }
  return (
    <View style={{ flexDirection: 'row', marginBottom: 10 }}>
      <Text style={{ color: C.td, fontSize: 12, width: 48 }}>{clock(e.at)}</Text>
      <Text style={{ color: l.color, fontSize: 13, flex: 1 }}>
        {l.icon} {e.by ? `${e.by.name} ` : ''}{l.text}
      </Text>
    </View>
  )
}
