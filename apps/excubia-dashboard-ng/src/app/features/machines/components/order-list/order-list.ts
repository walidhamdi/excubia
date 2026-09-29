import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { MachineRepairOrder } from '@domain/machines/machine-detail.model';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState } from '@shared/ui/state-views';

/** Ordres de reparation d'une machine, chacun menant a sa fiche — presentationnel. */
@Component({
  selector: 'app-order-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, StatusTag, EmptyState],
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
      border-bottom: 1px solid var(--p-content-border-color);
    }
    a {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding: 0.5rem 0.25rem;
      color: inherit;
      text-decoration: none;
      font-size: 0.8125rem;
    }
    a:hover,
    a:focus-visible {
      background: var(--p-content-hover-background);
    }
    .code {
      font-weight: 700;
      color: var(--p-red-500);
    }
    .text {
      flex: 1;
      min-width: 8rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    time {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
      white-space: nowrap;
    }
  `,
  template: `
    @if (orders().length === 0) {
      <app-empty-state icon="pi pi-check-circle" [message]="emptyMessage()" />
    } @else {
      <ul>
        @for (order of orders(); track order.id) {
          <li>
            <a [routerLink]="['/repair-orders', order.id]">
              @if (order.errorCode) {
                <span class="code">#{{ order.errorCode }}</span>
              }
              <span class="text">{{ order.description || 'Sans description' }}</span>
              <app-status-tag kind="priority" [value]="order.priority" />
              <app-status-tag kind="ticket" [value]="order.status" />
              <time>{{ order.createdAt | date: 'short' }}</time>
            </a>
          </li>
        }
      </ul>
    }
  `,
})
export class OrderList {
  readonly orders = input.required<readonly MachineRepairOrder[]>();
  readonly emptyMessage = input('Aucun ordre ouvert.');
}
