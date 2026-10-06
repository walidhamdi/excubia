import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MinutesPipe } from '@shared/pipes/duration.pipe';
import type { KnowledgeEntry } from '@domain/knowledge/knowledge.model';

const VIRTUAL_THRESHOLD = 100;

/** Liste dense des fiches, triee par occurrences (ordre serveur). Presentationnel. */
@Component({
  selector: 'app-knowledge-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TableModule, TagModule, MinutesPipe],
  styles: `
    a {
      color: var(--p-text-color);
      font-weight: 600;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
    .code {
      font-family: ui-monospace, monospace;
      color: var(--p-red-500);
      font-weight: 700;
      white-space: nowrap;
    }
    .muted {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
  template: `
    <p-table
      [value]="rows()"
      [loading]="loading()"
      dataKey="id"
      size="small"
      [virtualScroll]="virtual()"
      [virtualScrollItemSize]="52"
      [scrollHeight]="virtual() ? '65vh' : undefined"
      [tableStyle]="{ 'min-width': '44rem' }"
    >
      <ng-template #header>
        <tr>
          <th scope="col" data-tour="kb-col-code">Code</th>
          <th scope="col" data-tour="kb-col-title">Fiche</th>
          <th scope="col" data-tour="kb-col-machine">Machine</th>
          <th scope="col" class="num" data-tour="kb-col-occurrences">Occurrences</th>
          <th scope="col" class="num" data-tour="kb-col-solutions">Solutions</th>
          <th scope="col" class="num" data-tour="kb-col-avg-time">Temps moyen</th>
        </tr>
      </ng-template>
      <ng-template #body let-entry>
        <tr style="height: 52px">
          <td class="code">#{{ entry.errorCode }}</td>
          <td>
            <a data-tour="kb-row-title" [routerLink]="[entry.id]">{{ entry.title }}</a>
            @if (entry.validatedBy) {
              <p-tag data-tour="kb-validated" value="Validée" severity="success" />
            }
          </td>
          <td>
            {{ entry.brand ?? '—' }}
            @if (entry.machineType) {
              <div class="muted">{{ entry.machineType }}</div>
            }
          </td>
          <td class="num">{{ entry.occurrences }}</td>
          <td class="num">{{ entry.solutions.length }}</td>
          <td class="num">{{ entry.avgRepairTime | minutes }}</td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="6" style="text-align: center; padding: 2rem">{{ emptyMessage() }}</td>
        </tr>
      </ng-template>
    </p-table>
  `,
})
export class KnowledgeTable {
  readonly entries = input.required<readonly KnowledgeEntry[]>();
  readonly loading = input(false);
  readonly emptyMessage = input('Aucune fiche.');

  protected readonly rows = computed(() => [...this.entries()]);
  protected readonly virtual = computed(() => this.rows().length > VIRTUAL_THRESHOLD);
}
