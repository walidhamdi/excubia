import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ImageModule } from 'primeng/image';
import { TagModule } from 'primeng/tag';
import { EmptyState } from '@shared/ui/state-views';
import { vocabularyLabel } from '@domain/repair-orders/resolution.vocabulary';
import type { RepairOrder } from '@domain/repair-orders/repair-order.model';

/** Rapport du technicien : etiquette structuree, texte libre, photos, message vocal. */
@Component({
  selector: 'app-order-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ImageModule, TagModule, EmptyState],
  styles: `
    .labels {
      display: flex;
      flex-wrap: wrap;
      gap: 0.375rem;
      margin-bottom: 0.5rem;
    }
    .text {
      font-size: 0.875rem;
      line-height: 1.5;
      white-space: pre-line;
      margin: 0 0 0.75rem;
    }
    .photos {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    .photos ::ng-deep img {
      width: 8rem;
      height: 5.5rem;
      object-fit: cover;
      border-radius: var(--p-content-border-radius);
      border: 1px solid var(--p-content-border-color);
    }
    audio {
      width: 100%;
      max-width: 24rem;
    }
    .caption {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.25rem;
    }
  `,
  template: `
    @if (hasContent()) {
      <div class="labels">
        @if (verdict(); as v) {
          <p-tag [value]="v.label" [severity]="v.severity" />
        }
        @for (label of labels(); track label) {
          <p-tag [value]="label" severity="info" />
        }
      </div>
      @if (order().report) {
        <p class="text">{{ order().report }}</p>
      }
      @if (order().photos.length) {
        <div class="caption">Photos ({{ order().photos.length }})</div>
        <div class="photos">
          @for (photo of order().photos; track photo; let i = $index) {
            <p-image [src]="photo" [alt]="'Photo ' + (i + 1) + ' de l’intervention'" [preview]="true" />
          }
        </div>
      }
      @if (order().audioUrl) {
        <div class="caption">Message vocal</div>
        <audio controls preload="none" [src]="order().audioUrl" aria-label="Message vocal du technicien"></audio>
      }
    } @else {
      <app-empty-state icon="pi pi-file-edit" message="Aucun rapport — intervention en cours ou non documentée." />
    }
  `,
})
export class OrderReport {
  readonly order = input.required<RepairOrder>();

  /** `feedbackType` historique : une vraie panne, une maintenance preventive, ou une des fausses alertes. */
  protected readonly verdict = computed(() => {
    const feedback = this.order().feedbackType;
    if (!feedback) return null;
    if (feedback === 'TRUE_POSITIVE') return { label: 'Vraie panne', severity: 'danger' as const };
    if (feedback === 'PREVENTIVE') return { label: 'Préventif', severity: 'info' as const };
    return { label: 'Fausse alerte', severity: 'secondary' as const };
  });

  protected readonly labels = computed(() => {
    const order = this.order();
    return [
      order.actionTaken && order.actionTaken !== 'NotApplicable' ? `Action : ${vocabularyLabel(order.actionTaken)}` : null,
      order.component && order.component !== 'NotApplicable' ? `Composant : ${vocabularyLabel(order.component)}` : null,
      order.rootCause && order.rootCause !== 'NotApplicable' ? `Cause : ${vocabularyLabel(order.rootCause)}` : null,
    ].filter((label): label is string => label !== null);
  });

  protected readonly hasContent = computed(() => {
    const order = this.order();
    return !!(order.report || order.photos.length || order.audioUrl || order.feedbackType || this.labels().length);
  });
}
