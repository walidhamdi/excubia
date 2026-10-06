import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { NotificationService } from '@core/errors/notification.service';
import { TourButton } from '@core/tour/tour-button';
import { PageHeader } from '@shared/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import type { Company, CreateCompanyCommand, UpdateCompanyCommand } from '@domain/companies/company.model';
import { CompanyList } from '../../components/company-list/company-list';
import { CreateCompanyDialog } from '../../components/create-company-dialog/create-company-dialog';
import { EditCompanyDialog } from '../../components/edit-company-dialog/edit-company-dialog';
import { CompaniesStore } from '../../companies.store';
import { buildCompaniesTourSteps } from '../../companies-tour.steps';

/**
 * Societes clientes — CONTENEUR, surface plateforme (SUPER_ADMIN).
 *
 * Seul endroit d'ou nait un CLIENT_ADMIN : le serveur cree la societe et son
 * premier administrateur dans une meme transaction.
 */
@Component({
  selector: 'app-companies-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    PageHeader,
    EmptyState,
    ErrorState,
    LoadingState,
    CompanyList,
    CreateCompanyDialog,
    EditCompanyDialog,
    TourButton,
  ],
  providers: [CompaniesStore],
  styles: `
    .toolbar {
      margin-bottom: 0.75rem;
    }
    .toolbar p-iconfield,
    .toolbar input {
      width: 100%;
      max-width: 22rem;
    }
  `,
  template: `
    <app-page-header
      title="Sociétés clientes"
      [subtitle]="store.entities().length + ' société(s) — création réservée au super-admin'"
    >
      <app-tour-button tourId="companies" [steps]="tourSteps" [ready]="!store.loading()" />
      @if (canCreate()) {
        <p-button data-tour="companies-create" label="Créer un client" icon="pi pi-plus" (onClick)="openCreate()" />
      }
    </app-page-header>

    <div class="toolbar">
      <p-iconfield data-tour="companies-search">
        <p-inputicon styleClass="pi pi-search" />
        <input
          pInputText
          type="search"
          placeholder="Rechercher une société"
          aria-label="Rechercher une société"
          [value]="store.search()"
          (input)="store.setSearch($any($event.target).value)"
        />
      </p-iconfield>
    </div>

    @if (store.loading() && !store.entities().length) {
      <app-loading-state [rows]="3" />
    } @else if (store.failure() && !store.entities().length) {
      <app-error-state [message]="store.failure()!.message" (retry)="store.load()" />
    } @else if (!store.filtered().length) {
      <app-empty-state
        icon="pi pi-building"
        [message]="store.search() ? 'Aucune société ne correspond.' : 'Aucune société. Créez votre premier client.'"
      />
    } @else {
      <app-company-list
        [companies]="store.filtered()"
        [activeCompanyId]="tenant.activeCompanyId()"
        [canUpdate]="canUpdate()"
        [canRotate]="canRotate()"
        [busy]="store.saving()"
        (piloted)="tenant.selectCompany($event)"
        (edit)="openEdit($event)"
        (rotate)="rotate($event)"
        (copy)="copyToken($event)"
      />
    }

    <app-create-company-dialog
      [visible]="createOpen()"
      [saving]="store.saving()"
      [created]="store.lastCreated()"
      [failureMessage]="createOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="create($event)"
      (piloted)="pilotAndClose($event)"
      (close)="createOpen.set(false)"
    />

    <app-edit-company-dialog
      [visible]="editOpen()"
      [company]="editedCompany()"
      [saving]="store.saving()"
      [failureMessage]="editOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="update($event)"
      (close)="editOpen.set(false)"
    />
  `,
})
export class CompaniesPage {
  protected readonly store = inject(CompaniesStore);
  protected readonly tenant = inject(TenantFacade);
  private readonly passwordConfirm = inject(PasswordConfirmService);
  private readonly notifications = inject(NotificationService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('company:create');
  protected readonly canUpdate = this.permissions.can('company:update');
  protected readonly canRotate = this.permissions.can('company:rotate-enrollment-token');

  protected readonly createOpen = signal(false);
  protected readonly tourSteps = buildCompaniesTourSteps;
  protected readonly editOpen = signal(false);
  protected readonly editedCompany = signal<Company | null>(null);

  private readonly list = viewChild(CompanyList);

  protected openCreate(): void {
    this.store.resetForm();
    this.createOpen.set(true);
  }

  protected openEdit(company: Company): void {
    this.store.resetForm();
    this.editedCompany.set(company);
    this.editOpen.set(true);
  }

  /** Le dialogue reste ouvert apres succes : il bascule sur l'affichage du jeton. */
  protected async create(command: CreateCompanyCommand): Promise<void> {
    await this.store.create(command);
  }

  protected async update(command: UpdateCompanyCommand): Promise<void> {
    if (await this.store.update(command)) this.editOpen.set(false);
  }

  protected pilotAndClose(companyId: string): void {
    this.tenant.selectCompany(companyId);
    this.createOpen.set(false);
  }

  protected async rotate(company: Company): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: "Régénérer le jeton d'enrôlement",
      message: `L'ancien jeton de « ${company.name} » cessera immédiatement de fonctionner : tout Jetson qui le détient devra être reconfiguré.`,
      confirmLabel: 'Régénérer',
    });
    if (confirmed && (await this.store.rotateEnrollmentToken(company.id))) this.list()?.reveal(company.id);
  }

  protected async copyToken(company: Company): Promise<void> {
    try {
      await navigator.clipboard.writeText(company.enrollmentToken);
      this.notifications.success(`Jeton de « ${company.name} » copié.`);
    } catch {
      // Contexte non securise (HTTP hors localhost) : l'API presse-papiers est absente.
      this.notifications.warn('Copie impossible dans ce navigateur : affichez le jeton et copiez-le à la main.');
    }
  }
}
