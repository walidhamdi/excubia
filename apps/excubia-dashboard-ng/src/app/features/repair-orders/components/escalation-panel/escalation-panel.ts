import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import type { EscalationStatus } from '@domain/escalation/escalation.model';
import { formatDuration } from '@domain/escalation/escalation.model';
import { OrderTimeline } from '../order-timeline/order-timeline';
import { currentStepLabel, escalationBadge, escalationTimeline, waitingLabel } from '../../escalation-panel-view';

/** Echelle d'escalade d'un ordre, en direct — presentationnel. */
@Component({
  selector: 'app-escalation-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TagModule, OrderTimeline],
  styles: `
    .summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 1rem;
      margin-bottom: 0.75rem;
    }
    .step {
      font-weight: 600;
    }
    .muted {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    ol {
      list-style: none;
      padding: 0;
      margin: 0 0 1rem;
      display: grid;
      gap: 0.375rem;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.75rem;
      align-items: baseline;
      padding: 0.375rem 0.625rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      font-size: 0.8125rem;
    }
    li.current {
      border-color: var(--p-orange-400);
      background: color-mix(in srgb, var(--p-orange-400) 8%, transparent);
    }
    .level-name {
      font-weight: 600;
    }
    .declined {
      text-decoration: line-through;
      color: var(--p-text-muted-color);
    }
    h3 {
      font-size: 0.8125rem;
      margin: 0 0 0.375rem;
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    @let s = status();
    <div class="summary">
      <p-tag [value]="badge().label" [severity]="badge().severity" />
      @if (step(); as label) {
        <span class="step">{{ label }}</span>
      }
      @if (waiting(); as label) {
        <span class="muted">{{ label }}</span>
      }
      @if (s.phase === 'running' && s.nextAt) {
        <span class="muted">Prochaine étape à {{ s.nextAt | date: 'HH:mm' }}</span>
      }
    </div>

    @if (s.levels.length) {
      <h3>Échelle</h3>
      <ol>
        @for (level of s.levels; track level.index) {
          <li [class.current]="level.index === s.currentLevel && s.phase === 'running'">
            <span class="level-name">N{{ level.index }} · {{ level.name }}</span>
            <span class="muted">
              @if (level.maxAttempts > 1) {
                ×{{ level.maxAttempts }} ·
              }
              attente {{ duration(level.delayMinutes) }}
            </span>
            <span>
              @for (person of level.recipients; track person.id; let last = $last) {
                <span [class.declined]="person.declined" [title]="person.declined ? 'Ne peut pas intervenir' : ''">{{
                  person.name
                }}</span>{{ last ? '' : ', ' }}
              } @empty {
                <span class="muted">aucun destinataire</span>
              }
            </span>
          </li>
        }
      </ol>
    }

    @if (entries().length) {
      <h3>Historique des alertes</h3>
      <app-order-timeline [entries]="entries()" />
    }
  `,
})
export class EscalationPanel {
  readonly status = input.required<EscalationStatus>();

  protected readonly badge = computed(() => escalationBadge(this.status()));
  protected readonly step = computed(() => currentStepLabel(this.status()));
  protected readonly waiting = computed(() => waitingLabel(this.status()));
  protected readonly entries = computed(() => escalationTimeline(this.status()));
  protected readonly duration = formatDuration;
}
