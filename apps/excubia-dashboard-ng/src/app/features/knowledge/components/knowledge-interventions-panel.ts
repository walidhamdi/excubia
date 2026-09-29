import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import { MinutesPipe } from '@shared/pipes/duration.pipe';
import { EmptyState } from '@shared/ui/state-views';
import type { KnowledgeInterventions } from '@domain/knowledge/knowledge.model';

/**
 * Interventions resolues rattachees a la fiche (meme code erreur, meme
 * marque) et repartition par action. Presentationnel ; le depliage d'une
 * ligne est un etat purement visuel, local.
 */
@Component({
  selector: 'app-knowledge-interventions-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TagModule, MinutesPipe, EmptyState],
  styles: `
    h3 {
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.5rem;
    }
    .summary {
      display: grid;
      gap: 0.25rem;
      margin-bottom: 1rem;
    }
    .summary div,
    button {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.375rem 0.625rem;
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
      font-size: 0.8125rem;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.375rem;
    }
    button {
      width: 100%;
      border: 0;
      border-left: 3px solid var(--p-orange-400);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    button.verified {
      border-left-color: var(--p-green-500);
    }
    .muted {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .line {
      display: block;
    }
    .tags {
      display: flex;
      gap: 0.25rem;
      flex-wrap: wrap;
      margin-top: 0.25rem;
    }
    .details {
      padding: 0.625rem;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .photos {
      display: flex;
      gap: 0.375rem;
      overflow-x: auto;
      margin: 0.5rem 0;
    }
    .photos img {
      width: 6rem;
      height: 4.5rem;
      object-fit: cover;
      border-radius: var(--p-content-border-radius);
    }
    audio {
      width: 100%;
      height: 2rem;
    }
  `,
  template: `
    @if (data().actionSummary.length) {
      <h3>Répartition par action</h3>
      <div class="summary">
        @for (stat of data().actionSummary; track stat.action) {
          <div>
            <strong>{{ stat.action }}</strong>
            <span class="muted">{{ stat.count }}× · moyenne {{ stat.avgDuration | minutes }}</span>
          </div>
        }
      </div>
    }

    <h3>Historique des interventions ({{ data().total }})</h3>
    @if (data().interventions.length) {
      <ul>
        @for (item of data().interventions; track item.id) {
          <li>
            <button
              type="button"
              [class.verified]="item.verified"
              [attr.aria-expanded]="expanded() === item.id"
              (click)="expanded.set(expanded() === item.id ? null : item.id)"
            >
              <span>
                <strong>{{ item.createdAt | date: 'short' }}</strong>
                @if (item.technicianName) {
                  · {{ item.technicianName }}
                }
                @if (item.durationMinutes !== null) {
                  · {{ item.durationMinutes | minutes }}
                }
                <span class="muted line">{{ item.machineName ?? '—' }} · {{ item.action }}</span>
                <span class="tags">
                  @if (item.images.length) {
                    <p-tag [value]="item.images.length + ' photo(s)'" severity="warn" />
                  }
                  @if (item.audio) {
                    <p-tag value="Vocal" severity="secondary" />
                  }
                  @if (item.hasSnapshot) {
                    <p-tag value="Instantané capteurs" severity="info" />
                  }
                  @if (item.verified) {
                    <p-tag value="Vérifié" severity="success" />
                  }
                </span>
              </span>
              <i [class]="expanded() === item.id ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" aria-hidden="true"></i>
            </button>
            @if (expanded() === item.id) {
              <div class="details">
                <div><strong>Rapport :</strong> {{ item.report ?? 'aucun' }}</div>
                @if (item.images.length) {
                  <div class="photos">
                    @for (src of item.images; track $index) {
                      <a [href]="src" target="_blank" rel="noopener">
                        <img [src]="src" [alt]="'Photo ' + ($index + 1) + ' du rapport'" loading="lazy" />
                      </a>
                    }
                  </div>
                }
                @if (item.audio) {
                  <audio controls preload="none" [src]="item.audio" aria-label="Rapport vocal"></audio>
                }
              </div>
            }
          </li>
        }
      </ul>
    } @else {
      <app-empty-state icon="pi pi-wrench" message="Aucune intervention résolue pour ce code erreur." />
    }
  `,
})
export class KnowledgeInterventionsPanel {
  readonly data = input.required<KnowledgeInterventions>();

  protected readonly expanded = signal<string | null>(null);
}
