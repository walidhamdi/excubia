import { formatDuration } from '@shared/pipes/duration.pipe';
import { present } from '@shared/labels';
import type { PdfSection } from '@shared/export/pdf-export';
import { orderDurations } from '@domain/repair-orders/repair-order.mapper';
import { vocabularyLabel } from '@domain/repair-orders/resolution.vocabulary';
import type {
  EscalationNotice,
  KnowledgeSuggestion,
  PreviousFix,
  RepairOrder,
} from '@domain/repair-orders/repair-order.model';

/**
 * Logique d'affichage d'un ordre, en fonctions pures : testable sans monter
 * de composant, et partagee entre l'ecran, le PDF et le presse-papiers — les
 * trois disent la meme chose parce qu'ils lisent la meme fonction.
 */

export interface OrderCapabilities {
  readonly update: boolean;
  readonly assign: boolean;
  readonly close: boolean;
  readonly readUsers: boolean;
}

export interface OrderActions {
  readonly accept: boolean;
  readonly start: boolean;
  readonly resolve: boolean;
  readonly close: boolean;
  readonly assign: boolean;
}

const STILL_OPEN = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'];

/**
 * Actions proposees selon le statut ET les permissions. Miroir de ce que le
 * serveur accepterait : « accepter » un ordre deja pris par un autre finirait
 * en 409, on ne le propose donc pas.
 */
export const availableActions = (order: RepairOrder, can: OrderCapabilities): OrderActions => ({
  accept: can.update && ['OPEN', 'ASSIGNED', 'REOPENED'].includes(order.status) && order.acceptedById === null,
  start: can.update && ['ASSIGNED', 'REOPENED'].includes(order.status),
  resolve: can.update && order.status === 'IN_PROGRESS',
  close: can.close && ['RESOLVED', 'VERIFIED'].includes(order.status),
  assign: can.assign && can.readUsers && STILL_OPEN.includes(order.status),
});

export type TimelineTone = 'neutral' | 'info' | 'warn' | 'danger' | 'success';

export interface TimelineEntry {
  readonly key: string;
  /** ISO. */
  readonly at: string;
  readonly icon: string;
  readonly label: string;
  readonly detail: string | null;
  readonly tone: TimelineTone;
}

const noticeLabel = (notice: EscalationNotice): string => {
  if (notice.kind === 'REMINDER') return `Rappel « toujours sans réponse » — ${notice.levelName}`;
  if (notice.kind === 'RELAUNCH') return `Relance demandée par un responsable — ${notice.levelName}`;
  const rank = notice.levelNumber !== null ? ` niveau ${notice.levelNumber}` : '';
  return `Escalade${rank} — ${notice.levelName}${notice.attempt > 1 ? ` (alerte ${notice.attempt})` : ''}`;
};

/** Chronologie : faits dates de l'ordre + notifications d'escalade reellement envoyees. */
export const buildTimeline = (order: RepairOrder, notices: readonly EscalationNotice[]): readonly TimelineEntry[] => {
  const durations = orderDurations(order);
  const entries: TimelineEntry[] = [
    {
      key: 'created',
      at: order.createdAt,
      icon: 'pi pi-ticket',
      label: 'Ordre créé',
      detail: [order.errorCode ? `#${order.errorCode}` : null, order.description].filter(Boolean).join(' — ') || null,
      tone: 'warn',
    },
  ];
  for (const notice of notices) {
    entries.push({
      key: `esc-${notice.id}`,
      at: notice.sentAt,
      icon: notice.kind === 'ALERT' ? 'pi pi-megaphone' : 'pi pi-replay',
      label: noticeLabel(notice),
      detail:
        `${notice.channel.toUpperCase()} → ${notice.recipientName ?? 'destinataire inconnu'}` +
        (notice.respondedAt ? ' · a répondu' : ''),
      tone: (notice.levelNumber ?? 1) >= 3 ? 'danger' : 'warn',
    });
  }
  if (order.acceptedAt) {
    const who = order.assignee && order.assignee.id === order.acceptedById ? order.assignee.name : 'un technicien';
    entries.push({
      key: 'accepted',
      at: order.acceptedAt,
      icon: 'pi pi-user',
      label: `Pris en charge par ${who}`,
      detail: durations.waitSeconds !== null ? `Attente : ${formatDuration(durations.waitSeconds)}` : null,
      tone: 'info',
    });
  }
  if (order.resolvedAt) {
    entries.push({
      key: 'resolved',
      at: order.resolvedAt,
      icon: 'pi pi-check',
      label: 'Déclaré résolu',
      detail: durations.repairSeconds !== null ? `Réparation : ${formatDuration(durations.repairSeconds)}` : null,
      tone: 'success',
    });
  }
  const verifiedAt = order.verifiedAt ?? order.resolvedAt;
  if (verifiedAt && order.verificationStatus === 'PASSED') {
    entries.push({ key: 'verified', at: verifiedAt, icon: 'pi pi-verified', label: 'Vérification capteurs réussie', detail: null, tone: 'success' });
  }
  if (verifiedAt && (order.verificationStatus === 'FAILED' || order.inconsistencyDetected)) {
    entries.push({
      key: 'verify-failed',
      at: verifiedAt,
      icon: 'pi pi-exclamation-triangle',
      label: 'Vérification capteurs échouée',
      detail: 'Les capteurs contredisent la résolution déclarée.',
      tone: 'danger',
    });
  }
  if (order.reopenedAt) {
    entries.push({ key: 'reopened', at: order.reopenedAt, icon: 'pi pi-refresh', label: 'Ordre rouvert', detail: order.reopenReason, tone: 'danger' });
  }
  if (order.closedAt) {
    entries.push({ key: 'closed', at: order.closedAt, icon: 'pi pi-lock', label: 'Ordre clôturé', detail: null, tone: 'neutral' });
  }
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
};

const dateTime = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('fr-FR') : '—');

/** Resume texte, pour le presse-papiers (messagerie, cahier de quart). */
export const orderSummaryText = (order: RepairOrder): string => {
  const durations = orderDurations(order);
  return [
    `Ordre ${order.errorCode ? `#${order.errorCode} ` : ''}— ${order.machineName}${order.zone ? ` (${order.zone})` : ''}`,
    order.description ?? 'Sans description',
    `Statut : ${present('ticket', order.status).label} · Priorité : ${present('priority', order.priority).label}`,
    `Technicien : ${order.assignee?.name ?? 'non assigné'}`,
    `Créé le : ${dateTime(order.createdAt)}`,
    order.resolvedAt ? `Résolu le : ${dateTime(order.resolvedAt)} (durée totale ${formatDuration(durations.totalSeconds)})` : null,
    order.actionTaken ? `Action : ${vocabularyLabel(order.actionTaken)}` : null,
    `Rapport : ${order.report ?? 'aucun'}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
};

/** Sections du PDF d'intervention (le rendu est dans `exportPdf`, charge a la demande). */
export const orderPdfSections = (
  order: RepairOrder,
  timeline: readonly TimelineEntry[],
  knowledge: KnowledgeSuggestion | null,
  fixes: readonly PreviousFix[],
): readonly PdfSection[] => {
  const durations = orderDurations(order);
  const machine = order.machine;
  const sections: PdfSection[] = [
    {
      title: 'Machine',
      columns: ['Champ', 'Valeur'],
      rows: [
        ['Machine', order.machineName],
        ['Marque / type', [machine?.brand, machine?.type].filter(Boolean).join(' · ') || '—'],
        ['Zone / ligne', [order.zone, machine?.line ? `ligne ${machine.line}` : null].filter(Boolean).join(' · ') || '—'],
      ],
    },
    {
      title: 'Ordre',
      columns: ['Champ', 'Valeur'],
      rows: [
        ['Code erreur', order.errorCode ? `#${order.errorCode}` : '—'],
        ['Description', order.description ?? '—'],
        ['Priorité', present('priority', order.priority).label],
        ['Statut', present('ticket', order.status).label],
        ['Technicien', order.assignee?.name ?? 'Non assigné'],
        ['Créé le', dateTime(order.createdAt)],
        ['Résolu le', dateTime(order.resolvedAt)],
        ["Temps d'attente", formatDuration(durations.waitSeconds)],
        ['Temps de réparation', formatDuration(durations.repairSeconds)],
        ['Durée totale', formatDuration(durations.totalSeconds)],
      ],
    },
  ];
  if (order.report || order.actionTaken) {
    sections.push({
      title: "Rapport d'intervention",
      lines: [
        order.actionTaken ? `Action : ${vocabularyLabel(order.actionTaken)}` : '',
        order.component ? `Composant : ${vocabularyLabel(order.component)}` : '',
        order.rootCause ? `Cause racine : ${vocabularyLabel(order.rootCause)}` : '',
        order.report ?? '',
      ].filter(Boolean),
    });
  }
  sections.push({
    title: 'Chronologie',
    columns: ['Date', 'Événement', 'Détail'],
    rows: timeline.map((entry) => [dateTime(entry.at), entry.label, entry.detail ?? '']),
  });
  if (knowledge) {
    sections.push({
      title: `Base de connaissances — ${knowledge.title}`,
      lines: [
        knowledge.symptoms.length ? `Symptômes : ${knowledge.symptoms.join(', ')}` : '',
        knowledge.causes.length ? `Causes : ${knowledge.causes.join(', ')}` : '',
        knowledge.solutions.length ? `Solutions : ${knowledge.solutions.join(' | ')}` : '',
        knowledge.partsNeeded.length ? `Pièces : ${knowledge.partsNeeded.join(', ')}` : '',
      ].filter(Boolean),
    });
  }
  if (fixes.length) {
    sections.push({
      title: 'Interventions précédentes',
      columns: ['Date', 'Technicien', 'Action', 'Durée', 'Rapport'],
      rows: fixes.map((fix) => [
        dateTime(fix.openedAt),
        fix.resolvedBy ?? '—',
        vocabularyLabel(fix.actionTaken),
        formatDuration(fix.minutesToResolve === null ? null : fix.minutesToResolve * 60),
        (fix.report ?? '').slice(0, 80),
      ]),
    });
  }
  return sections;
};
