import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import { EmptyState } from '@shared/ui/state-views';
import type { JetsonAssignment } from '@domain/jetsons/jetsons.model';

/** Ou le boitier a ete branche, du plus recent au plus ancien. Presentationnel. */
@Component({
  selector: 'app-jetson-history-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TagModule, EmptyState],
  styles: `
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      gap: 0.75rem;
      align-items: flex-start;
      padding: 0.625rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .dot {
      width: 0.625rem;
      height: 0.625rem;
      border-radius: 50%;
      margin-top: 0.3rem;
      flex-shrink: 0;
      background: var(--p-surface-400);
    }
    .dot.current {
      background: var(--p-green-500);
    }
    .machine {
      font-weight: 600;
    }
    .muted {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    @if (assignments().length) {
      <ol>
        @for (assignment of assignments(); track assignment.id) {
          <li>
            <span class="dot" [class.current]="assignment.current" aria-hidden="true"></span>
            <div>
              <div>
                <span class="machine">{{ assignment.machineName }}</span>
                @if (assignment.zone) {
                  <span class="muted"> — {{ assignment.zone }}</span>
                }
                @if (assignment.current) {
                  <p-tag value="En cours" severity="success" />
                }
              </div>
              <div class="muted">
                {{ assignment.boundAt | date: 'short' }} →
                {{ assignment.unboundAt ? (assignment.unboundAt | date: 'short') : 'en cours' }}
                @if (assignment.companyName) {
                  · {{ assignment.companyName }}
                }
              </div>
            </div>
          </li>
        }
      </ol>
    } @else {
      <app-empty-state icon="pi pi-history" message="Aucune affectation enregistrée." />
    }
  `,
})
export class JetsonHistoryPanel {
  readonly assignments = input.required<readonly JetsonAssignment[]>();
}
