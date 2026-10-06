import { API } from '../../config'
import { api } from './apiClient'
import type { Ticket } from '../types/domain'
import type { InterventionFormState } from '../types/reportForm.types'

/**
 * `api` ne lève JAMAIS sur un statut d'erreur : il renvoie le corps tel quel,
 * volontairement, parce que tous les écrans de liste attendent une donnée et
 * qu'une exception les casserait.
 *
 * Ce contrat convient aux lectures. Il ne convient pas aux DEUX gestes qui
 * engagent quelqu'un — prendre en charge, clore. Un refus y arrive sous forme
 * de `{ statusCode, message }`, que le code appelant lit comme un succès : le
 * technicien voit « ✅ pris en charge » alors que le serveur a refusé.
 *
 * On ne change pas le contrat global — on le durcit ici, là où un faux succès
 * envoie quelqu'un sur une machine pour rien.
 */
export const refusSiErreur = (corps: any): any => {
  if (corps && typeof corps === 'object' && typeof corps.statusCode === 'number' && corps.statusCode >= 400) {
    const m = corps.message
    throw new Error(Array.isArray(m) ? m.join(' · ') : m || 'Le serveur a refusé la demande.')
  }
  return corps
}

export function fetchTickets(token: string): Promise<Ticket[]> {
  return api.get('/tickets', token)
}

/**
 * Le detail COMPLET d'un ticket — avec son contexte de detection.
 *
 * Passe par `api.get`, donc par le renouvellement de session : le `fetch` brut
 * d'avant ne rejouait pas sur 401. Apres quinze minutes (duree du jeton
 * d'acces), il renvoyait le corps d'erreur COMME SI c'etait un ticket — et
 * l'ecran affichait alors « aucune fenetre capteurs », ce qui est faux.
 *
 * Un contexte manquant et un contexte qu'on n'a pas pu charger ne sont pas la
 * meme chose. Le premier s'affiche, le second doit LEVER.
 */
export async function fetchTicket(ticketId: string, token: string): Promise<Ticket> {
  return refusSiErreur(await api.get(`/tickets/${ticketId}`, token))
}


/**
 * PRENDRE LA RESPONSABILITÉ d'une intervention.
 *
 * Remplace l'ancien `assignAndStartTicket`, qui enchaînait `PUT /assign` puis
 * `PUT /start`. Deux écritures pour un seul geste : si la seconde échouait, le
 * ticket restait affecté sans être commencé, et personne ne le voyait.
 *
 * Un seul appel désormais, arbitré par la base : le premier à appuyer gagne.
 * Le second reçoit un 409 nommant celui qui a pris — et ce message est fait
 * pour être montré tel quel.
 */
export async function acceptTicket(ticketId: string, token: string): Promise<Ticket> {
  // Le serveur renvoie `findOne(id)` — donc le ticket COMPLET, avec son
  // contexte de détection. On le jetait, puis on rechargeait la LISTE, dont les
  // lignes n'ont pas ce contexte : le formulaire affichait alors « ⛔ contexte
  // NON CHARGÉ » juste après une prise en charge réussie.
  return refusSiErreur(await api.post(`/tickets/${ticketId}/accept`, {}, token))
}

/**
 * Clore une intervention — et poser l'étiquette d'apprentissage, en un envoi.
 *
 * LES CLÉS DE L'AUTRE BRANCHE SONT OMISES, PAS MISES À NULL. Le serveur déclare
 * `actionTaken` et `falseAlarmReason` en `Joi.forbidden()` sur la branche
 * opposée, et `forbidden()` refuse AUSSI `null` — envoyer la clé vide
 * produirait un 400 là où l'omettre passe.
 *
 * `feedbackBy` n'existe plus : c'est le serveur qui inscrit qui a réparé, depuis
 * le jeton. Une paternité déclarée par l'appelant n'en est pas une preuve.
 */
export async function resolveTicket(
  ticketId: string,
  payload: { photoUrl: string; audioUrl: string; form: InterventionFormState },
  token: string,
): Promise<void> {
  const { form } = payload
  if (!form.decision) throw new Error("Aucune décision n'a été prise.")

  const body: Record<string, unknown> = {
    decision: form.decision,
    photos: payload.photoUrl ? [payload.photoUrl] : [],
    audioUrl: payload.audioUrl || null,
  }
  if (form.comment?.trim()) body.comment = form.comment.trim()

  if (form.decision === 'TRUE_FAULT') {
    body.actionTaken = form.actionTaken
    // Optionnels : absents s'ils n'ont pas été choisis, jamais `null`.
    if (form.faultType) body.faultType = form.faultType
    if (form.component) body.component = form.component
    if (form.rootCause) body.rootCause = form.rootCause
  } else {
    body.falseAlarmReason = form.falseAlarmReason
  }

  refusSiErreur(await api.put(`/tickets/${ticketId}/resolve`, body, token))
}

/**
 * « Je ne peux pas intervenir ». Le technicien n'est plus relancé pour cette
 * alerte ; quand tous ceux du niveau 1 ont refusé, le contrôleur est alerté
 * tout de suite.
 */
export async function declineTicket(ticketId: string, token: string): Promise<void> {
  refusSiErreur(await api.post(`/tickets/${ticketId}/decline`, {}, token))
}
