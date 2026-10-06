import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { PaginatorModule, type PaginatorState } from 'primeng/paginator';
import { StatusTag } from '@shared/ui/status-tag';
import { EmptyState, LoadingState } from '@shared/ui/state-views';
import type { GroupedOrdersPage, OrderGroup } from '@domain/repair-orders/repair-order.model';
import type { MachineOrdersEntry } from '../../repair-orders.store';
import { PAGE_SIZES } from '../../repair-orders-query';

/**
 * Vue groupee par machine — presentationnelle.
 *
 * Niveau 1 : agregats calcules par le serveur. Niveau 2 (deplie) : les ordres
 * de la machine, fournis par le store. Rien n'est fusionne : chaque ordre
 * garde sa ligne, et `totalOrders` permet de le verifier.
 */
@Component({
  selector: 'app-grouped-orders-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, TableModule, ButtonModule, PaginatorModule, StatusTag, EmptyState, LoadingState],
  styles: `
    .machine {
      font-weight: 600;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .preview {
      max-width: 22rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .code {
      font-family: monospace;
      font-size: 0.8125rem;
    }
    .nested {
      padding: 0.25rem 0 0.5rem 2.5rem;
    }
    .nested table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.8125rem;
    }
    .nested th,
    .nested td {
      text-align: left;
      padding: 0.375rem 0.5rem;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .nested th {
      color: var(--p-text-muted-color);
      font-weight: 500;
    }
    .nested a {
      color: var(--p-primary-color);
    }
    .error {
      color: var(--p-red-500);
      font-size: 0.8125rem;
    }
    @media (max-width: 640px) {
      .hide-sm {
        display: none;
      }
      .nested {
        padding-left: 0;
      }
    }
  `,
  template: `
    <p-table
      [value]="groups()"
      dataKey="machineId"
      [expandedRowKeys]="expandedKeys()"
      [loading]="loading()"
      size="small"
      [rowTrackBy]="trackByMachine"
    >
      <ng-template #header>
        <tr>
          <th scope="col" style="width: 3rem"><span class="p-hidden-accessible">Déplier</span></th>
          <th scope="col">Machine</th>
          <th scope="col">Ordres</th>
          <th scope="col">Priorité max.</th>
          <th scope="col" class="hide-sm">Dernier problème</th>
          <th scope="col" class="hide-sm">Dernier ordre</th>
        </tr>
      </ng-template>
      <ng-template #body let-group let-expanded="expanded">
        <tr>
          <td data-tour="ro-row-expand">
            <p-button
              [icon]="expanded ? 'pi pi-chevron-down' : 'pi pi-chevron-right'"
              [text]="true"
              [rounded]="true"
              size="small"
              severity="secondary"
              [ariaLabel]="(expanded ? 'Replier' : 'Déplier') + ' les ordres de ' + group.machineName"
              [attr.aria-expanded]="expanded"
              (onClick)="toggle.emit(group.machineId)"
            />
          </td>
          <td data-tour="ro-row-machine">
            <div class="machine">{{ group.machineName }}</div>
            <div class="muted">{{ group.zone ?? '—' }}</div>
          </td>
          <td data-tour="ro-row-count">{{ group.count }}</td>
          <td data-tour="ro-row-priority"><app-status-tag kind="priority" [value]="group.highestPriority" /></td>
          <td class="hide-sm" data-tour="ro-row-latest">
            @if (group.latestErrorCode) {
              <span class="code">#{{ group.latestErrorCode }}</span>
            }
            <div class="preview muted">{{ group.latestPreview ?? '—' }}</div>
          </td>
          <td class="hide-sm muted" data-tour="ro-row-date">{{ group.latestCreatedAt | date: 'short' }}</td>
        </tr>
      </ng-template>
      <ng-template #expandedrow let-group>
        <tr>
          <td colspan="6">
            <div class="nested">
              @let entry = machineOrders()[group.machineId];
              @if (!entry || (entry.loading && !entry.orders.length)) {
                <app-loading-state [rows]="2" />
              } @else if (entry.failure) {
                <span class="error" role="alert">{{ entry.failure }}</span>
              } @else if (!entry.orders.length) {
                <app-empty-state message="Aucun ordre ne correspond aux filtres pour cette machine." />
              } @else {
                <table>
                  <caption class="p-hidden-accessible">Ordres de {{ group.machineName }}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Statut</th>
                      <th scope="col">Priorité</th>
                      <th scope="col">Problème</th>
                      <th scope="col" class="hide-sm">Technicien</th>
                      <th scope="col" class="hide-sm">Créé le</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (order of entry.orders; track order.id) {
                      <tr>
                        <td><app-status-tag kind="ticket" [value]="order.status" /></td>
                        <td><app-status-tag kind="priority" [value]="order.priority" /></td>
                        <td>
                          <a [routerLink]="['/repair-orders', order.id]" queryParamsHandling="preserve">
                            {{ order.errorCode ? '#' + order.errorCode + ' — ' : '' }}{{ order.description ?? 'Sans description' }}
                          </a>
                        </td>
                        <td class="hide-sm">{{ order.assigneeName || '—' }}</td>
                        <td class="hide-sm muted">{{ order.createdAt | date: 'short' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            </div>
          </td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="6"><app-empty-state message="Aucun ordre de réparation ne correspond à ces filtres." /></td>
        </tr>
      </ng-template>
    </p-table>

    @if (page(); as current) {
      <p-paginator
        data-tour="ro-paginator"
        [first]="current.page * current.pageSize"
        [rows]="current.pageSize"
        [totalRecords]="current.totalGroups"
        [rowsPerPageOptions]="pageSizes"
        (onPageChange)="onPage($event)"
      />
    }
  `,
})
export class GroupedOrdersTable {
  readonly page = input<GroupedOrdersPage | null>(null);
  readonly loading = input(false);
  readonly expandedKeys = input<Readonly<Record<string, boolean>>>({});
  readonly machineOrders = input<Readonly<Record<string, MachineOrdersEntry>>>({});

  readonly toggle = output<string>();
  readonly pageChange = output<{ page: number; pageSize: number }>();

  protected readonly pageSizes = [...PAGE_SIZES];
  /** p-table attend un tableau mutable ; copie a la frontiere. */
  protected readonly groups = computed(() => [...(this.page()?.groups ?? [])]);
  protected readonly trackByMachine = (_: number, group: OrderGroup) => group.machineId;

  protected onPage(event: PaginatorState): void {
    this.pageChange.emit({ page: event.page ?? 0, pageSize: event.rows ?? this.page()?.pageSize ?? 25 });
  }
}
