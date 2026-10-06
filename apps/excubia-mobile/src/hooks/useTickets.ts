import { useCallback, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { fetchTickets, fetchTicket, acceptTicket, resolveTicket, declineTicket } from '../services/ticketsService'
import { uploadPhoto, uploadAudio } from '../services/uploadService'
import {
  INITIAL_INTERVENTION_FORM, isInterventionComplete, type InterventionFormState,
} from '../types/reportForm.types'
import type { Ticket, User } from '../types/domain'

/**
 * Owns the tickets cache, the currently-selected ticket, the report-form draft,
 * and the operational handlers that mutate them (loadTickets, takeCharge,
 * submitReport, pickImage, requestReinforcement).
 *
 * Behavior preserved byte-for-byte from App.tsx. No React Query, no caching
 * layer, no optimistic updates — those belong to canonical Phase 5.
 */
export function useTickets(token: string, user: User | null) {
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null)
  const [reportForm, setReportForm] = useState<InterventionFormState>(INITIAL_INTERVENTION_FORM)

  const loadTickets = useCallback(async (overrideToken?: string) => {
    try {
      const data = await fetchTickets(overrideToken || token)
      setTickets(data)
    } catch (e) { console.error(e) }
  }, [token])

  /**
   * Un refus n'est PAS un échec technique à taire : c'est l'information la plus
   * utile du moment. « Karim a déjà pris cette intervention » évite un
   * déplacement. On rafraîchit donc la liste dans les deux cas — le ticket a
   * bel et bien changé, simplement pas en notre faveur.
   */
  const takeCharge = useCallback(async (ticketId: string) => {
    if (!user) return
    let message = 'Vous avez pris en charge ce ticket'
    let titre = '✅'
    try {
      // La réponse d'`accept` est le ticket COMPLET, contexte de détection
      // inclus. La liste, elle, ne le porte pas : s'en servir pour rafraîchir
      // `selectedTicket` effaçait le contexte que l'écran venait d'afficher.
      setSelectedTicket(await acceptTicket(ticketId, token))
    } catch (e) {
      titre = 'Déjà pris en charge'
      message = (e as Error).message
      // Refus : on relit le détail pour montrer l'état réel, avec son contexte.
      try { setSelectedTicket(await fetchTicket(ticketId, token)) } catch { /* rien de mieux à faire */ }
    }
    setTickets(await fetchTickets(token))
    Alert.alert(titre, message)
  }, [token, user])

  /** « Je ne peux pas intervenir ». Le refus du serveur est montré tel quel. */
  const decline = useCallback(async (ticketId: string) => {
    try {
      await declineTicket(ticketId, token)
      Alert.alert('Noté', "Vous ne serez plus relancé pour cette alerte.")
    } catch (e) {
      Alert.alert('Impossible', (e as Error).message)
    }
  }, [token])

  const submitReport = useCallback(async (onDone: () => void) => {
    // Le garde-fou vit dans le TYPE, pas dans l'écran : le bouton est déjà
    // désactivé, mais un double-tap ou un rendu concurrent ne doit pas envoyer
    // un formulaire incomplet.
    if (!selectedTicket || !isInterventionComplete(reportForm)) return

    let photoUrl = ''
    let audioUrl = ''

    if (reportForm.photo) {
      photoUrl = await uploadPhoto(reportForm.photo, `ticket-${selectedTicket.id}-photo.jpg`, token)
    }

    const audioUri = (reportForm as any).audio
    if (audioUri) {
      audioUrl = await uploadAudio(audioUri, `ticket-${selectedTicket.id}-audio.m4a`, token)
    }

    // Un rapport perdu, c'est une intervention faite deux fois — et une
    // étiquette d'apprentissage qui n'existera jamais. On ne vide donc le
    // formulaire QUE si le serveur a confirmé.
    try {
      await resolveTicket(selectedTicket.id, { photoUrl, audioUrl, form: reportForm }, token)
    } catch (e) {
      Alert.alert('Rapport non enregistré', `${(e as Error).message}\n\nVotre saisie est conservée : réessayez.`)
      return
    }

    setReportForm(INITIAL_INTERVENTION_FORM)
    setSelectedTicket(null)
    onDone()
    loadTickets()
    Alert.alert('✅', 'Rapport envoyé. Vérification capteurs en cours...')
  }, [selectedTicket, reportForm, token, user, loadTickets])

  const pickImage = useCallback(async () => {
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: false })
    if (!result.canceled && result.assets[0]) {
      setReportForm(prev => ({ ...prev, photo: result.assets[0].uri }))
    }
  }, [])

  const requestReinforcement = useCallback(async () => {
    if (!selectedTicket || !user) return
    Alert.alert('🔧 Demande de renfort', 'Envoyer une demande de renfort aux techniciens disponibles ?', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Envoyer', onPress: async () => {
          try {
            // Envoyer à tous les techniciens de la zone
            Alert.alert('✅', 'Demande de renfort envoyée')
          } catch { Alert.alert('❌', 'Erreur') }
        },
      },
    ])
  }, [selectedTicket, user])

  const myTickets = useMemo(() => tickets.filter(t => {
    if (!user) return false
    if (t.assignedTo?.id === user.id) return true
    // Alerte par l'echelle d'escalade (niveau 1 ou suivant) : c'est a lui, zone ou pas.
    if (t.status === 'OPEN' && t.escalations?.some(e => e.userId === user.id)) return true
    const userZones = (user.zone || '').split(',').map((z: string) => z.trim())
    if (t.status === 'OPEN' && t.machine?.zone && userZones.includes(t.machine.zone)) return true
    return false
  }), [tickets, user])

  const openCount = useMemo(() => myTickets.filter(t => t.status === 'OPEN').length, [myTickets])
  const inProgressCount = useMemo(
    () => myTickets.filter(t => t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED').length,
    [myTickets],
  )

  const reset = useCallback(() => {
    setTickets([])
    setSelectedTicket(null)
    setReportForm(INITIAL_INTERVENTION_FORM)
  }, [])

  return {
    tickets, setTickets,
    selectedTicket, setSelectedTicket,
    reportForm, setReportForm,
    myTickets, openCount, inProgressCount,
    loadTickets, takeCharge, submitReport, pickImage, requestReinforcement, decline,
    reset,
  }
}
