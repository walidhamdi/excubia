import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { CompanySwitcher } from '../company-switcher/company-switcher';
import type { CompanyRef } from '@core/models/company-ref.model';
import type { AuthenticatedUser } from '@core/models/authenticated-user.model';
import { ROLE_LABELS } from '@core/models/role.model';

/**
 * Barre superieure — presentationnel.
 *
 * Le selecteur de societe n'apparait que si on lui fournit des societes : un
 * CLIENT_ADMIN, verrouille sur la sienne, n'a aucun choix a faire et voit
 * simplement son nom. La decision est prise par le conteneur.
 */
@Component({
  selector: 'app-topbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TagModule, CompanySwitcher],
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.75rem 1.25rem;
      border-bottom: 1px solid var(--p-content-border-color);
      background: var(--p-content-background);
    }
    .identity {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .identity__name {
      font-size: 0.875rem;
      font-weight: 600;
    }
    .identity__meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    <div class="identity">
      @if (showCompanySwitcher()) {
        <app-company-switcher
          [companies]="companies()"
          [selectedId]="activeCompanyId()"
          (selected)="companySelected.emit($event)"
        />
      } @else if (user()?.company; as company) {
        <p-tag [value]="company.name" severity="info" />
      }
    </div>

    <div class="identity">
      <div>
        <div class="identity__name">{{ user()?.name }}</div>
        <div class="identity__meta">{{ roleLabel() }}</div>
      </div>
      <p-button
        icon="pi pi-sign-out"
        severity="secondary"
        [text]="true"
        ariaLabel="Se deconnecter"
        (onClick)="logout.emit()"
      />
    </div>
  `,
})
export class Topbar {
  readonly user = input.required<AuthenticatedUser | null>();
  readonly companies = input.required<readonly CompanyRef[]>();
  readonly activeCompanyId = input.required<string | null>();
  readonly showCompanySwitcher = input.required<boolean>();

  readonly companySelected = output<string | null>();
  readonly logout = output<void>();

  protected roleLabel(): string {
    const role = this.user()?.role;
    return role ? ROLE_LABELS[role] : '';
  }
}
