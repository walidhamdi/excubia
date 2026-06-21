import { useCallback, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { fetchTickets, assignAndStartTicket, resolveTicket } from '../services/ticketsService'
import { uploadPhoto, uploadAudio } from '../services/uploadService'
import { INITIAL_REPORT_FORM, type ReportFormState } from '../types/reportForm.types'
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
  const [reportForm, setReportForm] = useState<ReportFormState>(INITIAL_REPORT_FORM)

  const loadTickets = useCallback(async (overrideToken?: string) => {
    try {
      const data = await fetchTickets(overrideToken || token)
      setTickets(data)
    } catch (e) { console.error(e) }
  }, [token])

  const takeCharge = useCallback(async (ticketId: string) => {
    if (!user) return
    await assignAndStartTicket(ticketId, user.id, token)
    const updatedTickets = await fetchTickets(token)
    setTickets(updatedTickets)
    const updated = updatedTickets.find((t: Ticket) => t.id === ticketId)
    if (updated) setSelectedTicket(updated)
    Alert.alert('✅', 'Vous avez pris en charge ce ticket')
  }, [token, user])

  const submitReport = useCallback(async (onDone: () => void) => {
    if (!selectedTicket || !reportForm.action) return

    let photoUrl = ''
    let audioUrl = ''

    if (reportForm.photo) {
      photoUrl = await uploadPhoto(reportForm.photo, `ticket-${selectedTicket.id}-photo.jpg`, token)
    }

    const audioUri = (reportForm as any).audio
    if (audioUri) {
      audioUrl = await uploadAudio(audioUri, `ticket-${selectedTicket.id}-audio.m4a`, token)
    }

    const report = `${reportForm.action}${reportForm.report ? ' — ' + reportForm.report : ''}`

    try {
      await resolveTicket(
        selectedTicket.id,
        { report, photoUrl, audioUrl, reportForm, feedbackBy: user?.id || null },
        token,
      )
      console.log('Ticket resolved with:', { report, photoUrl, audioUrl })
    } catch (e) { console.log('Resolve error:', e) }

    setReportForm(INITIAL_REPORT_FORM)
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
    setReportForm(INITIAL_REPORT_FORM)
  }, [])

  return {
    tickets, setTickets,
    selectedTicket, setSelectedTicket,
    reportForm, setReportForm,
    myTickets, openCount, inProgressCount,
    loadTickets, takeCharge, submitReport, pickImage, requestReinforcement,
    reset,
  }
}
