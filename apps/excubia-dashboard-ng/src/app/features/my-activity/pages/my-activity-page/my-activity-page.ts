import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { PageHeader } from '@shared/ui/page-header';
import { TourButton } from '@core/tour/tour-button';
import { StatCard } from '@shared/ui/stat-card';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { DurationPipe, formatDuration } from '@shared/pipes/duration.pipe';
import type { RepairOrder } from '@domain/repair-orders/repair-order.model';
import { orderDurations } from '@domain/repair-orders/repair-order.mapper';
import { MyActivityStore } from '../../my-activity.store';
import { buildMyActivityTourSteps } from '../../my-activity-tour.steps';

/**
 * Vue technicien : ce que j'ai en cours, ce qui m'est revenu, ce que j'ai
 * resolu. Chaque ligne mene au detail de l'ordre, qui ramene ici a la fermeture.
 */
@Component({
  selector: 'app-my-activity-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, ButtonModule, TableModule, PageHeader, TourButton, StatCard, StatusTag, EmptyState, ErrorState, LoadingState, DurationPipe],
  providers: [MyActivityStore],
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }
    section {
      margin-bottom: 1.5rem;
    }
    h2 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0 0 0.5rem;
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    .list li + li {
      border-top: 1px solid var(--p-content-border-color);
    }
    .list a {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      padding: 0.625rem 0.75rem;
      color: inherit;
      text-decoration: none;
    }
    .list a:hover,
    .list a:focus-visible {
      background: var(--p-content-hover-background);
    }
    .reopened {
      border-left: 3px solid var(--p-red-500);
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .tags {
      display: flex;
      gap: 0.375rem;
    }
    td a {
      color: var(--p-primary-color);
      font-weight: 600;
    }
    @media (max-width: 640px) {
      .hide-sm {
        display: none;
      }
    }
  `,
  template: `
    <app-page-header [title]="title()" [subtitle]="auth.user()?.roleName ?? null">
      <app-tour-button tourId="my-activity" [steps]="tourSteps" [ready]="!store.loading()" />
      <p-button data-tour="ma-refresh" icon="pi pi-refresh" severity="secondary" [text]="true" ariaLabel="Actualiser" (onClick)="store.load(null)" />
    </app-page-header>

    @if (store.failure() && !store.orders().length) {
      <app-error-state [message]="store.failure()!.message" (retry)="store.load(null)" />
    } @else if (store.loading() && !store.orders().length) {
      <app-loading-state [rows]="6" />
    } @else {
      <div class="stats">
        <app-stat-card data-tour="ma-stat-mine" label="Mes ordres" [value]="activity().mine.length" />
        <app-stat-card data-tour="ma-stat-progress" label="En cours" [value]="activity().inProgress.length" [tone]="activity().inProgress.length ? 'warn' : 'neutral'" />
        <app-stat-card data-tour="ma-stat-resolved" label="Résolus" [value]="activity().resolved.length" tone="success" />
        <app-stat-card data-tour="ma-stat-average" label="Résolution moyenne" [value]="averageLabel()" hint="Création → résolution" />
      </div>

      <section aria-labelledby="in-progress-title" data-tour="ma-in-progress">
        <h2 id="in-progress-title">En cours ({{ activity().inProgress.length }})</h2>
        @if (activity().inProgress.length) {
          <ul class="list">
            @for (order of activity().inProgress; track order.id) {
              <li data-tour="ma-in-progress-item">
                <a [routerLink]="['/repair-orders', order.id]" [state]="returnState">
                  <span>
                    <strong>{{ order.machineName }}</strong>
                    {{ order.errorCode ? ' #' + order.errorCode : '' }}
                    <div class="muted">{{ order.description ?? 'Sans description' }} · {{ order.createdAt | date: 'short' }}</div>
                  </span>
                  <span class="tags">
                    <app-status-tag kind="priority" [value]="order.priority" />
                    <app-status-tag kind="ticket" [value]="order.status" />
                  </span>
                </a>
              </li>
            }
          </ul>
        } @else {
          <app-empty-state icon="pi pi-check-circle" message="Aucune intervention en cours." />
        }
      </section>

      @if (activity().reopened.length) {
        <section aria-labelledby="reopened-title" data-tour="ma-reopened">
          <h2 id="reopened-title">Rouverts ({{ activity().reopened.length }})</h2>
          <ul class="list reopened">
            @for (order of activity().reopened; track order.id) {
              <li>
                <a [routerLink]="['/repair-orders', order.id]" [state]="returnState">
                  <span>
                    <strong>{{ order.machineName }}</strong>
                    {{ order.errorCode ? ' #' + order.errorCode : '' }}
                    <div class="muted">{{ order.reopenReason ?? 'Les capteurs détectent toujours le problème.' }}</div>
                  </span>
                  <app-status-tag kind="priority" [value]="order.priority" />
                </a>
              </li>
            }
          </ul>
        </section>
      }

      <section aria-labelledby="history-title" data-tour="ma-history">
        <h2 id="history-title">Historique des interventions ({{ activity().resolved.length }})</h2>
        <p-table [value]="history()" size="small" [paginator]="history().length > 10" [rows]="10" dataKey="id" [rowTrackBy]="trackById">
          <ng-template #header>
            <tr>
              <th scope="col">Machine</th>
              <th scope="col" class="hide-sm">Problème</th>
              <th scope="col">Statut</th>
              <th scope="col" class="hide-sm">Résolu le</th>
              <th scope="col">Durée</th>
            </tr>
          </ng-template>
          <ng-template #body let-row>
            <tr>
              <td data-tour="ma-history-machine"><a [routerLink]="['/repair-orders', row.id]" [state]="returnState">{{ row.machineName }}</a></td>
              <td class="hide-sm" data-tour="ma-history-problem">{{ row.errorCode ? '#' + row.errorCode + ' — ' : '' }}{{ row.report ?? row.description ?? '—' }}</td>
              <td data-tour="ma-history-status">
                <app-status-tag kind="ticket" [value]="row.status" />
                @if (row.inconsistencyDetected) {
                  <span class="muted"> · incohérence</span>
                }
              </td>
              <td class="hide-sm muted" data-tour="ma-history-resolved">{{ row.resolvedAt | date: 'short' }}</td>
              <td data-tour="ma-history-duration">{{ row.totalSeconds | duration }}</td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="5"><app-empty-state message="Aucune intervention résolue." /></td></tr>
          </ng-template>
        </p-table>
      </section>
    }
  `,
})
export class MyActivityPage {
  protected readonly store = inject(MyActivityStore);
  protected readonly auth = inject(AuthFacade);

  /** Le detail ramene ici a la fermeture (liste blanche dans le detail). */
  protected readonly returnState = { returnTo: '/my-activity' };

  protected readonly activity = this.store.activity;
  protected readonly title = computed(() => `Mon activité${this.auth.user() ? ' — ' + this.auth.user()!.name : ''}`);
  protected readonly averageLabel = computed(() => formatDuration(this.activity().averageResolutionSeconds));

  protected readonly history = computed(() =>
    this.activity().resolved.map((order) => ({
      ...order,
      totalSeconds: orderDurations(order).totalSeconds,
    })),
  );
  protected readonly tourSteps = buildMyActivityTourSteps;
  protected readonly trackById = (_: number, order: RepairOrder) => order.id;
}
