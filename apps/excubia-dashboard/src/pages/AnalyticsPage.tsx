import { useState, useEffect } from 'react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { C, priorityColor, statusColor, statusLabel, ticketStatusColor } from '../constants/colors'
import { Badge } from '../components/ui/Badge'
import { Btn } from '../components/ui/Btn'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SectionHeader } from '../components/ui/SectionHeader'
import { Select } from '../components/ui/Select'
import { StatCard } from '../components/ui/StatCard'
import { api } from '../services/apiClient'
import type { Machine, User } from '../types/domain'
import { displayState } from '../types/domain'

/**
 * Analytics, scopée société.
 *
 * `machines` et `users` arrivent déjà filtrés par le sélecteur (App les charge
 * avec `withCompany`), donc les listes déroulantes Zone / Machine / Technicien
 * le sont aussi. Restait la requête KPI, qui agrégeait toutes les usines —
 * y compris sur une société sans aucune machine.
 *
 * Les exports PDF et Excel se construisent à partir de `kpis` et de `machines` :
 * scoper la source suffit à scoper ce qui en sort.
 */
export function AnalyticsPage({ machines, users, selectedCompanyId, companyName }: {
  machines: Machine[]
  users: User[]
  selectedCompanyId: string
  companyName: string | null
}) {
  const [kpis, setKpis] = useState<any>(null)
  const [filters, setFilters] = useState({ from: '', to: '', zone: 'ALL', machineId: 'ALL', userId: 'ALL', priority: 'ALL', period: 'month' })

  const zones = [...new Set(machines.map(m => m.zone).filter(Boolean))].sort()

  const loadKpis = async () => {
    const params = new URLSearchParams()
    if (filters.period === 'today') {
      params.set('from', new Date().toISOString().split('T')[0])
    } else if (filters.period === 'week') {
      const d = new Date(); d.setDate(d.getDate() - 7); params.set('from', d.toISOString().split('T')[0])
    } else if (filters.period === 'month') {
      const d = new Date(); d.setMonth(d.getMonth() - 1); params.set('from', d.toISOString().split('T')[0])
    } else if (filters.period === 'quarter') {
      const d = new Date(); d.setMonth(d.getMonth() - 3); params.set('from', d.toISOString().split('T')[0])
    } else if (filters.from) {
      params.set('from', filters.from)
    }
    if (filters.to) params.set('to', filters.to)
    if (filters.zone !== 'ALL') params.set('zone', filters.zone)
    if (filters.machineId !== 'ALL') params.set('machineId', filters.machineId)
    if (filters.userId !== 'ALL') params.set('userId', filters.userId)
    if (filters.priority !== 'ALL') params.set('priority', filters.priority)
    // Le sélecteur de société, comme pour Machines, Zones et Tickets.
    if (selectedCompanyId) params.set('companyId', selectedCompanyId)

    try {
      const data = await api.get(`/analytics/kpis?${params.toString()}`)
      setKpis(data)
    } catch (e) { console.error(e) }
  }

  useEffect(() => { loadKpis() }, [filters, selectedCompanyId])

  const exportPDF = () => {
    if (!kpis) return
    const doc = new jsPDF()
    const now = new Date().toLocaleDateString('fr-FR')
    const periodLabel = filters.period === 'today' ? "Aujourd'hui" : filters.period === 'week' ? 'Derniers 7 jours' : filters.period === 'month' ? 'Derniers 30 jours' : filters.period === 'quarter' ? 'Derniers 90 jours' : 'Toute la période'
    let y = 15

    // === PAGE 1 : HEADER + KPIs ===
    doc.setFillColor(5, 10, 18)
    doc.rect(0, 0, 210, 45, 'F')
    doc.setFontSize(24)
    doc.setTextColor(0, 229, 255)
    doc.text('EXCUBIA', 14, 18)
    doc.setFontSize(10)
    doc.setTextColor(200, 168, 78)
    doc.text('Factory AI Supervisor — Rapport complet', 14, 25)
    doc.setTextColor(150)
    doc.setFontSize(9)
    doc.text(`Généré le ${now} à ${new Date().toLocaleTimeString()}`, 14, 32)
    doc.text(`Période : ${periodLabel}`, 14, 38)
    // Un rapport exporté circule hors de l'application : sans le nom de la
    // société il devient impossible de savoir ce qu'il couvre.
    doc.text(`Société : ${companyName ?? 'Toutes les sociétés'}`, 100, 25)
    if (filters.zone !== 'ALL') doc.text(`Zone : ${filters.zone}`, 100, 38)
    if (filters.machineId !== 'ALL') doc.text(`Machine : ${machines.find(m => m.id === filters.machineId)?.name || ''}`, 100, 32)
    doc.setTextColor(74, 94, 128)
    doc.text('Powered by FIXTRONIX — Industrial Repair Services', 14, 43)

    y = 52

    // KPIs principaux
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('1. Indicateurs clés de performance (KPIs)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Indicateur', 'Valeur', 'Objectif', 'Statut']],
      body: [
        ['Temps arrêt total', formatMinutes(kpis.summary.totalDowntimeMinutes), '< 8h/mois', kpis.summary.totalDowntimeMinutes < 480 ? '✓ OK' : '✗ Dépassé'],
        ['MTTR moyen', `${kpis.summary.mttr} min`, '< 30 min', kpis.summary.mttr < 30 ? '✓ OK' : '✗ À améliorer'],
        ['MTBF moyen', `${kpis.summary.mtbf} jours`, '> 3 jours', kpis.summary.mtbf > 3 ? '✓ OK' : '✗ Trop fréquent'],
        ['Alertes totales', String(kpis.summary.totalAlerts), '—', '—'],
        ['Tickets créés', String(kpis.summary.totalTickets), '—', '—'],
        ['Tickets ouverts', String(kpis.summary.openTickets), '0', kpis.summary.openTickets === 0 ? '✓ OK' : '✗ En attente'],
        ['Tickets résolus', String(kpis.summary.resolvedTickets), '—', '—'],
        ['Incohérences détectées', String(kpis.summary.inconsistencies), '0', kpis.summary.inconsistencies === 0 ? '✓ OK' : '✗ À investiguer'],
        ['Taux de résolution', `${kpis.summary.totalTickets > 0 ? Math.round((kpis.summary.resolvedTickets / kpis.summary.totalTickets) * 100) : 0}%`, '> 95%', '—'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === Alertes par jour ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('2. Alertes par jour', 14, y)
    y += 5

    if (kpis.alertsByDay.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Nombre d\'alertes', 'Tendance']],
        body: kpis.alertsByDay.map((a: any, i: number) => {
          const prev = i > 0 ? kpis.alertsByDay[i - 1].count : a.count
          const trend = a.count > prev ? '↑ Hausse' : a.count < prev ? '↓ Baisse' : '→ Stable'
          return [a.day, String(a.count), trend]
        }),
        theme: 'grid',
        headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
        bodyStyles: { fontSize: 8 },
        alternateRowStyles: { fillColor: [12, 19, 34] },
        styles: { textColor: [200, 213, 225] },
      })
    }

    // === PAGE 2 : MACHINES ===
    doc.addPage()
    y = 15
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('3. Performance par machine (détaillé)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Machine', 'Zone', 'Marque', 'Alertes', 'Arrêt total', 'MTTR', 'Statut', 'Score']],
      body: kpis.machineStats.map((m: any) => {
        const score = m.totalAlerts === 0 ? 'A+' : m.mttr < 15 ? 'A' : m.mttr < 30 ? 'B' : m.mttr < 45 ? 'C' : 'D'
        return [m.machineName, m.zone, m.brand, String(m.totalAlerts), formatMinutes(m.totalDowntime), `${m.mttr} min`, m.status, score]
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === DOWNTIME PAR JOUR ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('4. Temps d\'arrêt par jour (minutes)', 14, y)
    y += 5

    if (kpis.downtimeByDay.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Durée arrêt (min)', 'Coût estimé (DT)']],
        body: kpis.downtimeByDay.map((d: any) => [d.day, `${d.minutes} min`, `${Math.round(d.minutes * 58)} DT`]),
        theme: 'grid',
        headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
        bodyStyles: { fontSize: 8 },
        alternateRowStyles: { fillColor: [12, 19, 34] },
        styles: { textColor: [200, 213, 225] },
      })
    }

    // === PAGE 3 : TECHNICIENS ===
    doc.addPage()
    y = 15
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('5. Performance par technicien (détaillé)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Technicien', 'Zone', 'Tickets', 'Résolus', 'MTTR', 'Réussite', 'Incohérences', 'Score']],
      body: kpis.techStats.map((t: any) => {
        const score = t.successRate >= 95 && t.mttr < 20 ? 'A+' : t.successRate >= 90 ? 'A' : t.successRate >= 80 ? 'B' : t.successRate >= 70 ? 'C' : 'D'
        return [t.userName, t.zone, String(t.totalTickets), String(t.resolved), `${t.mttr} min`, `${t.successRate}%`, String(t.inconsistencies), score]
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === ALERTES PAR TYPE CAPTEUR ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(0, 229, 255)
    doc.text('6. Répartition des alertes par capteur', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Type capteur', 'Nombre', 'Pourcentage']],
      body: Object.entries(kpis.alertsByType).map(([type, count]) => {
        const pct = kpis.summary.totalAlerts > 0 ? Math.round(((count as number) / kpis.summary.totalAlerts) * 100) : 0
        return [type, String(count), `${pct}%`]
      }),
      theme: 'grid',
      headStyles: { fillColor: [0, 50, 80], textColor: [0, 229, 255], fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [12, 19, 34] },
      styles: { textColor: [200, 213, 225] },
    })

    // === RECOMMANDATIONS ===
    y = (doc as any).lastAutoTable.finalY + 12
    doc.setFontSize(14)
    doc.setTextColor(200, 168, 78)
    doc.text('7. Recommandations FIXTRONIX', 14, y)
    y += 8
    doc.setFontSize(10)
    doc.setTextColor(200, 213, 225)

    // Machine la plus problématique
    if (kpis.machineStats.length > 0) {
      const worst = kpis.machineStats[0]
      doc.text(`• Machine prioritaire : ${worst.machineName} (${worst.totalAlerts} alertes, ${formatMinutes(worst.totalDowntime)} d'arrêt)`, 14, y)
      y += 6
      doc.text(`  → Recommandation : maintenance préventive à planifier`, 18, y)
      y += 8
    }

    // MTTR
    if (kpis.summary.mttr > 30) {
      doc.text(`• MTTR élevé (${kpis.summary.mttr} min) — Formation techniciens recommandée`, 14, y)
      y += 8
    }

    // Incohérences
    if (kpis.summary.inconsistencies > 0) {
      doc.text(`• ${kpis.summary.inconsistencies} incohérence(s) détectée(s) — Vérifier la qualité des interventions`, 14, y)
      y += 8
    }

    // Tickets ouverts
    if (kpis.summary.openTickets > 0) {
      doc.text(`• ${kpis.summary.openTickets} ticket(s) ouvert(s) — Interventions en attente`, 14, y)
      y += 8
    }

    doc.text(`• Prochain rapport : ${new Date(Date.now() + 30 * 86400000).toLocaleDateString('fr-FR')}`, 14, y)

    // === FOOTER sur chaque page ===
    const totalPages = doc.getNumberOfPages()
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i)
      doc.setFontSize(8)
      doc.setTextColor(74, 94, 128)
      doc.text(`EXCUBIA — Rapport confidentiel — Page ${i}/${totalPages}`, 14, 290)
      doc.text('Powered by FIXTRONIX — Industrial Repair Services', 120, 290)
    }

    doc.save(`excubia-rapport-complet-${new Date().toISOString().split('T')[0]}.pdf`)
  }

 const exportExcel = () => {
    if (!kpis) return
    const wb = XLSX.utils.book_new()

    // Sheet 1 — KPIs
    const kpiData = [
      ['EXCUBIA — Rapport Analytics'],
      // Même raison que pour le PDF : un classeur qui circule doit porter le
      // périmètre qu'il couvre.
      ['Société', companyName ?? 'Toutes les sociétés'],
      ['Généré le', new Date().toLocaleDateString('fr-FR')],
      ['Période', filters.period === 'today' ? "Aujourd'hui" : filters.period === 'week' ? '7 jours' : filters.period === 'month' ? '30 jours' : 'Tout'],
      [],
      ['Indicateur', 'Valeur', 'Objectif', 'Statut'],
      ['Temps arrêt total (min)', kpis.summary.totalDowntimeMinutes, 480, kpis.summary.totalDowntimeMinutes < 480 ? 'OK' : 'Dépassé'],
      ['MTTR moyen (min)', kpis.summary.mttr, 30, kpis.summary.mttr < 30 ? 'OK' : 'À améliorer'],
      ['MTBF moyen (jours)', kpis.summary.mtbf, 3, kpis.summary.mtbf > 3 ? 'OK' : 'Trop fréquent'],
      ['Alertes totales', kpis.summary.totalAlerts],
      ['Tickets créés', kpis.summary.totalTickets],
      ['Tickets ouverts', kpis.summary.openTickets, 0, kpis.summary.openTickets === 0 ? 'OK' : 'En attente'],
      ['Tickets résolus', kpis.summary.resolvedTickets],
      ['Incohérences', kpis.summary.inconsistencies, 0, kpis.summary.inconsistencies === 0 ? 'OK' : 'À investiguer'],
      ['Taux résolution (%)', kpis.summary.totalTickets > 0 ? Math.round((kpis.summary.resolvedTickets / kpis.summary.totalTickets) * 100) : 0, 95],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(kpiData), 'KPIs')

    // Sheet 2 — Machines
    const machData = [
      ['Machine', 'Zone', 'Marque', 'Alertes', 'Arrêt total (min)', 'MTTR (min)', 'Statut', 'Score'],
      ...kpis.machineStats.map((m: any) => {
        const score = m.totalAlerts === 0 ? 'A+' : m.mttr < 15 ? 'A' : m.mttr < 30 ? 'B' : m.mttr < 45 ? 'C' : 'D'
        return [m.machineName, m.zone, m.brand, m.totalAlerts, m.totalDowntime, m.mttr, m.status, score]
      })
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(machData), 'Machines')

    // Sheet 3 — Techniciens
    const techData = [
      ['Technicien', 'Zone', 'Tickets', 'Résolus', 'MTTR (min)', 'Réussite (%)', 'Incohérences', 'Score'],
      ...kpis.techStats.map((t: any) => {
        const score = t.successRate >= 95 && t.mttr < 20 ? 'A+' : t.successRate >= 90 ? 'A' : t.successRate >= 80 ? 'B' : 'C'
        return [t.userName, t.zone, t.totalTickets, t.resolved, t.mttr, t.successRate, t.inconsistencies, score]
      })
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(techData), 'Techniciens')

    // Sheet 4 — Alertes par jour
    const alertData = [
      ['Date', 'Nombre alertes', 'Tendance'],
      ...kpis.alertsByDay.map((a: any, i: number) => {
        const prev = i > 0 ? kpis.alertsByDay[i - 1].count : a.count
        return [a.day, a.count, a.count > prev ? 'Hausse' : a.count < prev ? 'Baisse' : 'Stable']
      })
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(alertData), 'Alertes par jour')

    // Sheet 5 — Downtime par jour
    const downData = [
      ['Date', 'Durée arrêt (min)', 'Coût estimé (DT)'],
      ...kpis.downtimeByDay.map((d: any) => [d.day, d.minutes, Math.round(d.minutes * 58)])
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(downData), 'Downtime par jour')

    // Sheet 6 — Alertes par capteur
    const sensorData = [
      ['Type capteur', 'Nombre', 'Pourcentage (%)'],
      ...Object.entries(kpis.alertsByType).map(([type, count]) => [type, count, kpis.summary.totalAlerts > 0 ? Math.round(((count as number) / kpis.summary.totalAlerts) * 100) : 0])
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sensorData), 'Par capteur')

    XLSX.writeFile(wb, `excubia-rapport-complet-${new Date().toISOString().split('T')[0]}.xlsx`)
  }

  const formatMinutes = (min: number) => {
    if (min < 60) return `${min} min`
    const h = Math.floor(min / 60)
    const m = min % 60
    return `${h}h ${m}min`
  }

  return (
    <div>
      <SectionHeader title="📊 Analytics" subtitle="KPIs et performance de l'usine"
        action={<div style={{ marginRight: 50, display: 'flex', gap: 8 }}>
          <Btn onClick={exportPDF} color={C.rd} variant="outline" size="sm">📄 PDF</Btn>
          <Btn onClick={exportExcel} color={C.gn} variant="outline" size="sm">📊 Excel</Btn>
          <Btn onClick={loadKpis} color={C.cy} variant="outline" size="sm">🔄 Rafraîchir</Btn>
        </div>} />

      {/* Filtres */}
      <Card style={{ marginBottom: 20, padding: 16 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>PÉRIODE</div>
            <div style={{ display: 'flex', gap: 4 }}>
              {[{ v: 'today', l: "Aujourd'hui" }, { v: 'week', l: '7 jours' }, { v: 'month', l: '30 jours' }, { v: 'quarter', l: '90 jours' }, { v: 'all', l: 'Tout' }].map(p => (
                <Btn key={p.v} onClick={() => setFilters(f => ({ ...f, period: p.v }))} variant={filters.period === p.v ? 'filled' : 'outline'} size="sm">{p.l}</Btn>
              ))}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>ZONE</div>
            <div style={{ display: 'flex', gap: 4 }}>
              <Btn onClick={() => setFilters(f => ({ ...f, zone: 'ALL' }))} variant={filters.zone === 'ALL' ? 'filled' : 'outline'} size="sm">Toutes</Btn>
              {zones.map(z => <Btn key={z} onClick={() => setFilters(f => ({ ...f, zone: z }))} variant={filters.zone === z ? 'filled' : 'outline'} size="sm">📍 {z}</Btn>)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>MACHINE</div>
            <select value={filters.machineId} onChange={e => setFilters(f => ({ ...f, machineId: e.target.value }))}
              style={{ padding: '4px 8px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 12, fontFamily: 'inherit' }}>
              <option value="ALL">Toutes</option>
              {machines.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>TECHNICIEN</div>
            <select value={filters.userId} onChange={e => setFilters(f => ({ ...f, userId: e.target.value }))}
              style={{ padding: '4px 8px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 12, fontFamily: 'inherit' }}>
              <option value="ALL">Tous</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.td, marginBottom: 4, fontWeight: 600 }}>PRIORITÉ</div>
            <div style={{ display: 'flex', gap: 4 }}>
              {['ALL', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(p => (
                <Btn key={p} onClick={() => setFilters(f => ({ ...f, priority: p }))} color={p === 'ALL' ? C.cy : priorityColor[p] || C.td}
                  variant={filters.priority === p ? 'filled' : 'outline'} size="sm">{p === 'ALL' ? 'Toutes' : p}</Btn>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {!kpis ? <EmptyState icon="⏳" text="Chargement..." /> : (
        <>
          {/* KPIs globaux */}
          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
            <StatCard label="Temps d'arrêt" value={formatMinutes(kpis.summary.totalDowntimeMinutes)} color={kpis.summary.totalDowntimeMinutes > 300 ? C.rd : C.am} icon="⏱️" />
            <StatCard label="MTTR moyen" value={`${kpis.summary.mttr} min`} color={kpis.summary.mttr > 30 ? C.am : C.gn} icon="🔧" />
            <StatCard label="MTBF moyen" value={`${kpis.summary.mtbf} j`} color={kpis.summary.mtbf < 2 ? C.rd : C.gn} icon="📅" />
            <StatCard label="Alertes" value={kpis.summary.totalAlerts} color={C.cy} icon="🔔" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: 14, marginBottom: 20 }}>
            <StatCard label="Tickets total" value={kpis.summary.totalTickets} color={C.wh} icon="🎫" />
            <StatCard label="Tickets ouverts" value={kpis.summary.openTickets} color={kpis.summary.openTickets > 0 ? C.am : C.gn} icon="📬" />
            <StatCard label="Résolus" value={kpis.summary.resolvedTickets} color={C.gn} icon="✅" />
            <StatCard label="Incohérences" value={kpis.summary.inconsistencies} color={kpis.summary.inconsistencies > 0 ? C.rd : C.gn} icon="⚠️" />
          </div>

          {/* Graphiques */}
          <div style={{ display: 'grid', gridTemplateColumns: window.innerWidth < 768 ? '1fr' : '1fr 1fr', gap: 16, marginBottom: 20 }}>
            {/* Alertes par jour */}
            <Card>
              <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📈 Alertes par jour</h3>
              {kpis.alertsByDay.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={kpis.alertsByDay}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="day" tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 12 }} />
                    <Bar dataKey="count" fill={C.cy} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyState icon="📈" text="Aucune donnée" />}
            </Card>

            {/* Downtime par jour */}
            <Card>
              <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>⏱️ Temps d'arrêt par jour (min)</h3>
              {kpis.downtimeByDay.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={kpis.downtimeByDay}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                    <XAxis dataKey="day" tick={{ fill: C.td, fontSize: 9 }} stroke={C.b} tickFormatter={(v: string) => v.slice(5)} />
                    <YAxis tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} unit=" min" />
                    <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 12 }} />
                    <Bar dataKey="minutes" fill={C.am} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <EmptyState icon="⏱️" text="Aucune donnée" />}
            </Card>
          </div>

          {/* Alertes par type capteur */}
          <Card style={{ marginBottom: 20 }}>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>📡 Alertes par type de capteur</h3>
            {Object.keys(kpis.alertsByType).length > 0 ? (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={Object.entries(kpis.alertsByType).map(([type, count]) => ({ type, count }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.b} />
                  <XAxis dataKey="type" tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} />
                  <YAxis tick={{ fill: C.td, fontSize: 10 }} stroke={C.b} />
                  <Tooltip contentStyle={{ background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, color: C.wh, fontSize: 12 }} />
                  <Bar dataKey="count" fill={C.pu} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <EmptyState icon="📡" text="Aucune donnée" />}
          </Card>

          {/* Stats par machine */}
          <Card style={{ marginBottom: 20 }}>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>🏭 Performance par machine</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Machine', 'Zone', 'Alertes', 'Arrêt total', 'MTTR', 'Statut'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '8px 12px', color: C.td, fontSize: 11, fontWeight: 600, borderBottom: `1px solid ${C.b}`, textTransform: 'uppercase' as const }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {kpis.machineStats.map((m: any) => (
                    <tr key={m.machineId} style={{ borderBottom: `1px solid ${C.b}` }}>
                      <td style={{ padding: '10px 12px', color: C.wh, fontSize: 13, fontWeight: 600 }}>{m.machineName}</td>
                      <td style={{ padding: '10px 12px', color: C.td, fontSize: 12 }}>📍 {m.zone}</td>
                      <td style={{ padding: '10px 12px', color: C.cy, fontSize: 13, fontWeight: 600 }}>{m.totalAlerts}</td>
                      <td style={{ padding: '10px 12px', color: m.totalDowntime > 120 ? C.rd : C.am, fontSize: 13, fontWeight: 600 }}>{formatMinutes(m.totalDowntime)}</td>
                      <td style={{ padding: '10px 12px', color: m.mttr > 30 ? C.am : C.gn, fontSize: 13, fontWeight: 600 }}>{m.mttr} min</td>
                      <td style={{ padding: '10px 12px' }}><Badge text={statusLabel[displayState(m)] ?? displayState(m)} color={statusColor[displayState(m)] || C.td} /></td>
                    </tr>
                  ))}
                  {kpis.machineStats.length === 0 && (
                    <tr><td colSpan={6} style={{ padding: 20, textAlign: 'center', color: C.td }}>Aucune donnée</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Stats par technicien */}
          <Card>
            <h3 style={{ color: C.wh, fontSize: 15, fontWeight: 600, marginBottom: 14 }}>👷 Performance par technicien</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Technicien', 'Zone', 'Tickets', 'Résolus', 'MTTR', 'Réussite', 'Incohérences'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '8px 12px', color: C.td, fontSize: 11, fontWeight: 600, borderBottom: `1px solid ${C.b}`, textTransform: 'uppercase' as const }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {kpis.techStats.map((t: any) => (
                    <tr key={t.userId} style={{ borderBottom: `1px solid ${C.b}` }}>
                      <td style={{ padding: '10px 12px', color: C.wh, fontSize: 13, fontWeight: 600 }}>{t.userName}</td>
                      <td style={{ padding: '10px 12px', color: C.td, fontSize: 12 }}>{t.zone}</td>
                      <td style={{ padding: '10px 12px', color: C.cy, fontSize: 13, fontWeight: 600 }}>{t.totalTickets}</td>
                      <td style={{ padding: '10px 12px', color: C.gn, fontSize: 13, fontWeight: 600 }}>{t.resolved}</td>
                      <td style={{ padding: '10px 12px', color: t.mttr > 30 ? C.am : C.gn, fontSize: 13, fontWeight: 600 }}>{t.mttr} min</td>
                      <td style={{ padding: '10px 12px', color: t.successRate >= 90 ? C.gn : t.successRate >= 70 ? C.am : C.rd, fontSize: 13, fontWeight: 600 }}>{t.successRate}%</td>
                      <td style={{ padding: '10px 12px', color: t.inconsistencies > 0 ? C.rd : C.gn, fontSize: 13, fontWeight: 600 }}>{t.inconsistencies}</td>
                    </tr>
                  ))}
                  {kpis.techStats.length === 0 && (
                    <tr><td colSpan={7} style={{ padding: 20, textAlign: 'center', color: C.td }}>Aucune donnée</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
// ============================================
// CAMERA GRID
// ============================================
