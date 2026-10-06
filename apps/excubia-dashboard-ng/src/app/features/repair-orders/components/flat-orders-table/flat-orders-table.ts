import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState } from '@shared/ui/state-views';
import type { RepairOrder } from '@domain/repair-orders/repair-order.model';

/** Au-dela, defilement virtuel plutot que pagination : un seul DOM de ~20 lignes. */
const VIRTUAL_THRESHOLD = 100;

/**
 * Vue plate — presentationnelle. Tri client sur des champs deja aplatis par
 * le mapper (`machineName`, `priorityRank`…) : trier sur la priorite TEXTE
 * rangerait « CRITICAL » avant « LOW » par hasard alphabetique, pas par gravite.
 */
@Component({
  selector: 'app-flat-orders-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, TableModule, StatusTag, EmptyState],
  styles: `
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .problem {
      max-width: 22rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    a {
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
    <p-table
      [value]="tableRows()"
      [loading]="loading()"
      dataKey="id"
      size="small"
      sortField="createdAt"
      [sortOrder]="-1"
      [rowTrackBy]="trackById"
      [paginator]="!virtual()"
      [rows]="25"
      [virtualScroll]="virtual()"
      [virtualScrollItemSize]="46"
      [scrollable]="virtual()"
      [scrollHeight]="virtual() ? '65vh' : ''"
    >
      <ng-template #header>
        <tr>
          <th scope="col" pSortableColumn="machineName">Machine <p-sortIcon field="machineName" /></th>
          <th scope="col" pSortableColumn="errorCode">Problème <p-sortIcon field="errorCode" /></th>
          <th scope="col" pSortableColumn="priorityRank">Priorité <p-sortIcon field="priorityRank" /></th>
          <th scope="col" pSortableColumn="status">Statut <p-sortIcon field="status" /></th>
          <th scope="col" class="hide-sm" pSortableColumn="assigneeName">Technicien <p-sortIcon field="assigneeName" /></th>
          <th scope="col" class="hide-sm" pSortableColumn="createdAt">Créé le <p-sortIcon field="createdAt" /></th>
        </tr>
      </ng-template>
      <ng-template #body let-order>
        <tr style="height: 46px">
          <td data-tour="ro-flat-machine">
            <a [routerLink]="['/repair-orders', order.id]" queryParamsHandling="preserve">{{ order.machineName }}</a>
            <div class="muted">{{ order.zone ?? '—' }}</div>
          </td>
          <td data-tour="ro-flat-problem">
            <div class="problem">
              {{ order.errorCode ? '#' + order.errorCode + ' — ' : '' }}{{ order.description ?? '—' }}
            </div>
          </td>
          <td data-tour="ro-flat-priority"><app-status-tag kind="priority" [value]="order.priority" /></td>
          <td data-tour="ro-flat-status"><app-status-tag kind="ticket" [value]="order.status" /></td>
          <td class="hide-sm" data-tour="ro-flat-assignee">{{ order.assigneeName || '—' }}</td>
          <td class="hide-sm muted" data-tour="ro-flat-created">{{ order.createdAt | date: 'short' }}</td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="6"><app-empty-state message="Aucun ordre de réparation ne correspond à ces filtres." /></td>
        </tr>
      </ng-template>
    </p-table>
  `,
})
export class FlatOrdersTable {
  readonly rows = input.required<readonly RepairOrder[]>();
  readonly loading = input(false);

  protected readonly tableRows = computed(() => [...this.rows()]);
  protected readonly virtual = computed(() => this.rows().length > VIRTUAL_THRESHOLD);
  protected readonly trackById = (_: number, order: RepairOrder) => order.id;
}
