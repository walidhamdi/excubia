import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import type { SensorEvent } from '@domain/events/event.model';
import { sensorLabel } from '@domain/events/event.model';
import { EmptyState } from '@shared/ui/state-views';

const ALERT_STATES: readonly string[] = ['ERROR', 'RED', 'OVERCURRENT', 'ANOMALY'];
const WARN_STATES: readonly string[] = ['WARNING', 'ORANGE'];

/** Releves capteurs, du plus recent au plus ancien — presentationnel. */
@Component({
  selector: 'app-event-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, TagModule, EmptyState],
  styles: `
    :host {
      display: block;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.375rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-size: 0.8125rem;
    }
    .sensor {
      min-width: 6.5rem;
    }
    .payload {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--p-text-muted-color);
      font-family: ui-monospace, monospace;
      font-size: 0.75rem;
    }
    time {
      white-space: nowrap;
      color: var(--p-text-muted-color);
      font-variant-numeric: tabular-nums;
    }
  `,
  template: `
    @if (rows().length === 0) {
      <app-empty-state icon="pi pi-wave-pulse" [message]="emptyMessage()" />
    } @else {
      <ul>
        @for (row of rows(); track row.id) {
          <li>
            <span class="sensor">{{ row.label }}</span>
            @if (row.state) {
              <p-tag [value]="row.state" [severity]="row.severity" />
            }
            <span class="payload" [title]="row.payload">
              @if (row.value !== null) {
                {{ row.value | number: '1.0-3' }}
              } @else {
                {{ row.payload }}
              }
            </span>
            <time>{{ row.at | date: 'dd/MM HH:mm:ss' }}</time>
          </li>
        }
      </ul>
    }
  `,
})
export class EventList {
  readonly events = input.required<readonly SensorEvent[]>();
  readonly emptyMessage = input('Aucun événement.');

  protected readonly rows = computed(() =>
    this.events().map((event) => ({
      id: event.id,
      label: sensorLabel(event.sensorType),
      state: event.state,
      severity: (event.state && ALERT_STATES.includes(event.state)
        ? 'danger'
        : event.state && WARN_STATES.includes(event.state)
          ? 'warn'
          : 'success') as 'danger' | 'warn' | 'success',
      value: event.value,
      payload: JSON.stringify(event.data),
      at: event.at,
    })),
  );
}
