import { useState, useEffect } from 'react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { C, priorityColor, ticketStatusColor } from '../constants/colors'
import { Badge } from './ui/Badge'
import { Btn } from './ui/Btn'
import { Card } from './ui/Card'
import { Modal } from './ui/Modal'
import { EmptyState } from './ui/EmptyState'
import { api } from '../services/apiClient'
import type { Ticket } from '../types/domain'

export function TicketDetailModal({ ticket: t, onClose }: { ticket: Ticket; onClose: () => void }) {
  const [knowledge, setKnowledge] = useState<any>(null)
  const [prevTickets, setPrevTickets] = useState<any[]>([])
  const [escalationHistory, setEscalationHistory] = useState<any[]>([])
  const [matchingRule, setMatchingRule] = useState<any>(null)
  const [allUsers, setAllUsers] = useState<any[]>([])

  useEffect(() => {
    if (t.errorCode) {
      api.get('/knowledge').then(data => {
        const match = data.find((k: any) => k.errorCode === t.errorCode)
        setKnowledge(match)
      }).catch(() => {})
      // Filtré CÔTÉ SERVEUR (machine + code défaut) : ce chargement ramenait
      // TOUS les tickets de la société à chaque ouverture de fiche, pour n'en
      // garder qu'une poignée.
      const machineId = t.machine?.id ?? (t as any).machineId
      if (machineId) api.get(`/tickets?machineId=${encodeURIComponent(machineId)}&errorCode=${encodeURIComponent(t.errorCode)}`).then(data => {
        const matching = data.filter((tk: any) =>
          tk.id !== t.id &&
          tk.report
        ).sort((a: any, b: any) => new Date(b.resolvedAt || b.createdAt).getTime() - new Date(a.resolvedAt || a.createdAt).getTime())
        setPrevTickets(matching)
      }).catch(() => {})
    }
    // Charger l'historique d'escalade réel
    api.get(`/escalation/history/${t.id}`).then(data => setEscalationHistory(data || [])).catch(() => {})
    // Charger la règle d'escalade qui s'applique à cette machine
    api.get('/escalation/rules').then(rules => {
      const machine = t.machine
      if (!machine) return
      // Chercher la règle la plus spécifique : zone + brand + type
      let rule = rules.find((r: any) => r.zone === machine.zone && r.brand === machine.brand && r.machineType === machine.type)
      if (!rule) rule = rules.find((r: any) => r.zone === machine.zone && r.brand === machine.brand)
      if (!rule) rule = rules.find((r: any) => r.zone === machine.zone)
      if (!rule) rule = rules.find((r: any) => r.isDefault)
      setMatchingRule(rule)
    }).catch(() => {})
    api.get('/users').then(data => setAllUsers(data || [])).catch(() => {})
  }, [t.id, t.errorCode])

  const duration = t.resolvedAt ? Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000) : null
  const assignedAt = (t as any).assignedAt || (t.userId ? t.createdAt : null)
  const waitTime = assignedAt && t.resolvedAt ? Math.round((new Date(assignedAt).getTime() - new Date(t.createdAt).getTime()) / 60000) : null
  const repairTime = assignedAt && t.resolvedAt ? Math.round((new Date(t.resolvedAt).getTime() - new Date(assignedAt).getTime()) / 60000) : null

  // Construire la timeline du ticket
  const timeline: { time: Date; icon: string; label: string; color: string; detail?: string }[] = []

  timeline.push({ time: new Date(t.createdAt), icon: '🎫', label: 'Ticket créé automatiquement', color: C.am, detail: `${t.errorCode ? '#' + t.errorCode + ' — ' : ''}${t.description}` })

  // Escalade basée sur la vraie règle d'escalade
  const createdTime = new Date(t.createdAt).getTime()
  const assignedTime = t.assignedAt ? new Date(t.assignedAt).getTime() : Infinity

  if (matchingRule && matchingRule.levels) {
    const sortedLevels = [...matchingRule.levels].sort((a: any, b: any) => a.level - b.level)
    sortedLevels.forEach((level: any) => {
      const escTimeMs = createdTime + (level.delayMinutes * 60000)
      const now = Date.now()
      const shouldHaveTriggered = escTimeMs < assignedTime && escTimeMs < now

      // Chercher les notifications réelles pour ce niveau
      const sentNotifs = escalationHistory.filter((n: any) => n.levelId === level.id)

      // Assignees pour ce niveau (lookup via userId)
      const assignees = level.users?.map((lu: any) => {
        const user = allUsers.find(u => u.id === lu.userId)
        return user
      }).filter(Boolean) || []
      const assigneeNames = assignees.length > 0
        ? assignees.map((u: any) => `${u.name} (${u.role})`).join(', ')
        : 'Aucun destinataire configuré'

        // Déterminer si escalade déclenchée ou non
      const resolvedBeforeEscalation = t.resolvedAt && new Date(t.resolvedAt).getTime() < escTimeMs
      const assignedBeforeEscalation = t.assignedAt && assignedTime < escTimeMs

      // Canaux
      const channels = level.channels || []
      const channelDetail = channels.map((ch: string) => {
      const notif = sentNotifs.find((n: any) => n.channel === ch)
        if (notif) {
          return `✅ ${ch.toUpperCase()} envoyé à ${notif.user?.name || 'inconnu'} (${new Date(notif.sentAt).toLocaleTimeString()})`
        } else if (resolvedBeforeEscalation || assignedBeforeEscalation) {
          return `⏭️ ${ch.toUpperCase()} non déclenché`
        } else if (shouldHaveTriggered) {
          return `⚠️ ${ch.toUpperCase()} non confirmé`
        } else {
          return `⏳ ${ch.toUpperCase()} prévu`
        }
      }).join('\n')

      const status = sentNotifs.length > 0
        ? '✅ NOTIFIÉ'
        : resolvedBeforeEscalation
          ? '⏭️ NON DÉCLENCHÉ (résolu avant)'
          : assignedBeforeEscalation
            ? '⏭️ NON DÉCLENCHÉ (pris en charge avant)'
            : shouldHaveTriggered
              ? '⚠️ NON NOTIFIÉ (vérifier système notifications)'
              : '⏳ EN ATTENTE'

      timeline.push({
        time: new Date(escTimeMs),
        icon: level.level === 1 ? '📢' : level.level === 2 ? '⚠️' : level.level === 3 ? '🚨' : '🔴',
        label: `Niveau ${level.level} — ${level.name}`,
        color: level.level === 1 ? C.am : level.level === 2 ? '#f97316' : level.level === 3 ? C.rd : C.rd,
        detail: `⏱️ Après ${level.delayMinutes} min\n👥 Destinataires : ${assigneeNames}\n📡 Statut : ${status}\n${channelDetail}`
      })
    })
  } else {
    // Pas de règle trouvée
    timeline.push({
      time: new Date(createdTime),
      icon: '⚠️',
      label: 'Aucune règle d\'escalade configurée',
      color: C.am,
      detail: 'Aucune règle d\'escalade ne correspond à cette machine. Configurez une règle dans Admin → Règles d\'escalade.'
    })
  }

  if (t.assignedAt) {
    timeline.push({ time: new Date(t.assignedAt), icon: '👤', label: `Pris en charge par ${t.assignedTo?.name || 'Technicien'}`, color: C.cy, detail: `Temps d'attente : ${waitTime} min` })
  }

  if (t.resolvedAt) {
    timeline.push({ time: new Date(t.resolvedAt), icon: '✅', label: 'Déclaré résolu par le technicien', color: C.gn, detail: `Temps de réparation : ${repairTime} min` })
  }

  if (t.verificationStatus === 'PASSED') {
    timeline.push({ time: new Date(t.resolvedAt || t.createdAt), icon: '🔍', label: 'Vérification capteurs — PASSED', color: C.gn, detail: 'Les 4 capteurs confirment la réparation' })
  }
  if (t.verificationStatus === 'FAILED' || t.inconsistencyDetected) {
    timeline.push({ time: new Date(t.resolvedAt || t.createdAt), icon: '❌', label: 'Vérification capteurs — ÉCHOUÉE', color: C.rd, detail: 'Incohérence : capteurs contredisent le technicien' })
  }

  if (t.status === 'REOPENED' && (t as any).reopenedAt) {
    timeline.push({ time: new Date((t as any).reopenedAt), icon: '🔄', label: 'Ticket réouvert automatiquement', color: C.rd, detail: (t as any).reopenReason || 'Capteurs détectent toujours le problème' })
  }

  if (t.status === 'CLOSED') {
    timeline.push({ time: new Date(t.resolvedAt || t.createdAt), icon: '🔒', label: 'Ticket fermé', color: C.td, detail: 'Période d\'observation terminée sans récidive' })
  }

  timeline.sort((a, b) => a.time.getTime() - b.time.getTime())

  // Export PDF du ticket
  const exportTicketPDF = () => {
    const doc = new jsPDF()
    const now = new Date().toLocaleDateString('fr-FR')

    // Header
    doc.setFillColor(5, 10, 18)
    doc.rect(0, 0, 210, 40, 'F')
    doc.setFontSize(20)
    doc.setTextColor(0, 229, 255)
    doc.text('EXCUBIA', 14, 16)
    doc.setFontSize(10)
    doc.setTextColor(200, 168, 78)
    doc.text('Fiche détaillée d\'intervention', 14, 23)
    doc.setTextColor(150)
    doc.setFontSize(9)
    doc.text(`Généré le ${now}`, 14, 30)
    doc.text(`Ticket ID : ${t.id.substring(0, 8)}...`, 14, 36)
    doc.setTextColor(74, 94, 128)
    doc.text('CONFIDENTIEL — Powered by FIXTRONIX', 100, 36)

    let y = 48

    // Machine
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('1. Machine', 14, y)
    y += 5
    autoTable(doc, {
      startY: y,
      body: [
        ['Machine', t.machine?.name || '—'],
        ['Marque / Type', `${t.machine?.brand} • ${t.machine?.type}`],
        ['Zone / Ligne', `${t.machine?.zone} • Ligne ${t.machine?.line || '—'}`],
        ['Statut actuel', t.machine?.status || '—'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80] },
      bodyStyles: { fontSize: 9 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } },
      styles: { textColor: [200, 213, 225] },
      alternateRowStyles: { fillColor: [12, 19, 34] },
    })

    // Ticket
    y = (doc as any).lastAutoTable.finalY + 8
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('2. Détails du ticket', 14, y)
    y += 5
    autoTable(doc, {
      startY: y,
      body: [
        ['Code erreur', t.errorCode ? `#${t.errorCode}` : 'Aucun'],
        ['Description', t.description || '—'],
        ['Priorité', t.priority],
        ['Statut', t.status],
        ['Créé le', new Date(t.createdAt).toLocaleString()],
        ['Assigné à', t.assignedTo?.name || 'Non assigné'],
        ['Temps d\'attente', waitTime !== null ? `${waitTime} min` : 'N/A'],
        ['Temps de réparation', repairTime !== null ? `${repairTime} min` : 'N/A'],
        ['Durée totale', duration !== null ? `${duration} min` : 'En cours'],
        ['Résolu le', t.resolvedAt ? new Date(t.resolvedAt).toLocaleString() : 'Non résolu'],
      ],
      theme: 'grid',
      bodyStyles: { fontSize: 9 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } },
      styles: { textColor: [200, 213, 225] },
      alternateRowStyles: { fillColor: [12, 19, 34] },
    })

    // Rapport
    if (t.report) {
      y = (doc as any).lastAutoTable.finalY + 8
      doc.setFontSize(13)
      doc.setTextColor(16, 185, 129)
      doc.text('3. Rapport du technicien', 14, y)
      y += 6
      doc.setFontSize(10)
      doc.setTextColor(200, 213, 225)
      doc.text(t.report, 14, y, { maxWidth: 180 })
      y += Math.ceil(t.report.length / 80) * 6 + 4
    }

    // Vérification
    y += 4
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('4. Vérification capteurs', 14, y)
    y += 6
    doc.setFontSize(10)
    if (t.verificationStatus === 'PASSED') {
      doc.setTextColor(16, 185, 129)
      doc.text('PASSED — Les capteurs confirment la réparation', 14, y)
    } else if (t.verificationStatus === 'FAILED' || t.inconsistencyDetected) {
      doc.setTextColor(239, 68, 68)
      doc.text('ÉCHOUÉ — Incohérence détectée entre le rapport et les capteurs', 14, y)
    } else {
      doc.setTextColor(150)
      doc.text('En attente de vérification', 14, y)
    }

    // Timeline
    y += 10
    doc.setFontSize(13)
    doc.setTextColor(0, 229, 255)
    doc.text('5. Chronologie de l\'intervention', 14, y)
    y += 5
    autoTable(doc, {
      startY: y,
      head: [['Heure', 'Événement', 'Détail']],
      body: timeline.map(e => [e.time.toLocaleTimeString(), `${e.icon} ${e.label}`, e.detail || '']),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      styles: { textColor: [200, 213, 225] },
      alternateRowStyles: { fillColor: [12, 19, 34] },
    })

    // Knowledge
    if (knowledge) {
      doc.addPage()
      y = 15
      doc.setFontSize(13)
      doc.setTextColor(0, 229, 255)
      doc.text(`6. Fiche base de connaissances — #${t.errorCode}`, 14, y)
      y += 5
      autoTable(doc, {
        startY: y,
        body: [
          ['Titre', knowledge.title],
          ['Occurrences', String(knowledge.occurrences || 0)],
          ['Temps moyen', knowledge.avgRepairTime || '—'],
          ['Symptômes', (knowledge.symptoms || []).join(', ')],
          ['Causes', (knowledge.causes || []).join(', ')],
          ['Solutions', (knowledge.solutions || []).join(' | ')],
          ['Pièces', (knowledge.partsNeeded || []).join(', ')],
        ],
        theme: 'grid',
        bodyStyles: { fontSize: 9 },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
        styles: { textColor: [200, 213, 225] },
        alternateRowStyles: { fillColor: [12, 19, 34] },
      })

      // Interventions précédentes
      if (prevTickets.length > 0) {
        y = (doc as any).lastAutoTable.finalY + 10
        doc.setFontSize(13)
        doc.setTextColor(139, 92, 246)
        doc.text(`7. Interventions précédentes pour #${t.errorCode}`, 14, y)
        y += 5
        autoTable(doc, {
          startY: y,
          head: [['Date', 'Technicien', 'Rapport', 'Durée', 'Vérifié']],
          body: prevTickets.map((pt: any) => {
            const d = pt.resolvedAt ? `${Math.round((new Date(pt.resolvedAt).getTime() - new Date(pt.createdAt).getTime()) / 60000)} min` : '—'
            return [new Date(pt.createdAt).toLocaleDateString(), pt.assignedTo?.name || '—', (pt.report || '').substring(0, 50), d, pt.verificationStatus === 'PASSED' ? '✓' : '✗']
          }),
          theme: 'grid',
          headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
          bodyStyles: { fontSize: 8 },
          styles: { textColor: [200, 213, 225] },
          alternateRowStyles: { fillColor: [12, 19, 34] },
        })
      }
    }

    // Footer
    const totalPages = doc.getNumberOfPages()
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i)
      doc.setFontSize(8)
      doc.setTextColor(74, 94, 128)
      doc.text(`EXCUBIA — Fiche intervention confidentielle — Page ${i}/${totalPages}`, 14, 290)
      doc.text('Powered by FIXTRONIX — Industrial Repair Services', 110, 290)
    }

    doc.save(`excubia-ticket-${t.errorCode || t.id.substring(0, 8)}-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  // Imprimer
  const printTicket = () => {
    exportTicketPDF()
  }

  return (
    <Modal open={true} onClose={onClose} title={`🎫 Ticket — ${t.machine?.name}`} width={750}>
      {/* Actions en haut */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, justifyContent: 'flex-end' }}>
        <Btn onClick={exportTicketPDF} color={C.rd} variant="outline" size="sm">📄 Export PDF</Btn>
        <Btn onClick={printTicket} color={C.td} variant="outline" size="sm">🖨️ Imprimer</Btn>
        <Btn onClick={() => { navigator.clipboard.writeText(`Ticket ${t.errorCode ? '#' + t.errorCode : ''} — ${t.machine?.name}\n${t.description}\nStatut: ${t.status}\nTechnicien: ${t.assignedTo?.name || 'Non assigné'}\nRapport: ${t.report || 'Aucun'}`) }} color={C.td} variant="outline" size="sm">📋 Copier</Btn>
      </div>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, color: C.wh }}>{t.machine?.name}</div>
          <div style={{ color: C.td, fontSize: 12, marginTop: 4 }}>{t.machine?.brand} • {t.machine?.type} • 📍 {t.machine?.zone} • Ligne {t.machine?.line || '—'}</div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <Badge text={t.priority} color={priorityColor[t.priority] || C.td} />
          <Badge text={t.status} color={ticketStatusColor[t.status] || C.td} />
        </div>
      </div>

      {/* Info ticket — grille 4 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 16 }}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>CODE ERREUR</div>
          <div style={{ color: t.errorCode ? C.rd : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{t.errorCode ? `#${t.errorCode}` : '—'}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>TEMPS D'ATTENTE</div>
          <div style={{ color: waitTime !== null ? (waitTime > 10 ? C.am : C.gn) : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{waitTime !== null ? `${waitTime} min` : '—'}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>RÉPARATION</div>
          <div style={{ color: repairTime !== null ? (repairTime > 30 ? C.am : C.gn) : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{repairTime !== null ? `${repairTime} min` : '—'}</div>
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 10, textAlign: 'center' }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>DURÉE TOTALE</div>
          <div style={{ color: duration !== null ? (duration > 45 ? C.rd : C.gn) : C.td, fontSize: 16, fontWeight: 700, marginTop: 4 }}>{duration !== null ? `${duration} min` : 'En cours'}</div>
        </div>
      </div>

      {/* Info détaillée — grille 2 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 4 }}>ASSIGNÉ À</div>
          <div style={{ color: C.wh, fontSize: 14, fontWeight: 600 }}>{t.assignedTo?.name || 'Non assigné'}</div>
          {t.assignedTo && <div style={{ color: C.td, fontSize: 11 }}>{t.assignedTo.role} • {t.assignedTo.zone}</div>}
          {t.assignedAt && <div style={{ color: C.cy, fontSize: 10, marginTop: 4 }}>Pris en charge : {new Date(t.assignedAt).toLocaleString()}</div>}
        </div>
        <div style={{ background: C.s2, borderRadius: 8, padding: 12 }}>
          <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 4 }}>DATES</div>
          <div style={{ color: C.wh, fontSize: 11 }}>📅 Créé : {new Date(t.createdAt).toLocaleString()}</div>
          {t.resolvedAt && <div style={{ color: C.gn, fontSize: 11, marginTop: 2 }}>✅ Résolu : {new Date(t.resolvedAt).toLocaleString()}</div>}
          {(t as any).reopenedAt && <div style={{ color: C.rd, fontSize: 11, marginTop: 2 }}>🔄 Réouvert : {new Date((t as any).reopenedAt).toLocaleString()}</div>}
        </div>
      </div>

      {/* Description */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 14, marginBottom: 16 }}>
        <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 6 }}>DESCRIPTION DE LA PANNE</div>
        <div style={{ color: C.wh, fontSize: 13 }}>{t.description || 'Aucune description'}</div>
      </div>
      {/* Snapshot capteurs avant la panne */}
      {(t as any).sensorSnapshot && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ color: C.cy, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📡 DONNÉES CAPTEURS — 30s avant la panne</div>

          {/* Résumé pics */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 12 }}>
            <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${(t as any).sensorSnapshot.peakValues?.current > 10 ? C.rd : C.gn}` }}>
              <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>⚡ COURANT PIC</div>
              <div style={{ color: (t as any).sensorSnapshot.peakValues?.current > 10 ? C.rd : C.gn, fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                {((t as any).sensorSnapshot.peakValues?.current || 0).toFixed(1)}A
              </div>
              <div style={{ color: C.td, fontSize: 9, marginTop: 2 }}>Normal: {(t as any).sensorSnapshot.reference?.current || 3.5}A</div>
              {(t as any).sensorSnapshot.peakValues?.current > 0 && (
                <div style={{ color: (t as any).sensorSnapshot.peakValues.current > (t as any).sensorSnapshot.reference?.current * 1.5 ? C.rd : C.am, fontSize: 10, fontWeight: 600, marginTop: 2 }}>
                  +{Math.round(((t as any).sensorSnapshot.peakValues.current / ((t as any).sensorSnapshot.reference?.current || 3.5) - 1) * 100)}%
                </div>
              )}
            </div>
            <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${(t as any).sensorSnapshot.peakValues?.vibration > 0.5 ? C.rd : C.gn}` }}>
              <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>📳 VIBRATION PIC</div>
              <div style={{ color: (t as any).sensorSnapshot.peakValues?.vibration > 0.5 ? C.rd : C.gn, fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                {((t as any).sensorSnapshot.peakValues?.vibration || 0).toFixed(2)}
              </div>
              <div style={{ color: C.td, fontSize: 9, marginTop: 2 }}>Normal: {(t as any).sensorSnapshot.reference?.vibration || 0.12}</div>
              {(t as any).sensorSnapshot.peakValues?.vibration > 0 && (
                <div style={{ color: (t as any).sensorSnapshot.peakValues.vibration > (t as any).sensorSnapshot.reference?.vibration * 3 ? C.rd : C.am, fontSize: 10, fontWeight: 600, marginTop: 2 }}>
                  +{Math.round(((t as any).sensorSnapshot.peakValues.vibration / ((t as any).sensorSnapshot.reference?.vibration || 0.12) - 1) * 100)}%
                </div>
              )}
            </div>
            <div style={{ background: C.s2, borderRadius: 8, padding: 12, textAlign: 'center', borderTop: `2px solid ${C.am}` }}>
              <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>🚦 TRIGGER</div>
              <div style={{ color: C.am, fontSize: 14, fontWeight: 700, marginTop: 4 }}>{(t as any).sensorSnapshot.triggerType || '—'}</div>
              <div style={{ color: C.td, fontSize: 9, marginTop: 2 }}>{new Date((t as any).sensorSnapshot.triggerTime).toLocaleTimeString()}</div>
            </div>
          </div>

          {/* Graphique timeline capteurs */}
          {(t as any).sensorSnapshot.timeline && (t as any).sensorSnapshot.timeline.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {/* Courbe courant */}
              <Card>
                <div style={{ color: C.wh, fontSize: 12, fontWeight: 600, marginBottom: 8 }}>⚡ Courant avant la panne</div>
                <ResponsiveContainer width="100%" height={150}>
                  <LineChart data={(t as any).sensorSnapshot.timeline.filter((e: any) => e.type === 'CURRENT').map((e: any) => ({
                    time: new Date(e.time).toLocaleTimeString().slice(0, 8),
                    value: e.data?.rms || 0,
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="time" tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                    <YAxis tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                    <Line type="monotone" dataKey="value" stroke={C.cy} strokeWidth={2} dot={{ fill: C.cy, r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </Card>

              {/* Courbe vibration */}
              <Card>
                <div style={{ color: C.wh, fontSize: 12, fontWeight: 600, marginBottom: 8 }}>📳 Vibration avant la panne</div>
                <ResponsiveContainer width="100%" height={150}>
                  <LineChart data={(t as any).sensorSnapshot.timeline.filter((e: any) => e.type === 'VIBRATION').map((e: any) => ({
                    time: new Date(e.time).toLocaleTimeString().slice(0, 8),
                    value: e.data?.anomaly_score || 0,
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="time" tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} />
                    <YAxis tick={{ fill: C.td, fontSize: 8 }} stroke={C.b} domain={[0, 1]} />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 11 }} />
                    <Line type="monotone" dataKey="value" stroke="#f97316" strokeWidth={2} dot={{ fill: '#f97316', r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* Chronologie de l'intervention */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ color: C.cy, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📜 CHRONOLOGIE DE L'INTERVENTION</div>
        <div style={{ position: 'relative', paddingLeft: 24 }}>
          <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, width: 2, background: C.b }} />
          {timeline.map((e, i) => (
            <div key={i} style={{ position: 'relative', marginBottom: 8 }}>
              <div style={{ position: 'absolute', left: -20, top: 6, width: 8, height: 8, borderRadius: '50%', background: e.color }} />
              <div style={{ background: C.s2, borderRadius: 6, padding: '8px 12px', borderLeft: `2px solid ${e.color}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{e.icon} {e.label}</span>
                  <span style={{ color: C.td, fontSize: 10 }}>{e.time.toLocaleTimeString()}</span>
                </div>
                {e.detail && (
                  <div style={{ marginTop: 6 }}>
                    {e.detail.split('\n').map((line: string, j: number) => (
                      <div key={j} style={{ color: line.startsWith('📞') ? C.rd : line.startsWith('📧') ? C.am : line.startsWith('📲') ? '#f97316' : line.startsWith('📱') ? C.cy : C.td, fontSize: 11, marginTop: 2, paddingLeft: 4 }}>
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Canaux d'alerte utilisés */}
      <div style={{ background: C.s2, borderRadius: 8, padding: 14, marginBottom: 16 }}>
        <div style={{ color: C.td, fontSize: 9, fontWeight: 600, marginBottom: 8 }}>📡 CANAUX D'ALERTE</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Badge text="📱 Push notification" color={C.gn} />
          <Badge text="🔔 Dashboard temps réel" color={C.gn} />
          <Badge text="📧 Email (prévu)" color={C.td} />
          <Badge text="📲 SMS (prévu)" color={C.td} />
          <Badge text="📞 Appel (prévu)" color={C.td} />
        </div>
      </div>

      {/* Rapport du technicien — Détaillé */}
      <div style={{ background: t.report ? C.gn + '08' : C.s2, border: `1px solid ${t.report ? C.gn + '20' : C.b}`, borderRadius: 8, padding: 16, marginBottom: 16 }}>
        <div style={{ color: t.report ? C.gn : C.td, fontSize: 11, fontWeight: 600, marginBottom: 10 }}>📝 RAPPORT D'INTERVENTION</div>

        {t.report ? (
          <div>
            {/* Technicien */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '10px 12px', background: C.s2, borderRadius: 8 }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: C.cy + '20', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.cy, fontWeight: 700, fontSize: 14 }}>
                {t.assignedTo?.name?.charAt(0) || '?'}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.assignedTo?.name || 'Technicien'}</div>
                <div style={{ color: C.td, fontSize: 10 }}>{t.assignedTo?.role || ''} • {t.assignedTo?.zone || ''}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {t.resolvedAt && <div style={{ color: C.gn, fontSize: 10 }}>Résolu le {new Date(t.resolvedAt).toLocaleDateString()}</div>}
                {t.resolvedAt && <div style={{ color: C.td, fontSize: 10 }}>à {new Date(t.resolvedAt).toLocaleTimeString()}</div>}
              </div>
            </div>

            {/* Action effectuée */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ color: C.cy, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>ACTION EFFECTUÉE</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {t.report.split(' — ')[0] && (
                  <span style={{ background: C.cy + '15', color: C.cy, padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 600, border: `1px solid ${C.cy}25` }}>
                    {t.report.split(' — ')[0]}
                  </span>
                )}
              </div>
            </div>

            {/* Détails du rapport */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ color: C.td, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>DÉTAILS</div>
              <div style={{ color: C.wh, fontSize: 13, lineHeight: 1.6, padding: '8px 12px', background: C.s2, borderRadius: 6 }}>
                {t.report.split(' — ').slice(1).join(' — ') || t.report}
              </div>
            </div>

            {/* Métriques de l'intervention */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 10 }}>
              <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
                <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>TEMPS D'ATTENTE</div>
                <div style={{ color: waitTime !== null ? (waitTime > 10 ? C.am : C.gn) : C.td, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                  {waitTime !== null ? `${waitTime} min` : '—'}
                </div>
                <div style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Création → Prise en charge</div>
              </div>
              <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
                <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>RÉPARATION</div>
                <div style={{ color: repairTime !== null ? (repairTime > 30 ? C.am : C.gn) : C.td, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                  {repairTime !== null ? `${repairTime} min` : '—'}
                </div>
                <div style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Prise en charge → Résolu</div>
              </div>
              <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
                <div style={{ color: C.td, fontSize: 9, fontWeight: 600 }}>TOTAL</div>
                <div style={{ color: duration !== null ? (duration > 45 ? C.rd : C.gn) : C.td, fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                  {duration !== null ? `${duration} min` : '—'}
                </div>
                <div style={{ color: C.td, fontSize: 8, marginTop: 2 }}>Création → Résolu</div>
              </div>
            </div>

            {/* Comparaison avec la moyenne */}
            {knowledge?.avgRepairTime && (
              <div style={{ background: C.s2, borderRadius: 6, padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ color: C.td, fontSize: 10, fontWeight: 600 }}>COMPARAISON AVEC LA MOYENNE</div>
                  <div style={{ color: C.td, fontSize: 10, marginTop: 2 }}>Temps moyen pour erreur #{t.errorCode} : {knowledge.avgRepairTime}</div>
                </div>
                {duration !== null && (
                  <div style={{ textAlign: 'right' }}>
                    {(() => {
                      const avg = parseInt(knowledge.avgRepairTime)
                      if (isNaN(avg)) return null
                      const diff = duration - avg
                      const pct = Math.round((diff / avg) * 100)
                      return (
                        <div style={{ color: diff <= 0 ? C.gn : diff < 10 ? C.am : C.rd, fontSize: 14, fontWeight: 700 }}>
                          {diff <= 0 ? `${Math.abs(pct)}% plus rapide ⚡` : `${pct}% plus lent ⚠️`}
                        </div>
                      )
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* Photos (structure prête — MinIO) */}
            <div style={{ marginTop: 12 }}>
              <div style={{ color: C.am, fontSize: 10, fontWeight: 600, marginBottom: 6 }}>📸 PHOTOS DE L'INTERVENTION</div>
              {(t as any).reportImages && (t as any).reportImages.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                  {(t as any).reportImages.map((photo: string, i: number) => (
                    <img key={i} src={photo} alt={`Photo ${i + 1}`} onClick={() => window.open(photo, '_blank')} style={{ width: 150, height: 100, objectFit: 'cover', borderRadius: 8, border: `1px solid ${C.b}`, cursor: 'pointer', transition: 'transform 0.2s' }} onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.05)')} onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')} title="Cliquer pour agrandir" />
                  ))}
                </div>
              ) : (
                <div style={{ color: C.td, fontSize: 11, padding: '8px 12px', background: C.s2, borderRadius: 6, fontStyle: 'italic' }}>
                  📷 Aucune photo jointe — En attente configuration MinIO
                </div>
              )}
            </div>

            {/* Audio (structure prête) */}
            <div style={{ marginTop: 10 }}>
              <div style={{ color: C.pu, fontSize: 10, fontWeight: 600, marginBottom: 6 }}>🎙️ MESSAGE VOCAL</div>
              {(t as any).reportAudio ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: C.s2, padding: 10, borderRadius: 6 }}>
                  <span style={{ fontSize: 20 }}>🎙️</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: C.wh, fontSize: 12 }}>Enregistré par {t.assignedTo?.name}</div>
                  </div>
                  <audio controls src={(t as any).reportAudio} style={{ height: 28 }} />
                </div>
              ) : (
                <div style={{ color: C.td, fontSize: 11, padding: '8px 12px', background: C.s2, borderRadius: 6, fontStyle: 'italic' }}>
                  🎙️ Aucun message vocal — En attente module audio
                </div>
              )}
            </div>

            {/* Captures caméra automatiques */}
            <div style={{ marginTop: 10 }}>
              <div style={{ color: C.cy, fontSize: 10, fontWeight: 600, marginBottom: 6 }}>📷 CAPTURES CAMÉRA AUTOMATIQUES</div>
              {(t as any).cameraCaptures && (t as any).cameraCaptures.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
                  {(t as any).cameraCaptures.map((cap: any, i: number) => (
                    <div key={i} style={{ flexShrink: 0 }}>
                      <img src={cap.url} alt={cap.type} style={{ width: 180, height: 100, objectFit: 'cover', borderRadius: 8, border: `1px solid ${C.b}` }} />
                      <div style={{ color: C.td, fontSize: 9, marginTop: 4, textAlign: 'center' }}>{cap.type} • {cap.time}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: C.td, fontSize: 11, padding: '8px 12px', background: C.s2, borderRadius: 6, fontStyle: 'italic' }}>
                  📷 Aucune capture — En attente caméras live
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: 20 }}>
            <div style={{ fontSize: 30, opacity: 0.3 }}>📝</div>
            <div style={{ color: C.td, fontSize: 13, marginTop: 8 }}>Aucun rapport — Intervention en cours ou non documentée</div>
          </div>
        )}
      </div>

      {/* Vérification capteurs */}
      {t.verificationStatus && (
        <div style={{ background: t.verificationStatus === 'PASSED' ? C.gn + '10' : C.rd + '10', border: `1px solid ${t.verificationStatus === 'PASSED' ? C.gn : C.rd}25`, borderRadius: 8, padding: 14, marginBottom: 16 }}>
          <div style={{ color: t.verificationStatus === 'PASSED' ? C.gn : C.rd, fontSize: 13, fontWeight: 700 }}>
            {t.verificationStatus === 'PASSED' ? '✅ VÉRIFICATION CAPTEURS — PASSED' : '❌ VÉRIFICATION CAPTEURS — ÉCHOUÉE'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 10 }}>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>⚡</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Courant ✓</div>
            </div>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>📳</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Vibration ✓</div>
            </div>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>🚦</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Tour ✓</div>
            </div>
            <div style={{ background: C.s2, borderRadius: 6, padding: 8, textAlign: 'center' }}>
              <div style={{ fontSize: 16 }}>📷</div>
              <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginTop: 2 }}>Vision ✓</div>
            </div>
          </div>
          {t.inconsistencyDetected && (
            <div style={{ color: C.rd, fontSize: 12, marginTop: 10, padding: 8, background: C.rd + '10', borderRadius: 6 }}>
              ⚠️ INCOHÉRENCE : le technicien déclare résolu mais les capteurs indiquent que le problème persiste
            </div>
          )}
        </div>
      )}

      {/* Knowledge base */}
      {knowledge && (
        <div style={{ background: C.gn + '08', border: `1px solid ${C.gn}20`, borderRadius: 8, padding: 14, marginBottom: 16 }}>
          <div style={{ color: C.gn, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📚 FICHE BASE DE CONNAISSANCES — #{t.errorCode}</div>
          <div style={{ color: C.wh, fontSize: 14, fontWeight: 600, marginBottom: 8 }}>{knowledge.title}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {knowledge.symptoms?.length > 0 && (
              <div>
                <div style={{ color: C.am, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>🔍 SYMPTÔMES</div>
                {knowledge.symptoms.map((s: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>• {s}</div>)}
              </div>
            )}
            {knowledge.causes?.length > 0 && (
              <div>
                <div style={{ color: '#f97316', fontSize: 10, fontWeight: 600, marginBottom: 4 }}>⚠️ CAUSES</div>
                {knowledge.causes.map((c: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>• {c}</div>)}
              </div>
            )}
            {knowledge.solutions?.length > 0 && (
              <div>
                <div style={{ color: C.gn, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>✅ SOLUTIONS</div>
                {knowledge.solutions.map((s: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>{i + 1}. {s}</div>)}
              </div>
            )}
            {knowledge.partsNeeded?.length > 0 && (
              <div>
                <div style={{ color: C.cy, fontSize: 10, fontWeight: 600, marginBottom: 4 }}>🔧 PIÈCES</div>
                {knowledge.partsNeeded.map((p: string, i: number) => <div key={i} style={{ color: C.t, fontSize: 11, marginLeft: 8 }}>• {p}</div>)}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Badge text={`${knowledge.occurrences || 0} occurrences`} color={C.pu} />
            {knowledge.avgRepairTime && <Badge text={`⏱️ ${knowledge.avgRepairTime}`} color={C.cy} />}
          </div>
        </div>
      )}

      {/* Interventions précédentes */}
      {prevTickets.length > 0 && (
        <div>
          <div style={{ color: C.pu, fontSize: 12, fontWeight: 600, marginBottom: 10 }}>📋 INTERVENTIONS PRÉCÉDENTES POUR #{t.errorCode} ({prevTickets.length})</div>
          {prevTickets.map((pt: any) => {
            const ptDur = pt.resolvedAt ? Math.round((new Date(pt.resolvedAt).getTime() - new Date(pt.createdAt).getTime()) / 60000) : null
            return (
              <div key={pt.id} style={{ background: C.s2, borderRadius: 8, padding: 12, marginBottom: 8, borderLeft: `3px solid ${pt.verificationStatus === 'PASSED' ? C.gn : C.am}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ color: C.wh, fontSize: 12, fontWeight: 600 }}>{pt.assignedTo?.name || 'Technicien'}</span>
                    {pt.verificationStatus === 'PASSED' && <Badge text="VÉRIFIÉ ✓" color={C.gn} />}
                    {pt.inconsistencyDetected && <Badge text="⚠️ INCOHÉRENCE" color={C.rd} />}
                  </div>
                  <span style={{ color: C.td, fontSize: 10 }}>{new Date(pt.createdAt).toLocaleDateString()} • {ptDur ? `${ptDur} min` : '—'}</span>
                </div>
                <div style={{ color: C.t, fontSize: 12 }}>📝 {pt.report}</div>

                {/* Photos */}
                {pt.reportImages && pt.reportImages.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    {pt.reportImages.map((p: string, j: number) => (
                      <img key={j} src={p} alt="" onClick={() => window.open(p, '_blank')} style={{ width: 80, height: 60, objectFit: 'cover', borderRadius: 6, cursor: 'pointer', border: `1px solid ${C.b}` }} title="Cliquer pour agrandir" />
                    ))}
                  </div>
                )}

                {/* Audio */}
                {pt.reportAudio && (
                  <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, background: C.s1, padding: 10, borderRadius: 6 }}>
                    <span style={{ fontSize: 18 }}>🎙️</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ color: C.wh, fontSize: 11, fontWeight: 600 }}>Vocal de {pt.assignedTo?.name || 'technicien'}</div>
                    </div>
                    <audio controls src={pt.reportAudio} style={{ height: 28 }} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
// ============================================
// SYSTEM HEALTH (FIXTRONIX ONLY)
// ============================================
