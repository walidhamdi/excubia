import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TableModule } from 'primeng/table';
import type { MachineKpi, TechnicianKpi } from '@domain/analytics/analytics.model';
import { StatusTag } from '@shared/ui/status-tag';
import { MinutesPipe } from '@shared/pipes/duration.pipe';

/*
 * Tableaux d'agregats : quelques dizaines de lignes au plus, calculees par le
 * serveur. Tri cote client (p-table), sans pagination.
 */
const TABLE_STYLES = `
  :host { display: block; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .strong { font-weight: 600; }
  .muted { color: var(--p-text-muted-color); }
  .warn { color: var(--p-orange-500); }
  .danger { color: var(--p-red-500); }
  .empty { text-align: center; padding: 1.5rem; color: var(--p-text-muted-color); }
`;

@Component({
  selector: 'app-machine-kpi-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TableModule, StatusTag, MinutesPipe],
  styles: TABLE_STYLES,
  template: `
    <p-table
      [value]="rows()"
      dataKey="machineId"
      size="small"
      sortField="downtimeMinutes"
      [sortOrder]="-1"
      [scrollable]="true"
    >
      <ng-template #header>
        <tr data-tour="machine-table-head">
          <th scope="col" pSortableColumn="machineName">
            Machine <p-sortIcon field="machineName" />
          </th>
          <th scope="col" pSortableColumn="zone">Zone <p-sortIcon field="zone" /></th>
          <th scope="col" class="num" pSortableColumn="repairOrders">
            Ordres <p-sortIcon field="repairOrders" />
          </th>
          <th scope="col" class="num" pSortableColumn="downtimeMinutes">
            Arrêt total <p-sortIcon field="downtimeMinutes" />
          </th>
          <th scope="col" class="num" pSortableColumn="mttrMinutes">
            MTTR <p-sortIcon field="mttrMinutes" />
          </th>
          <th scope="col">Statut</th>
        </tr>
      </ng-template>
      <ng-template #body let-m>
        <tr>
          <td class="strong">{{ m.machineName }}</td>
          <td class="muted">{{ m.zone ?? '—' }}</td>
          <td class="num">{{ m.repairOrders }}</td>
          <td class="num" [class.danger]="m.downtimeMinutes > 120">
            {{ m.downtimeMinutes | minutes }}
          </td>
          <td class="num" [class.warn]="m.mttrMinutes > 30">{{ m.mttrMinutes | minutes }}</td>
          <td data-tour="machine-row-status"><app-status-tag kind="machine" [value]="m.status" /></td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="6" class="empty">Aucun ordre sur la période.</td>
        </tr>
      </ng-template>
    </p-table>
  `,
})
export class MachineKpiTable {
  readonly machines = input.required<readonly MachineKpi[]>();
  /** p-table trie en place : copie a la frontiere. */
  protected readonly rows = computed(() => [...this.machines()]);
}

@Component({
  selector: 'app-technician-kpi-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TableModule, MinutesPipe],
  styles: TABLE_STYLES,
  template: `
    <p-table
      [value]="rows()"
      dataKey="userId"
      size="small"
      sortField="mttrMinutes"
      [sortOrder]="1"
      [scrollable]="true"
    >
      <ng-template #header>
        <tr data-tour="tech-table-head">
          <th scope="col" pSortableColumn="userName">Technicien <p-sortIcon field="userName" /></th>
          <th scope="col" pSortableColumn="zone">Zone <p-sortIcon field="zone" /></th>
          <th scope="col" class="num" pSortableColumn="repairOrders">
            Ordres <p-sortIcon field="repairOrders" />
          </th>
          <th scope="col" class="num" pSortableColumn="resolved">
            Résolus <p-sortIcon field="resolved" />
          </th>
          <th scope="col" class="num" pSortableColumn="mttrMinutes">
            MTTR <p-sortIcon field="mttrMinutes" />
          </th>
          <th scope="col" class="num" pSortableColumn="successRate">
            Réussite <p-sortIcon field="successRate" />
          </th>
          <th scope="col" class="num" pSortableColumn="inconsistencies">
            Incohérences <p-sortIcon field="inconsistencies" />
          </th>
        </tr>
      </ng-template>
      <ng-template #body let-t>
        <tr>
          <td class="strong">{{ t.userName }}</td>
          <td class="muted">{{ t.zone ?? '—' }}</td>
          <td class="num">{{ t.repairOrders }}</td>
          <td class="num">{{ t.resolved }}</td>
          <td class="num" [class.warn]="t.mttrMinutes > 30">{{ t.mttrMinutes | minutes }}</td>
          <td
            data-tour="tech-row-success"
            class="num"
            [class.warn]="t.successRate < 90 && t.successRate >= 70"
            [class.danger]="t.successRate < 70"
          >
            {{ t.successRate }} %
          </td>
          <td data-tour="tech-row-inconsistencies" class="num" [class.danger]="t.inconsistencies > 0">{{ t.inconsistencies }}</td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="7" class="empty">Aucun ordre affecté sur la période.</td>
        </tr>
      </ng-template>
    </p-table>
  `,
})
export class TechnicianKpiTable {
  readonly technicians = input.required<readonly TechnicianKpi[]>();
  protected readonly rows = computed(() => [...this.technicians()]);
}
