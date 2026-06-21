import { API } from '../../config'
import { api } from './apiClient'
import type { Ticket } from '../types/domain'
import type { ReportFormState } from '../types/reportForm.types'

export function fetchTickets(token: string): Promise<Ticket[]> {
  return api.get('/tickets', token)
}

export function fetchTicket(ticketId: string, token: string): Promise<Ticket> {
  return fetch(`${API}/tickets/${ticketId}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
}

export async function assignAndStartTicket(ticketId: string, userId: string, token: string): Promise<void> {
  await api.put(`/tickets/${ticketId}/assign`, { userId }, token)
  await api.put(`/tickets/${ticketId}/start`, {}, token)
}

/**
 * Resolve a ticket with a structured report payload. Mirrors the original
 * inline fetch exactly: PUT to `/tickets/{id}/resolve`, JSON body with feedback.
 */
export async function resolveTicket(
  ticketId: string,
  payload: {
    report: string
    photoUrl: string
    audioUrl: string
    reportForm: ReportFormState
    feedbackBy: string | null
  },
  token: string,
): Promise<void> {
  await fetch(`${API}/tickets/${ticketId}/resolve`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      report: payload.report,
      photos: payload.photoUrl ? [payload.photoUrl] : [],
      audioUrl: payload.audioUrl || null,
      feedbackType: payload.reportForm.feedbackType || 'TRUE_POSITIVE',
      feedbackSubcategory: payload.reportForm.feedbackSubcategory || null,
      feedbackComment: payload.reportForm.feedbackComment || null,
      feedbackBy: payload.feedbackBy,
    }),
  })
}
