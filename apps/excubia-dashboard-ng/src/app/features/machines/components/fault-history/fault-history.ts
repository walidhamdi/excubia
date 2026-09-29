import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { TagModule } from 'primeng/tag';
import type { FaultRecord } from '@domain/machines/machine-detail.model';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState } from '@shared/ui/state-views';
import { MinutesPipe } from '@shared/pipes/duration.pipe';

/**
 * Historique des PANNES — presentationnel.
 *
 * A ne pas confondre avec les releves : ceci liste ce qui s'est casse, qui
 * l'a repare, comment, et avec quels enregistrements. C'est ce qu'un
 * technicien doit lire en arrivant devant la machine.
 */
@Component({
  selector: 'app-fault-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgTemplateOutlet, TagModule, StatusTag, EmptyState, MinutesPipe],
  styles: `
    :host {
      display: block;
    }
    .summary {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.625rem;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.375rem;
    }
    li {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      width: 100%;
      padding: 0.5rem 0.625rem;
      background: none;
      border: 0;
      color: inherit;
      font: inherit;
      font-size: 0.8125rem;
      text-align: left;
    }
    button.row {
      cursor: pointer;
    }
    button.row:hover,
    button.row:focus-visible {
      background: var(--p-content-hover-background);
    }
    .chevron {
      width: 0.75rem;
      color: var(--p-primary-color);
    }
    .desc {
      flex: 1;
      min-width: 8rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
      white-space: nowrap;
    }
    .details {
      padding: 0 0.75rem 0.75rem 1.75rem;
      font-size: 0.8125rem;
      display: grid;
      gap: 0.5rem;
    }
    .label {
      font-size: 0.6875rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
    }
    .report {
      white-space: pre-wrap;
    }
    .media {
      display: flex;
      gap: 0.375rem;
      flex-wrap: wrap;
      align-items: center;
    }
    .media img {
      width: 4rem;
      height: 4rem;
      object-fit: cover;
      border-radius: var(--p-border-radius-sm);
      border: 1px solid var(--p-content-border-color);
    }
  `,
  template: `
    @if (faults().length === 0) {
      <app-empty-state
        icon="pi pi-check-circle"
        message="Aucune panne enregistrée sur cette machine."
      />
    } @else {
      <div class="summary">
        {{ faults().length }} panne(s)
        @if (averageMinutes() !== null) {
          · réparation moyenne <strong>{{ averageMinutes() | minutes }}</strong>
        }
      </div>
      <ul>
        @for (fault of faults(); track fault.id) {
          <li>
            <ng-template #line>
              <span class="muted">{{ fault.openedAt | date: 'dd/MM/yyyy HH:mm' }}</span>
              <app-status-tag kind="priority" [value]="fault.priority" />
              <app-status-tag kind="ticket" [value]="fault.status" />
              @if (fault.errorCode) {
                <p-tag [value]="'#' + fault.errorCode" severity="warn" />
              }
              <span class="desc">{{ fault.description || '—' }}</span>
              <span class="muted">{{ fault.resolvedBy ?? '—' }}</span>
              <span class="muted">{{ fault.minutesToResolve | minutes }}</span>
            </ng-template>
            @if (fault.hasDetails) {
              <button
                type="button"
                class="row"
                [attr.aria-expanded]="expanded() === fault.id"
                (click)="toggle(fault.id)"
              >
                <i
                  class="chevron pi"
                  [class.pi-chevron-down]="expanded() === fault.id"
                  [class.pi-chevron-right]="expanded() !== fault.id"
                  aria-hidden="true"
                ></i>
                <ng-container [ngTemplateOutlet]="line" />
              </button>
            } @else {
              <div class="row">
                <span class="chevron"></span><ng-container [ngTemplateOutlet]="line" />
              </div>
            }
            @if (expanded() === fault.id) {
              <div class="details">
                @if (fault.actionTaken) {
                  <div>
                    <div class="label">Geste</div>
                    {{ fault.actionTaken }}
                  </div>
                }
                @if (fault.partsUsed.length > 0) {
                  <div>
                    <div class="label">Pièces</div>
                    <div class="media">
                      @for (part of fault.partsUsed; track part) {
                        <p-tag [value]="part" severity="secondary" />
                      }
                    </div>
                  </div>
                }
                @if (fault.report) {
                  <div>
                    <div class="label">Rapport</div>
                    <div class="report">{{ fault.report }}</div>
                  </div>
                }
                @if (fault.photos.length > 0 || fault.audio) {
                  <div>
                    <div class="label">Enregistrements du terrain</div>
                    <div class="media">
                      @for (url of fault.photos; track url; let index = $index) {
                        <a [href]="url" target="_blank" rel="noopener">
                          <img [src]="url" [alt]="'Photo ' + (index + 1)" loading="lazy" />
                        </a>
                      }
                      @if (fault.audio) {
                        <audio controls [src]="fault.audio" preload="none"></audio>
                      }
                    </div>
                  </div>
                }
              </div>
            }
          </li>
        }
      </ul>
    }
  `,
})
export class FaultHistory {
  readonly faults = input.required<readonly FaultRecord[]>();

  /** Etat purement visuel : la ligne depliee. */
  protected readonly expanded = signal<string | null>(null);

  protected readonly averageMinutes = computed(() => {
    const resolved = this.faults().filter((fault) => fault.minutesToResolve !== null);
    return resolved.length
      ? Math.round(
          resolved.reduce((total, fault) => total + fault.minutesToResolve!, 0) / resolved.length,
        )
      : null;
  });

  protected toggle(id: string): void {
    this.expanded.update((current) => (current === id ? null : id));
  }
}
