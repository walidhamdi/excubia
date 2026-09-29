import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type { Company } from '@domain/companies/company.model';

/**
 * Liste des societes — presentationnel.
 *
 * Le masquage du token d'enrolement est un etat purement visuel, local au
 * composant : il ne concerne aucune autre partie de l'application, n'a pas a
 * survivre a la navigation, et n'a donc rien a faire dans le Store. C'est
 * exactement le partage de responsabilite signals / NgRx.
 */
@Component({
  selector: 'app-company-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TableModule, ButtonModule, TagModule],
  styles: `
    code {
      font-size: 0.75rem;
      padding: 0.125rem 0.375rem;
      border-radius: var(--p-border-radius-sm);
      background: var(--p-content-hover-background);
    }
    .actions {
      display: flex;
      gap: 0.375rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <p-table
      [value]="rows()"
      [loading]="loading()"
      dataKey="id"
      styleClass="p-datatable-sm"
      [rowHover]="true"
    >
      <ng-template #header>
        <tr>
          <th>Societe</th>
          <th>Contenu</th>
          <th>Token d'enrolement</th>
          <th style="width: 14rem"></th>
        </tr>
      </ng-template>

      <ng-template #body let-company>
        <tr>
          <td>
            <div style="font-weight: 600">{{ company.name }}</div>
            <p-tag [value]="company.slug" severity="secondary" />
            @if (!company.isActive) {
              <p-tag value="INACTIVE" severity="danger" />
            }
          </td>
          <td>
            {{ company.counts.machines }} machine(s) · {{ company.counts.zones }} zone(s) ·
            {{ company.counts.users }} utilisateur(s)
          </td>
          <td>
            <code>{{ isRevealed(company.id) ? company.enrollmentToken : MASK }}</code>
            <p-button
              [label]="isRevealed(company.id) ? 'Masquer' : 'Afficher'"
              severity="secondary"
              [text]="true"
              size="small"
              (onClick)="toggleReveal(company.id)"
            />
          </td>
          <td>
            <div class="actions">
              <p-button
                [label]="company.id === activeCompanyId() ? 'Societe pilotee' : 'Piloter'"
                [severity]="company.id === activeCompanyId() ? 'success' : 'secondary'"
                [outlined]="true"
                size="small"
                (onClick)="piloted.emit(company.id === activeCompanyId() ? null : company.id)"
              />
            </div>
          </td>
        </tr>
      </ng-template>

      <ng-template #emptymessage>
        <tr>
          <td colspan="4" style="text-align: center; padding: 2rem">
            Aucune societe. Creez votre premier client.
          </td>
        </tr>
      </ng-template>
    </p-table>
  `,
})
export class CompanyList {
  readonly companies = input.required<readonly Company[]>();
  readonly loading = input<boolean>(false);
  readonly activeCompanyId = input<string | null>(null);
  readonly piloted = output<string | null>();

  protected readonly MASK = '••••••••-••••-••••-••••-••••••••••••';

  /** p-table attend un tableau mutable ; on copie a la frontiere. */
  protected readonly rows = computed(() => [...this.companies()]);

  private readonly revealed = signal<ReadonlySet<string>>(new Set());

  protected isRevealed(id: string): boolean {
    return this.revealed().has(id);
  }

  protected toggleReveal(id: string): void {
    this.revealed.update((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
}
