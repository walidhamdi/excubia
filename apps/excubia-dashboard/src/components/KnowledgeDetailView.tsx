import { useState } from 'react'
import { C, priorityColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { api } from '../services/apiClient'
import { useConfirmPassword } from '../contexts/PasswordConfirmContext'
import type { KnowledgeEntry } from '../types/domain'

export function KnowledgeDetailView({ kb, detail, onAddSolution, onRemoveSolution, onDelete, onRefresh }: {
  kb: KnowledgeEntry; detail: any;
  onAddSolution: (s: string) => void; onRemoveSolution: (i: number) => void;
  onDelete: () => void; onRefresh: () => void;
}) {
  const [newSolution, setNewSolution] = useState('')
  const [expandedIntervention, setExpandedIntervention] = useState<string | null>(null)

  if (!detail) return <div style={{ padding: 20, color: C.td }}>Chargement...</div>

  const interventions = detail.interventions || []
  const summary = detail.actionSummary || []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.am}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>OCCURRENCES</div>
          <div style={{ color: C.am, fontSize: 24, fontWeight: 700 }}>{kb.occurrences}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.gn}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>INTERVENTIONS</div>
          <div style={{ color: C.gn, fontSize: 24, fontWeight: 700 }}>{interventions.length}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.cy}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>TEMPS MOYEN</div>
          <div style={{ color: C.cy, fontSize: 24, fontWeight: 700 }}>{kb.avgRepairTime || '—'}{kb.avgRepairTime && <span style={{ fontSize: 12 }}> min</span>}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.pu}` }}>
          <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>MACHINE</div>
          <div style={{ color: C.pu, fontSize: 13, fontWeight: 600, marginTop: 4 }}>{kb.brand || '—'}</div>
          <div style={{ color: C.td, fontSize: 10 }}>{kb.machineType || ''}</div>
        </div>
      </div>

      {/* Symptômes / Causes */}
      {(kb.symptoms?.length > 0 || kb.causes?.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {kb.symptoms?.length > 0 && (
            <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
              <div style={{ color: C.am, fontSize: 11, fontWeight: 600, marginBottom: 6 }}>🔍 SYMPTÔMES</div>
              {kb.symptoms.map((s, i) => <div key={i} style={{ color: C.t, fontSize: 12, marginBottom: 2 }}>• {s}</div>)}
            </div>
          )}
          {kb.causes?.length > 0 && (
            <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
              <div style={{ color: '#f97316', fontSize: 11, fontWeight: 600, marginBottom: 6 }}>⚠️ CAUSES</div>
              {kb.causes.map((c, i) => <div key={i} style={{ color: C.t, fontSize: 12, marginBottom: 2 }}>• {c}</div>)}
            </div>
          )}
        </div>
      )}

      {/* Solutions validées + ajout */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ color: C.gn, fontSize: 12, fontWeight: 700 }}>✅ SOLUTIONS VALIDÉES ({kb.solutions?.length || 0})</div>
        </div>
        {kb.solutions?.map((s, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: C.s3, borderRadius: 6, marginBottom: 4 }}>
            <span style={{ color: C.t, fontSize: 12 }}>{i + 1}. {s}</span>
            <button onClick={() => onRemoveSolution(i)} style={{ background: 'none', border: 'none', color: C.rd, cursor: 'pointer', fontSize: 14 }}>🗑️</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
          <input
            value={newSolution}
            onChange={e => setNewSolution(e.target.value)}
            placeholder="Nouvelle solution à valider..."
            style={{ flex: 1, padding: '6px 10px', background: C.s3, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 12 }}
          />
          <Btn onClick={() => { onAddSolution(newSolution); setNewSolution('') }} color={C.gn} disabled={!newSolution.trim()}>+ Ajouter</Btn>
        </div>
      </div>

      {/* Stats par action */}
      {summary.length > 0 && (
        <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
          <div style={{ color: C.cy, fontSize: 12, fontWeight: 700, marginBottom: 10 }}>📊 RÉPARTITION PAR ACTION</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {summary.map((a: any, i: number) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: C.s3, borderRadius: 6 }}>
                <span style={{ color: C.t, fontSize: 12, fontWeight: 600 }}>{a.action}</span>
                <span style={{ color: C.td, fontSize: 11 }}>{a.count}× • avg {a.avgDuration || '—'}min</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Historique interventions */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
        <div style={{ color: C.pu, fontSize: 12, fontWeight: 700, marginBottom: 10 }}>📋 HISTORIQUE DES INTERVENTIONS ({interventions.length})</div>
        {interventions.length === 0 && <div style={{ color: C.td, fontSize: 12, textAlign: 'center', padding: 20 }}>Aucune intervention enregistrée</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 400, overflowY: 'auto' }}>
          {interventions.map((t: any) => {
            const expanded = expandedIntervention === t.id
            const dur = t.resolvedAt && t.createdAt ? Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000) : null
            return (
              <div key={t.id} style={{ background: C.s3, borderRadius: 6, padding: 10, borderLeft: `3px solid ${t.verificationStatus === 'PASSED' ? C.gn : C.am}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }} onClick={() => setExpandedIntervention(expanded ? null : t.id)}>
                  <div>
                    <div style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>
                      🗓️ {new Date(t.createdAt).toLocaleDateString('fr-FR')} {new Date(t.createdAt).toLocaleTimeString('fr-FR').slice(0, 5)}
                      {t.assignedTo && <span style={{ color: C.cy }}> • {t.assignedTo.name}</span>}
                      {dur && <span style={{ color: C.td }}> • {dur} min</span>}
                    </div>
                    <div style={{ color: C.t, fontSize: 11, marginTop: 2 }}>
                      🏭 {t.machine?.name} • {(t.resolutionAction || 'Autre')}
                      {t.report && <span style={{ color: C.td }}> — {t.report.substring(0, 60)}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                      {t.reportImages?.length > 0 && <Badge text={`📸 ${t.reportImages.length}`} color={C.am} />}
                      {t.reportAudio && <Badge text="🎙️ vocal" color={C.pu} />}
                      {t.sensorSnapshot && <Badge text="📊 snapshot" color={C.cy} />}
                      {t.verificationStatus === 'PASSED' && <Badge text="✓ VÉRIFIÉ" color={C.gn} />}
                    </div>
                  </div>
                  <div style={{ color: C.td, fontSize: 14 }}>{expanded ? '▲' : '▼'}</div>
                </div>
                {expanded && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.b}` }}>
                    {t.report && <div style={{ color: C.t, fontSize: 12, marginBottom: 8 }}>📝 <strong>Rapport :</strong> {t.report}</div>}
                    {t.reportImages?.length > 0 && (
                      <div style={{ marginBottom: 8 }}>
                        <div style={{ color: C.am, fontSize: 11, fontWeight: 600, marginBottom: 4 }}>📸 PHOTOS ({t.reportImages.length})</div>
                        <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
                          {t.reportImages.map((p: string, i: number) => (
                            <img key={i} src={p} alt="" style={{ width: 100, height: 70, objectFit: 'cover', borderRadius: 4, cursor: 'pointer' }} onClick={() => window.open(p, '_blank')} />
                          ))}
                        </div>
                      </div>
                    )}
                    {t.reportAudio && (
                      <div style={{ marginBottom: 8 }}>
                        <div style={{ color: C.pu, fontSize: 11, fontWeight: 600, marginBottom: 4 }}>🎙️ VOCAL</div>
                        <audio controls src={t.reportAudio} style={{ width: '100%', height: 28 }} />
                      </div>
                    )}
                    {t.sensorSnapshot && (
                      <div style={{ color: C.cy, fontSize: 11 }}>
                        📊 <strong>Snapshot :</strong> {JSON.stringify(t.sensorSnapshot).substring(0, 200)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', marginTop: 10 }}>
        <Btn onClick={onDelete} color={C.rd} variant="outline">🗑️ Supprimer la fiche</Btn>
        <Btn onClick={onRefresh} color={C.cy} variant="outline">🔄 Rafraîchir</Btn>
      </div>
    </div>
  )
}

// ============================================
// TIMELINE PAGE
// ============================================
