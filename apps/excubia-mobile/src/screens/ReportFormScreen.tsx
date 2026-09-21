import React, { useState } from 'react'
import { View, Text, TextInput, ScrollView, TouchableOpacity, Image, StatusBar } from 'react-native'
import { C } from '../constants/colors'
import { s } from '../styles'
import { VoiceRecorder } from '../components/VoiceRecorder'
import {
  ACTIONS_TAKEN, COMPONENTS, DECISIONS, FALSE_ALARM_REASONS, FAULT_TYPES,
  measurementOf, METRIC_LABELS, NON_ANSWER_LABELS, ROOT_CAUSES,
} from '../constants/labeling.constants'
import { isInterventionComplete, type InterventionFormState } from '../types/reportForm.types'
import type { Ticket } from '../types/domain'
import type { ScreenName } from '../navigation/screens'

/**
 * CLÔTURE D'INTERVENTION — et étiquetage, en un seul geste.
 *
 * Avant ce lot, le technicien répondait DEUX FOIS à la même question : ici, avec
 * six valeurs dont une pré-cochée, puis dans la file « À VALIDER » avec trois
 * autres. Les deux réponses vivaient dans deux tables qui ne se référençaient
 * pas, et rien ne les obligeait à concorder.
 *
 * L'ordre des questions n'est pas cosmétique. La DÉCISION vient en premier,
 * avant l'action et le composant : c'est elle l'étiquette d'apprentissage, et la
 * poser après un formulaire de rapport en faisait une formalité de fin de
 * saisie. Le contexte de détection la précède, pour qu'on réponde en regardant
 * ce que la machine a mesuré — pas de mémoire.
 */

/** Un choix parmi une liste fermée. `value` part au serveur, `label` reste ici. */
function ChoiceRow<T extends string>({ choices, selected, onSelect, color = C.cy }: {
  choices: readonly { value: T; label: string }[]
  selected: T | null
  onSelect: (v: T) => void
  color?: string
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
      {choices.map(c => {
        const on = selected === c.value
        return (
          <TouchableOpacity
            key={c.value}
            onPress={() => onSelect(c.value)}
            // Cible tactile généreuse : on répond avec des gants.
            style={{
              paddingHorizontal: 14, paddingVertical: 11, borderRadius: 8,
              backgroundColor: on ? color : C.s2,
              borderWidth: 1, borderColor: on ? color : C.b,
            }}
          >
            <Text style={{ color: on ? '#000' : C.td, fontSize: 13, fontWeight: '600' }}>{c.label}</Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

/**
 * Le libellé d'affichage d'un code, lu dans le vocabulaire qui fait foi.
 *
 * On ne recopie PAS les libellés dans le récapitulatif : deux listes finiraient
 * par diverger, et le technicien confirmerait un texte qui ne correspond plus à
 * la valeur envoyée.
 */
const libelle = <T extends string>(
  choix: readonly { value: T; label: string }[],
  v: T | null,
): string | null => (v ? (choix.find(c => c.value === v)?.label ?? v) : null)

const heure = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null

export function ReportFormScreen({
  selectedTicket, reportForm, setReportForm, setScreen, submitReport, pickImage,
}: {
  selectedTicket: Ticket
  reportForm: InterventionFormState
  setReportForm: React.Dispatch<React.SetStateAction<InterventionFormState>>
  setScreen: React.Dispatch<React.SetStateAction<ScreenName>>
  submitReport: () => Promise<void>
  pickImage: () => Promise<void>
}) {
  const f = reportForm
  const d = (selectedTicket as any).detection as {
    metric?: string; detectedEventType?: string; windowStart?: string
    windowEnd?: string | null; machineRegime?: string
    thresholds?: { normalBelow: number; alertAtOrAbove: number; unit: string } | null
  } | null | undefined
  /**
   * La mesure, lue selon la MÉTRIQUE et non selon une clé fixe.
   *
   * `event.data.value` était codé pour CURRENT. VIBRATION publie
   * `anomaly_score`, TOWER des booléens : l'écran n'affichait donc rien dès
   * qu'on sortait du courant, alors que le serveur envoyait bien le contexte.
   */
  const mesure = measurementOf(d?.metric, (selectedTicket as any).event?.data)

  /**
   * Changer de décision VIDE l'autre branche. Sans cela un `faultType` choisi
   * puis abandonné partirait avec une fausse alerte — que le serveur refuse
   * (`Joi.forbidden()`), par un 400 que le technicien ne saurait pas lire.
   */
  const choisirDecision = (decision: 'TRUE_FAULT' | 'FALSE_ALARM') =>
    {
      setConfirme(false)
      setReportForm(p => ({
        ...p, decision,
        actionTaken: null, faultType: null, component: null, rootCause: null, falseAlarmReason: null,
      }))
    }

  /**
   * ÉTAPE DE CONFIRMATION — un garde-fou contre le tap accidentel, rien de plus.
   *
   * Ni mot de passe, ni double saisie : le geste doit rester rapide. Ce qu'on
   * empêche, c'est de clore une intervention en effleurant l'écran avec des
   * gants — pas de tricher. « Modifier » ne réinitialise RIEN : c'est le même
   * état de formulaire, simplement réaffiché.
   */
  const [confirme, setConfirme] = useState(false)

  /**
   * CONTEXTE INCONNU = SOUMISSION BLOQUÉE.
   *
   * On distingue trois états, et un seul bloque :
   *   objet      le contexte est là                        → on peut étiqueter
   *   `null`     le serveur confirme qu'il n'y en a pas     → on peut clôturer
   *              (machine en SHADOW, sleepMode, sans politique) : l'ordre doit
   *              rester clôturable, il ne produira simplement pas d'étiquette
   *   undefined  on n'a PAS PU charger                      → BLOQUÉ
   *
   * Étiqueter sans avoir vu la mesure, c'est répondre de mémoire — et une
   * étiquette posée de mémoire vaut moins qu'un champ vide, parce qu'elle a
   * l'air d'être une donnée.
   */
  const contexteInconnu = d === undefined

  const pret = isInterventionComplete(f) && !contexteInconnu

  const recap: { k: string; v: string | null }[] =
    f.decision === 'TRUE_FAULT'
      ? [
          // Rien laisse en blanc : le recapitulatif montre ce qui sera REELLEMENT
          // persiste. Un champ non choisi part en `Unknown` — le dire ici evite
          // que le technicien decouvre apres coup une valeur qu'il n'a pas vue.
          { k: 'Décision', v: '⚠️ Vraie panne' },
          { k: 'Type de panne', v: libelle(FAULT_TYPES, f.faultType) ?? NON_ANSWER_LABELS.Unknown },
          { k: 'Composant', v: libelle(COMPONENTS, f.component) ?? NON_ANSWER_LABELS.Unknown },
          { k: 'Cause trouvée', v: libelle(ROOT_CAUSES, f.rootCause) ?? NON_ANSWER_LABELS.Unknown },
          { k: 'Action effectuée', v: libelle(ACTIONS_TAKEN, f.actionTaken) },
          { k: 'Commentaire', v: f.comment.trim() || null },
        ]
      : [
          { k: 'Décision', v: '✅ Fausse alerte' },
          { k: 'Raison', v: libelle(FALSE_ALARM_REASONS, f.falseAlarmReason) },
          // Le serveur pose `NotApplicable` sur ces quatre champs : la question
          // ne se pose pas, et ce n'est pas la meme chose qu'une absence.
          { k: 'Type · Composant · Cause · Action', v: NON_ANSWER_LABELS.NotApplicable },
          { k: 'Commentaire', v: f.comment.trim() || null },
        ]

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView>
        <View style={s.header}>
          <TouchableOpacity onPress={() => setScreen('ticket-detail')}>
            <Text style={{ color: C.cy, fontSize: 16 }}>← Retour</Text>
          </TouchableOpacity>
          <Text style={{ color: C.wh, fontSize: 16, fontWeight: '700' }}>📝 Clôturer</Text>
        </View>

        <View style={{ padding: 16 }}>
          {/* ═══════ CONTEXTE DE DÉTECTION — lecture seule ═══════ */}
          <View style={[s.detailCard, { borderLeftWidth: 3, borderLeftColor: C.cy }]}>
            <Text style={s.detailTitle}>{selectedTicket.machine?.name}</Text>
            <Text style={{ color: C.rd, fontSize: 14, marginTop: 2 }}>
              {selectedTicket.errorCode ? `#${selectedTicket.errorCode} ` : ''}{selectedTicket.description}
            </Text>

            {d ? (
              <View style={{ marginTop: 10, gap: 3 }}>
                <Text style={{ color: C.td, fontSize: 11 }}>
                  Capteur <Text style={{ color: C.cy }}>{METRIC_LABELS[d.metric ?? ''] ?? d.metric}</Text>
                  {'  ·  '}Détection <Text style={{ color: C.am }}>{d.detectedEventType}</Text>
                </Text>
                {/* Juger « ANOMALY » sans savoir à partir de quelle valeur,
                    c'est juger de mémoire. Mesure et seuils sont affichés
                    SÉPARÉMENT : ils étaient imbriqués, si bien qu'une métrique
                    sans grandeur scalaire (vibration, tower) perdait aussi ses
                    seuils — alors que le serveur les envoyait. */}
                {typeof mesure === 'number' && (
                  <Text style={{ color: C.td, fontSize: 11 }}>
                    Mesure <Text style={{ color: C.rd, fontWeight: '700' }}>
                      {mesure.toFixed(2)}{d.thresholds?.unit ?? ''}
                    </Text>
                  </Text>
                )}
                {d.thresholds && (
                  <Text style={{ color: C.td, fontSize: 11 }}>
                    normal &lt; {d.thresholds.normalBelow}{d.thresholds.unit}
                    {'  ·  alerte ≥ '}{d.thresholds.alertAtOrAbove}{d.thresholds.unit}
                  </Text>
                )}
                <Text style={{ color: C.td, fontSize: 11 }}>
                  Fenêtre {heure(d.windowStart)}
                  {d.windowEnd ? ` → ${heure(d.windowEnd)}` : ' → en cours'}
                  {d.machineRegime ? `  ·  machine ${d.machineRegime}` : ''}
                </Text>
              </View>
            ) : d === null ? (
              // ABSENCE CONFIRMEE par le serveur : cette panne n'a pas de fenêtre
              // (machine en SHADOW, sleepMode, ou sans politique d'escalade).
              <Text style={{ color: C.am, fontSize: 11, marginTop: 10 }}>
                ⚠️ Aucune fenêtre capteurs associée — votre réponse sera enregistrée
                sur l'intervention, mais ne servira pas à l'apprentissage.
              </Text>
            ) : (
              // NON CHARGE : on ne sait RIEN. Afficher « aucune fenêtre » ici
              // serait un mensonge, et c'est exactement ce que faisait l'ancien
              // `fetch` brut après expiration du jeton.
              <Text style={{ color: C.rd, fontSize: 11, marginTop: 10, fontWeight: '600' }}>
                ⛔ Contexte de détection NON CHARGÉ — revenez à la liste et rouvrez
                le ticket. Étiqueter sans voir la mesure fausse l'apprentissage.
              </Text>
            )}
          </View>

          {/* ═══════ LA DÉCISION — obligatoire, sans défaut ═══════ */}
          <Text style={[s.label, { marginTop: 18 }]}>Cette alerte était-elle justifiée ? *</Text>
          <View style={{ gap: 8, marginBottom: 6 }}>
            {DECISIONS.map(opt => {
              const on = f.decision === opt.value
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => choisirDecision(opt.value)}
                  style={{
                    padding: 14, borderRadius: 10,
                    backgroundColor: on ? `${opt.color}28` : C.s2,
                    borderWidth: on ? 2 : 1, borderColor: on ? opt.color : C.b,
                  }}
                >
                  <Text style={{ color: on ? opt.color : C.t, fontSize: 15, fontWeight: '700' }}>{opt.label}</Text>
                  <Text style={{ color: C.td, fontSize: 11, marginTop: 3 }}>{opt.hint}</Text>
                </TouchableOpacity>
              )
            })}
          </View>

          {/* ═══════ BRANCHE : VRAIE PANNE ═══════ */}
          {f.decision === 'TRUE_FAULT' && (
            <View style={{ marginTop: 14 }}>
              <Text style={s.label}>Action effectuée *</Text>
              <ChoiceRow
                choices={ACTIONS_TAKEN} selected={f.actionTaken}
                onSelect={v => setReportForm(p => ({ ...p, actionTaken: v }))}
              />

              <Text style={[s.label, { marginTop: 14 }]}>Type de panne *</Text>
              <ChoiceRow
                choices={FAULT_TYPES} selected={f.faultType}
                onSelect={v => setReportForm(p => ({ ...p, faultType: v }))}
                color={C.am}
              />

              <Text style={[s.label, { marginTop: 14 }]}>Composant concerné</Text>
              <Text style={{ color: C.td, fontSize: 11, marginBottom: 6 }}>
                Optionnel — laissez vide si vous ne pouvez pas le déterminer.
              </Text>
              <ChoiceRow
                choices={COMPONENTS} selected={f.component}
                onSelect={v => setReportForm(p => ({ ...p, component: p.component === v ? null : v }))}
                color={C.am}
              />

              <Text style={[s.label, { marginTop: 14 }]}>Cause trouvée</Text>
              <Text style={{ color: C.td, fontSize: 11, marginBottom: 6 }}>
                Optionnel — « Indéterminé » vaut mieux qu'une réponse devinée.
              </Text>
              <ChoiceRow
                choices={ROOT_CAUSES} selected={f.rootCause}
                onSelect={v => setReportForm(p => ({ ...p, rootCause: p.rootCause === v ? null : v }))}
                color={C.am}
              />
            </View>
          )}

          {/* ═══════ BRANCHE : FAUSSE ALERTE ═══════ */}
          {f.decision === 'FALSE_ALARM' && (
            <View style={{ marginTop: 14 }}>
              <Text style={s.label}>Pourquoi l'alerte était-elle injustifiée ? *</Text>
              <ChoiceRow
                choices={FALSE_ALARM_REASONS} selected={f.falseAlarmReason}
                onSelect={v => setReportForm(p => ({ ...p, falseAlarmReason: v }))}
                color={C.gn}
              />
            </View>
          )}

          {/* ═══════ COMMUN — n'apparaît qu'une fois la décision prise ═══════ */}
          {f.decision && (
            <>
              <Text style={[s.label, { marginTop: 18 }]}>Commentaire (optionnel)</Text>
              <TextInput
                style={[s.input, { height: 80, textAlignVertical: 'top' }]}
                value={f.comment}
                onChangeText={v => setReportForm(p => ({ ...p, comment: v }))}
                placeholder="Contexte utile pour la prochaine intervention…"
                placeholderTextColor={C.td}
                multiline numberOfLines={4}
              />

              <Text style={s.label}>Message vocal (optionnel)</Text>
              <VoiceRecorder onRecorded={(uri: string) => setReportForm(p => ({ ...p, audio: uri }))} />

              <Text style={s.label}>Photo (optionnel)</Text>
              <TouchableOpacity style={[s.detailCard, { alignItems: 'center', paddingVertical: 20 }]} onPress={pickImage}>
                {f.photo ? (
                  <Image source={{ uri: f.photo }} style={{ width: 200, height: 200, borderRadius: 8 }} />
                ) : (
                  <View style={{ alignItems: 'center' }}>
                    <Text style={{ fontSize: 40 }}>📸</Text>
                    <Text style={{ color: C.cy, fontSize: 13, marginTop: 8 }}>Prendre une photo</Text>
                  </View>
                )}
              </TouchableOpacity>
            </>
          )}

          {confirme ? (
            <View style={{
              marginTop: 18, padding: 14, borderRadius: 12,
              backgroundColor: C.s2, borderWidth: 1, borderColor: C.gn,
            }}>
              <Text style={{ color: C.wh, fontSize: 15, fontWeight: '700', marginBottom: 10 }}>
                Confirmer les informations de l'intervention ?
              </Text>

              {recap.map(l => (
                <View key={l.k} style={{ flexDirection: 'row', marginBottom: 5 }}>
                  <Text style={{ color: C.td, fontSize: 12, width: 128 }}>{l.k}</Text>
                  <Text style={{
                    color: l.v ? C.t : C.td, fontSize: 12, flex: 1,
                    fontStyle: l.v ? 'normal' : 'italic',
                  }}>
                    {/* « Non renseigné » plutôt qu'une ligne vide : le technicien
                        doit voir ce qu'il NE dit pas autant que ce qu'il dit. */}
                    {l.v ?? 'Non renseigné'}
                  </Text>
                </View>
              ))}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <TouchableOpacity
                  onPress={() => setConfirme(false)}
                  style={{
                    flex: 1, paddingVertical: 13, borderRadius: 9, alignItems: 'center',
                    backgroundColor: C.s2, borderWidth: 1, borderColor: C.cy,
                  }}
                >
                  <Text style={{ color: C.cy, fontSize: 14, fontWeight: '700' }}>Modifier</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={submitReport}
                  style={{
                    flex: 1, paddingVertical: 13, borderRadius: 9, alignItems: 'center',
                    backgroundColor: C.gn,
                  }}
                >
                  <Text style={{ color: '#000', fontSize: 14, fontWeight: '700' }}>Confirmer</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={[s.btnAction, { backgroundColor: pret ? C.gn : C.td, marginTop: 18 }]}
              onPress={() => setConfirme(true)}
              disabled={!pret}
            >
              <Text style={s.btnActionText}>✅ Valider l'intervention</Text>
            </TouchableOpacity>
          )}

          {!pret && (
            <Text style={{ color: C.td, fontSize: 11, textAlign: 'center', marginTop: 10 }}>
              {contexteInconnu
                ? "Contexte de détection non chargé — revenez à la liste et rouvrez le ticket."
                : !f.decision
                ? 'Choisissez si cette alerte était justifiée.'
                : f.decision === 'TRUE_FAULT'
                  ? !f.faultType
                    ? 'Indiquez le type de panne.'
                    : "Indiquez l'action effectuée."
                  : "Indiquez pourquoi l'alerte était injustifiée."}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
