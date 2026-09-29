import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { CompaniesFacade } from '../../facades/companies.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { CompanyList } from '../../components/company-list/company-list';
import { CreateCompanyDialog } from '../../components/create-company-dialog/create-company-dialog';
import type { CreateCompanyCommand } from '@domain/companies/company.model';

/**
 * Gestion des societes clientes — composant CONTENEUR, reserve au SUPER_ADMIN.
 *
 * C'est le seul endroit d'ou nait un CLIENT_ADMIN : le serveur cree la societe
 * et son premier administrateur dans une meme transaction.
 *
 * Le conteneur ne contient aucune logique metier — il relie les facades aux
 * composants de presentation. L'ouverture du dialogue est un etat de vue, donc
 * un signal local ; les societes sont une donnee serveur partagee, donc dans
 * le Store.
 */
@Component({
  selector: 'app-companies-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, CompanyList, CreateCompanyDialog],
  providers: [CompaniesFacade],
  styles: `
    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1.25rem;
    }
    h1 {
      font-size: 1.25rem;
      font-weight: 700;
      margin: 0;
    }
    .subtitle {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
  `,
  template: `
    <header class="page-header">
      <div>
        <h1>Societes clientes</h1>
        <div class="subtitle">
          {{ facade.companies().length }} societe(s) — creation reservee au super-admin
        </div>
      </div>
      <p-button label="Creer un client" icon="pi pi-plus" (onClick)="openCreateDialog()" />
    </header>

    <app-company-list
      [companies]="facade.companies()"
      [loading]="facade.loading()"
      [activeCompanyId]="tenant.activeCompanyId()"
      (piloted)="tenant.selectCompany($event)"
    />

    <app-create-company-dialog
      [visible]="createDialogOpen()"
      [saving]="facade.saving()"
      [created]="facade.lastCreated()"
      [failureMessage]="facade.failure()?.message ?? null"
      (submitted)="create($event)"
      (piloted)="pilotAndClose($event)"
      (close)="closeCreateDialog()"
    />
  `,
})
export class CompaniesPage {
  protected readonly facade = inject(CompaniesFacade);
  protected readonly tenant = inject(TenantFacade);

  protected readonly createDialogOpen = signal(false);

  constructor() {
    this.facade.load();
    // Le dialogue reste ouvert apres succes pour afficher le token
    // d'enrolement : c'est la seule occasion de le lire dans le flux de
    // creation.
    effect(() => {
      if (this.facade.lastCreated()) this.createDialogOpen.set(true);
    });
  }

  protected openCreateDialog(): void {
    this.facade.closeCreateDialog();
    this.createDialogOpen.set(true);
  }

  protected closeCreateDialog(): void {
    this.createDialogOpen.set(false);
    this.facade.closeCreateDialog();
  }

  protected create(command: CreateCompanyCommand): void {
    this.facade.create(command);
  }

  protected pilotAndClose(companyId: string): void {
    this.tenant.selectCompany(companyId);
    this.closeCreateDialog();
  }
}
