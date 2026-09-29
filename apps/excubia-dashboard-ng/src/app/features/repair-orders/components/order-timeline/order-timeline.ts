import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TimelineModule } from 'primeng/timeline';
import type { TimelineEntry } from '../../repair-order-view';

/** Chronologie de l'intervention — presentationnelle. */
@Component({
  selector: 'app-order-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TimelineModule],
  styles: `
    :host ::ng-deep .p-timeline-event-opposite {
      flex: 0 0 7.5rem;
      padding-top: 0.125rem;
    }
    .when {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      font-variant-numeric: tabular-nums;
    }
    .marker {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.75rem;
      height: 1.75rem;
      border-radius: 50%;
      font-size: 0.75rem;
      color: var(--p-surface-0);
      background: var(--p-surface-500);
    }
    .marker.info { background: var(--p-primary-color); }
    .marker.warn { background: var(--p-orange-500); }
    .marker.danger { background: var(--p-red-500); }
    .marker.success { background: var(--p-green-600); }
    .label {
      font-weight: 600;
      font-size: 0.875rem;
    }
    .detail {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin: 0.125rem 0 0.75rem;
      white-space: pre-line;
    }
    @media (max-width: 480px) {
      :host ::ng-deep .p-timeline-event-opposite {
        flex-basis: 5rem;
      }
    }
  `,
  template: `
    <p-timeline [value]="items()">
      <ng-template #opposite let-entry>
        <span class="when">{{ entry.at | date: 'dd/MM HH:mm:ss' }}</span>
      </ng-template>
      <ng-template #marker let-entry>
        <span class="marker" [class]="entry.tone"><i [class]="entry.icon" aria-hidden="true"></i></span>
      </ng-template>
      <ng-template #content let-entry>
        <div class="label">{{ entry.label }}</div>
        @if (entry.detail) {
          <div class="detail">{{ entry.detail }}</div>
        }
      </ng-template>
    </p-timeline>
  `,
})
export class OrderTimeline {
  readonly entries = input.required<readonly TimelineEntry[]>();
  protected readonly items = computed(() => [...this.entries()]);
}
