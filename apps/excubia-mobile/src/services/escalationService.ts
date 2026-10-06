import { api } from './apiClient'
import { refusSiErreur } from './ticketsService'
import type { EscalationStatus, EscalationSummary } from '../types/domain'

/** État de l'escalade d'une intervention, historique d'alerte compris. */
export async function fetchEscalationStatus(ticketId: string, token: string): Promise<EscalationStatus> {
  return refusSiErreur(await api.get(`/escalation/tickets/${ticketId}/status`, token))
}

/** Les alertes escaladées jusqu'à moi (contrôleur, directeur). */
export async function fetchMyEscalations(token: string): Promise<EscalationSummary[]> {
  const data = refusSiErreur(await api.get('/escalation/tickets/mine', token))
  return Array.isArray(data) ? data : []
}

/** « Je m'en occupe » : l'escalade s'arrête, je prends la main. */
export async function acknowledgeEscalation(ticketId: string, token: string): Promise<EscalationStatus> {
  return refusSiErreur(await api.post(`/escalation/tickets/${ticketId}/ack`, {}, token))
}

/** « Relancer les techniciens » : nouvelle alerte au niveau 1, maintenant. */
export async function relaunchTechnicians(ticketId: string, token: string): Promise<EscalationStatus> {
  return refusSiErreur(await api.post(`/escalation/tickets/${ticketId}/relaunch`, {}, token))
}

/** Mes alertes restées sans réponse, au pas courant de leur échelle. */
export async function fetchPendingAlerts(token: string): Promise<{ repairOrderId: string; level: number; attempt: number }[]> {
  const data = refusSiErreur(await api.get('/escalation/tickets/pending', token))
  return Array.isArray(data) ? data : []
}
