import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Machine } from '@domain/machines/machine.model';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';

/**
 * Machines en veille — INFORMATIF : reveil et prolongation se font depuis la
 * fiche machine. Une veille dont l'echeance est depassee (le serveur attend une
 * confirmation de reveil) passe en tete, en rouge.
 */
@Component({
  selector: 'app-sleep-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RelativeTimePipe],
  host: { role: 'status', '[class.pending]': 'pendingCount() > 0' },
  styles: `
    :host {
      display: flex;
      gap: 0.75rem;
      align-items: flex-start;
      flex-wrap: wrap;
      padding: 0.625rem 0.875rem;
      margin-bottom: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-left: 3px solid var(--p-orange-400);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      font-size: 0.8125rem;
    }
    :host(.pending) {
      border-left-color: var(--p-red-500);
    }
    .title {
      font-weight: 600;
    }
    :host(.pending) .title {
      color: var(--p-red-500);
    }
    ul {
      list-style: none;
      margin: 0.375rem 0 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.375rem;
    }
    a {
      display: inline-block;
      padding: 0.125rem 0.5rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      color: inherit;
      text-decoration: none;
    }
    a:hover {
      border-color: var(--p-primary-color);
    }
    a.late {
      border-color: var(--p-red-400);
      color: var(--p-red-500);
      font-weight: 600;
    }
    .when {
      color: var(--p-text-muted-color);
    }
    a.late .when {
      color: inherit;
    }
  `,
  template: `
    <i class="pi pi-moon" aria-hidden="true"></i>
    <div>
      <div class="title">
        {{ sorted().length }} machine(s) en veille
        @if (pendingCount() > 0) {
          — {{ pendingCount() }} réveil(s) en attente de confirmation
        }
      </div>
      <ul>
        @for (m of sorted(); track m.id) {
          <li>
            <a [routerLink]="['/machines', m.id]" [class.late]="m.sleep?.wakePending">
              {{ m.name }}
              <span class="when">
                @if (m.sleep?.wakePending) {
                  · réveil en attente
                } @else if (m.sleep?.expectedEndAt) {
                  · fin {{ m.sleep?.expectedEndAt | relativeTime }}
                } @else {
                  · manuelle
                }
              </span>
            </a>
          </li>
        }
      </ul>
    </div>
  `,
})
export class SleepBanner {
  /** Machines dont `sleep` n'est pas null. */
  readonly machines = input.required<readonly Machine[]>();

  protected readonly sorted = computed(() =>
    [...this.machines()].sort(
      (a, b) => Number(!!b.sleep?.wakePending) - Number(!!a.sleep?.wakePending),
    ),
  );
  protected readonly pendingCount = computed(
    () => this.machines().filter((m) => m.sleep?.wakePending).length,
  );
}
