import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Indicateur chiffre compact : libelle, valeur, precision facultative. */
@Component({
  selector: 'app-stat-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    .label {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .value {
      font-size: 1.5rem;
      font-weight: 700;
      margin-top: 0.25rem;
      font-variant-numeric: tabular-nums;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.125rem;
    }
    :host(.tone-danger) .value {
      color: var(--p-red-500);
    }
    :host(.tone-warn) .value {
      color: var(--p-orange-500);
    }
    :host(.tone-success) .value {
      color: var(--p-green-600);
    }
  `,
  host: { '[class]': "'tone-' + tone()" },
  template: `
    <div class="label">{{ label() }}</div>
    <div class="value">{{ value() }}</div>
    @if (hint()) {
      <div class="hint">{{ hint() }}</div>
    }
  `,
})
export class StatCard {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly hint = input<string | null>(null);
  readonly tone = input<'neutral' | 'danger' | 'warn' | 'success'>('neutral');
}
