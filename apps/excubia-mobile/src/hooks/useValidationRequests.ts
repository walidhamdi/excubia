import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/apiClient'
import { socket } from '../services/socket'
import type { User } from '../types/domain'

export type ValidationKind = 'FAULT_REAL' | 'STOP_REASON'

export interface ValidationRequest {
  id: string
  kind: ValidationKind
  status: 'PENDING' | 'ANSWERED' | 'EXPIRED'
  metric: string
  windowStart: string
  windowEnd: string | null
  escalatedToAdmin: boolean
  createdAt: string
  machine: { id: string; name: string; matricule: string; zone: string | null }
  repairOrder: { id: string; description: string | null; priority: string } | null
}

/**
 * La file « À valider » du technicien.
 *
 * LA SOURCE DE VÉRITÉ EST LE SERVEUR, pas le push ni le socket.
 *
 * `load()` est appelé à l'ouverture de l'écran et à chaque reconnexion. C'est
 * ce qui rend vraie la promesse « la demande est déjà là » : le téléphone a pu
 * dormir, la notification a pu être refusée, l'application a pu être tuée — la
 * question est encore dans la file. Le temps réel ne fait qu'éviter l'attente.
 *
 * Le socket ajoute donc une demande *en plus* d'un rechargement, il ne le
 * remplace jamais. Si les deux se croisent, la déduplication par `id` évite le
 * doublon.
 */
export function useValidationRequests(token: string, user: User | null) {
  const [requests, setRequests] = useState<ValidationRequest[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try {
      const data = await api.get('/validation-requests?assignedToMe&pending', token)
      setRequests(Array.isArray(data) ? data : [])
      setError('')
    } catch {
      // La file précédente est CONSERVÉE : un réseau coupé ne doit pas effacer
      // des questions qu'on peut encore lire et auxquelles on répondra à la
      // reconnexion.
      setError('Impossible de rafraîchir la liste')
    } finally {
      setLoading(false)
    }
  }, [token])

  // À l'ouverture — le chemin fiable.
  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (!user) return

    const onNew = (payload: { id: string; targetUserIds?: string[] }) => {
      // Le serveur diffuse dans la room de la société ; le ciblage voyage dans
      // la charge utile. Ce filtre est un CONFORT d'affichage, pas une
      // protection — c'est la lecture de la file, bornée société ET
      // assignation côté serveur, qui fait autorité.
      if (payload.targetUserIds && !payload.targetUserIds.includes(user.id)) return
      // On recharge plutôt que d'insérer la charge utile : elle est allégée
      // (pas de machine complète, pas d'ordre lié), et une liste à moitié
      // remplie s'affiche mal.
      void load()
    }

    const onAnswered = (payload: { id: string }) => {
      // Quelqu'un d'autre a répondu — deux techniciens assignés à la même
      // machine ont vu le même fait. La question quitte la file des deux.
      setRequests(prev => prev.filter(r => r.id !== payload.id))
    }

    // Une reconnexion signifie qu'on a pu manquer des événements : on relit.
    socket.on('connect', load)
    socket.on('validation:new', onNew)
    socket.on('validation:answered', onAnswered)
    return () => {
      socket.off('connect', load)
      socket.off('validation:new', onNew)
      socket.off('validation:answered', onAnswered)
    }
  }, [user, load])

  /**
   * Répondre. Retrait OPTIMISTE de la file : le geste doit paraître instantané
   * dans un atelier où le réseau est médiocre. En cas d'échec on recharge, ce
   * qui remet la question si elle est toujours là.
   */
  const answer = useCallback(
    async (id: string, value: string, comment?: string) => {
      setRequests(prev => prev.filter(r => r.id !== id))
      try {
        await api.post(`/validation-requests/${id}/answer`, { answer: value, comment }, token)
      } catch {
        setError("La réponse n'a pas pu être enregistrée")
        void load()
      }
    },
    [token, load],
  )

  return { requests, loading, error, load, answer }
}
