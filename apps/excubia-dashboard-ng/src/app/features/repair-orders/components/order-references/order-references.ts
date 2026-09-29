import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import { MinutesPipe } from '@shared/pipes/duration.pipe';
import { StatusTag } from '@shared/ui/status-tag';
import { vocabularyLabel } from '@domain/repair-orders/resolution.vocabulary';
import type { KnowledgeSuggestion, PreviousFix } from '@domain/repair-orders/repair-order.model';

/**
 * Ce qu'on sait deja de cette panne : la fiche de la base de connaissances et
 * les interventions precedentes sur la meme machine, meme code d'erreur.
 */
@Component({
  selector: 'app-order-references',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TagModule, MinutesPipe, StatusTag],
  styles: `
    h3 {
      font-size: 0.8125rem;
      font-weight: 600;
      margin: 0 0 0.5rem;
    }
    .kb {
      border: 1px solid var(--p-content-border-color);
      border-left: 3px solid var(--p-green-500);
      border-radius: var(--p-content-border-radius);
      padding: 0.75rem;
      margin-bottom: 1rem;
    }
    .kb-title {
      font-weight: 600;
      margin-bottom: 0.5rem;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0.75rem;
      font-size: 0.8125rem;
    }
    .grid h4 {
      font-size: 0.6875rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.25rem;
    }
    ul, ol {
      margin: 0;
      padding-left: 1.125rem;
    }
    .meta {
      display: flex;
      gap: 0.375rem;
      margin-top: 0.5rem;
      flex-wrap: wrap;
    }
    .fix {
      border-bottom: 1px solid var(--p-content-border-color);
      padding: 0.5rem 0;
      font-size: 0.8125rem;
    }
    .fix-head {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      align-items: center;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .fix p {
      margin: 0.25rem 0 0;
    }
    .thumbs {
      display: flex;
      gap: 0.375rem;
      margin-top: 0.375rem;
    }
    .thumbs img {
      width: 4rem;
      height: 3rem;
      object-fit: cover;
      border-radius: var(--p-content-border-radius);
    }
    audio {
      margin-top: 0.375rem;
      width: 100%;
      max-width: 20rem;
      height: 2rem;
    }
  `,
  template: `
    @if (knowledge(); as kb) {
      <section class="kb" aria-label="Fiche de la base de connaissances">
        <h3>Base de connaissances — #{{ kb.errorCode }}</h3>
        <div class="kb-title">{{ kb.title }}</div>
        <div class="grid">
          @if (kb.symptoms.length) {
            <div>
              <h4>Symptômes</h4>
              <ul>@for (item of kb.symptoms; track $index) {<li>{{ item }}</li>}</ul>
            </div>
          }
          @if (kb.causes.length) {
            <div>
              <h4>Causes</h4>
              <ul>@for (item of kb.causes; track $index) {<li>{{ item }}</li>}</ul>
            </div>
          }
          @if (kb.solutions.length) {
            <div>
              <h4>Solutions</h4>
              <ol>@for (item of kb.solutions; track $index) {<li>{{ item }}</li>}</ol>
            </div>
          }
          @if (kb.partsNeeded.length) {
            <div>
              <h4>Pièces</h4>
              <ul>@for (item of kb.partsNeeded; track $index) {<li>{{ item }}</li>}</ul>
            </div>
          }
        </div>
        <div class="meta">
          <p-tag [value]="kb.occurrences + ' occurrence(s)'" severity="secondary" />
          @if (kb.avgRepairMinutes !== null) {
            <p-tag [value]="'Réparation moyenne : ' + (kb.avgRepairMinutes | minutes)" severity="info" />
          }
          @if (kb.validatedBy) {
            <p-tag [value]="'Validée par ' + kb.validatedBy" severity="success" />
          }
        </div>
      </section>
    }

    @if (fixes().length) {
      <section aria-label="Interventions précédentes">
        <h3>Interventions précédentes pour #{{ errorCode() }} ({{ fixes().length }})</h3>
        @for (fix of fixRows(); track fix.id) {
          <div class="fix">
            <div class="fix-head">
              <span>
                <strong>{{ fix.resolvedBy ?? 'Technicien inconnu' }}</strong>
                @if (fix.actionLabel) {
                  · {{ fix.actionLabel }}
                }
              </span>
              <span class="muted">
                {{ fix.openedAt | date: 'short' }} · {{ fix.minutesToResolve | minutes }}
                <app-status-tag kind="ticket" [value]="fix.status" />
              </span>
            </div>
            @if (fix.report) {
              <p>{{ fix.report }}</p>
            }
            @if (fix.photos.length) {
              <div class="thumbs">
                @for (photo of fix.photos; track photo; let i = $index) {
                  <a [href]="photo" target="_blank" rel="noopener">
                    <img [src]="photo" [alt]="'Photo ' + (i + 1) + ' de l’intervention précédente'" loading="lazy" />
                  </a>
                }
              </div>
            }
            @if (fix.audioUrl) {
              <audio controls preload="none" [src]="fix.audioUrl" aria-label="Message vocal de l’intervention précédente"></audio>
            }
          </div>
        }
      </section>
    }
  `,
})
export class OrderReferences {
  readonly knowledge = input<KnowledgeSuggestion | null>(null);
  readonly fixes = input<readonly PreviousFix[]>([]);
  readonly errorCode = input<string | null>(null);

  protected readonly fixRows = computed(() =>
    this.fixes().map((fix) => ({ ...fix, actionLabel: fix.actionTaken ? vocabularyLabel(fix.actionTaken) : null })),
  );
}
