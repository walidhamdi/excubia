import { useEffect, useState } from 'react'
import { C, priorityColor, ticketStatusColor } from '../constants/colors'
import { api, apiErrorMessage } from '../services/apiClient'
import { Badge } from './ui/Badge'

/**
 * HISTORIQUE DE PANNES d'une machine.
 *
 * À ne pas confondre avec la Timeline juste au-dessus : celle-ci liste les
 * RELEVÉS capteurs — des dizaines de milliers de lignes, illisibles pour un
 * humain. Celle-là liste les PANNES : ce qui s'est cassé, qui l'a réparé,
 * comment, et avec quels enregistrements.
 *
 * C'est ce qu'un technicien devrait avoir sous les yeux en arrivant devant la
 * machine. « Ce roulement, on l'a déjà changé il y a trois semaines » est
 * l'information qui fait gagner une heure — et elle existait déjà en base,
 * simplement personne ne la demandait.
 */

interface FaultEntry {
  id: string
  errorCode: string | null
  description: string | null
  priority: string
  status: string
  metric: string | null
  openedAt: string
  resolvedAt: string | null
  minutesToResolve: number | null
  resolvedBy: string | null
  report: string | null
  actionTaken: string | null
  partsUsed: string[]
  photos: string[]
  audio: string | null
  feedbackType: string | null
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

/** « 1 h 30 » plutôt que « 90 min » — c'est ainsi qu'on parle d'une intervention. */
const duree = (min: number | null): string => {
  if (min === null) return '—'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const r = min % 60
  return r === 0 ? `${h} h` : `${h} h ${r}`
}

export const MachineFaultHistory = ({ machineId }: { machineId: string }) => {
  const [entries, setEntries] = useState<FaultEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    api.get(`/machines/${machineId}/fault-history?take=20`)
      .then(d => { setEntries(d); setError('') })
      .catch(e => setError(apiErrorMessage(e)))
      .finally(() => setLoading(false))
  }, [machineId])

  if (loading) return <div style={{ color: C.td, fontSize: 12 }}>Chargement…</div>
  if (error) return <div style={{ color: C.rd, fontSize: 12 }}>⚠️ {error}</div>
  if (entries.length === 0) {
    return <div style={{ color: C.td, fontSize: 12 }}>Aucune panne enregistrée sur cette machine.</div>
  }

  const resolues = entries.filter(e => e.minutesToResolve !== null)
  const moyenne = resolues.length
    ? Math.round(resolues.reduce((a, e) => a + e.minutesToResolve!, 0) / resolues.length)
    : null

  return (
    <div>
      <div style={{ color: C.td, fontSize: 11, marginBottom: 10 }}>
        {entries.length} panne{entries.length > 1 ? 's' : ''}
        {moyenne !== null && <> · réparation moyenne <strong style={{ color: C.t }}>{duree(moyenne)}</strong></>}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {entries.map(e => {
          const deplie = open === e.id
          // Un rapport, un geste ou un enregistrement : c'est ce qui vaut la
          // peine d'être déplié. Sans rien de tout ça, la ligne se suffit.
          const aDuContenu = !!(e.report || e.actionTaken || e.partsUsed.length || e.photos.length || e.audio)
          return (
            <div key={e.id} style={{ background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8 }}>
              <div
                onClick={() => aDuContenu && setOpen(deplie ? null : e.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '9px 11px', flexWrap: 'wrap',
                  cursor: aDuContenu ? 'pointer' : 'default',
                }}
              >
                <span style={{ color: aDuContenu ? C.cy : 'transparent', fontSize: 11, width: 10 }}>
                  {deplie ? '▾' : '▸'}
                </span>
                <span style={{ color: C.td, fontSize: 11, minWidth: 118 }}>{fmt(e.openedAt)}</span>
                <Badge text={e.priority} color={priorityColor[e.priority] ?? C.td} />
                <Badge text={e.status} color={ticketStatusColor[e.status] ?? C.td} />
                {e.errorCode && <Badge text={`#${e.errorCode}`} color={C.am} />}
                {e.metric && <span style={{ color: C.cy, fontSize: 11 }}>{e.metric}</span>}
                <span style={{ color: C.t, fontSize: 12, flex: 1, minWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {e.description || '—'}
                </span>
                <span style={{ color: C.td, fontSize: 11 }}>
                  {e.resolvedBy ? `👤 ${e.resolvedBy}` : '—'}
                </span>
                <span style={{ color: e.minutesToResolve !== null ? C.gn : C.td, fontSize: 11, minWidth: 56, textAlign: 'right' }}>
                  {duree(e.minutesToResolve)}
                </span>
              </div>

              {deplie && (
                <div style={{ padding: '0 11px 11px 29px', borderTop: `1px solid ${C.b}55` }}>
                  {e.actionTaken && (
                    <div style={{ marginTop: 8 }}>
                      <span style={{ color: C.td, fontSize: 10, textTransform: 'uppercase', letterSpacing: 1 }}>Geste</span>
                      <div style={{ color: C.t, fontSize: 12 }}>{e.actionTaken}</div>
                    </div>
                  )}
                  {e.partsUsed.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <span style={{ color: C.td, fontSize: 10, textTransform: 'uppercase', letterSpacing: 1 }}>Pièces</span>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 3 }}>
                        {e.partsUsed.map(p => <Badge key={p} text={p} color={C.cy} />)}
                      </div>
                    </div>
                  )}
                  {e.report && (
                    <div style={{ marginTop: 8 }}>
                      <span style={{ color: C.td, fontSize: 10, textTransform: 'uppercase', letterSpacing: 1 }}>Rapport</span>
                      <div style={{ color: C.t, fontSize: 12, whiteSpace: 'pre-wrap' }}>{e.report}</div>
                    </div>
                  )}
                  {(e.photos.length > 0 || e.audio) && (
                    <div style={{ marginTop: 8 }}>
                      <span style={{ color: C.td, fontSize: 10, textTransform: 'uppercase', letterSpacing: 1 }}>
                        Enregistrements du terrain
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 5, alignItems: 'center' }}>
                        {e.photos.map((url, i) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer">
                            <img
                              src={url} alt={`photo ${i + 1}`}
                              style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, border: `1px solid ${C.b}` }}
                            />
                          </a>
                        ))}
                        {e.audio && <audio controls src={e.audio} style={{ height: 32 }} />}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
