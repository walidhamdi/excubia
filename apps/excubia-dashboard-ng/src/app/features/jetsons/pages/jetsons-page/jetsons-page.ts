import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { MessageModule } from 'primeng/message';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { PageHeader } from '@shared/ui/page-header';
import { StatCard } from '@shared/ui/stat-card';
import { ErrorState } from '@shared/ui/state-views';
import type { DetectedJetson, Jetson } from '@domain/jetsons/jetsons.model';
import { JetsonsStore } from '../../jetsons.store';
import { JetsonTable } from '../../components/jetson-table';
import { DetectedJetsonsPanel } from '../../components/detected-jetsons-panel';
import { DeclareJetsonDialog, type DeclareJetsonForm } from '../../components/declare-jetson-dialog';
import { AdoptJetsonDialog, type AdoptJetsonForm } from '../../components/adopt-jetson-dialog';
import { EnrollmentTokenCard } from '../../components/enrollment-token-card';
import { removalMessage } from '../../jetson-labels';
import { TourButton } from '@core/tour/tour-button';
import { buildJetsonsTourSteps } from '../../jetsons-tour.steps';

/**
 * Flotte de boitiers — conteneur.
 *
 * Deux mouvements distincts, portes par deux permissions : l'ALLOCATION (a
 * quelle usine appartient le boitier) et l'AFFECTATION (quelle machine il
 * surveille). Ils se font dans le detail du boitier, `/jetsons/:id`.
 */
@Component({
  selector: 'app-jetsons-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    MessageModule,
    PageHeader,
    StatCard,
    ErrorState,
    JetsonTable,
    DetectedJetsonsPanel,
    DeclareJetsonDialog,
    AdoptJetsonDialog,
    EnrollmentTokenCard,
    TourButton,
  ],
  providers: [JetsonsStore],
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .toolbar {
      margin-bottom: 0.75rem;
    }
    .toolbar input {
      width: min(22rem, 100%);
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header title="Flotte de boîtiers" [subtitle]="subtitle()" data-tour="jetsons-header">
      <app-tour-button tourId="jetsons" [steps]="tourSteps" [ready]="tourReady()" />
      @if (canCreate()) {
        <p-button
          data-tour="jetsons-declare"
          label="Déclarer un boîtier"
          icon="pi pi-plus"
          (onClick)="openDeclare()"
        />
      }
    </app-page-header>

    @if (showEnrollmentToken()) {
      <app-enrollment-token-card [companyId]="isSuperAdmin() ? tenant.activeCompanyId() : null" />
    }

    @if (canSeeDetected() && store.detected().length) {
      <app-detected-jetsons-panel
        data-tour="jetsons-detected"
        [devices]="store.detected()"
        [canAdopt]="canAdopt() || canBind()"
        [canDismiss]="canAdopt()"
        [loading]="store.detectedLoading()"
        [busy]="store.saving()"
        (adopt)="openAdopt($event)"
        (dismiss)="store.dismiss($event)"
        (refresh)="store.loadDetected(null)"
      />
    }

    @if (store.listFailure(); as failure) {
      <!-- Une flotte qu'on n'a PAS pu lire n'est pas une flotte vide : pas de table. -->
      <app-error-state [message]="failure.message" (retry)="store.load(null)" />
    } @else {
      <div class="stats">
        <app-stat-card data-tour="jetsons-stat-total" label="Boîtiers" [value]="store.stats().total" />
        <app-stat-card
          data-tour="jetsons-stat-online"
          label="En ligne"
          [value]="store.stats().online"
          tone="success"
        />
        <app-stat-card data-tour="jetsons-stat-bound" label="En service" [value]="store.stats().bound" />
        <app-stat-card
          data-tour="jetsons-stat-unallocated"
          label="Non alloués"
          [value]="store.stats().unallocated"
          [tone]="store.stats().unallocated ? 'warn' : 'neutral'"
        />
      </div>

      <div class="toolbar">
        <p-iconfield>
          <p-inputicon styleClass="pi pi-search" />
          <input
            data-tour="jetsons-search"
            pInputText
            type="search"
            placeholder="Nom, matricule, machine, société…"
            aria-label="Rechercher un boîtier"
            [value]="store.search()"
            (input)="store.setSearch($any($event.target).value)"
          />
        </p-iconfield>
      </div>

      <app-jetson-table
        [jetsons]="store.filtered()"
        [loading]="store.loading()"
        [showCompany]="isSuperAdmin()"
        [canDelete]="canDelete()"
        [emptyMessage]="emptyMessage()"
        (remove)="confirmRemove($event)"
      />
    }

    <app-declare-jetson-dialog
      [visible]="declareOpen()"
      [saving]="store.saving()"
      [failureMessage]="store.failure()?.message ?? null"
      [declared]="store.declared()"
      [targetCompanyName]="tenant.activeCompanyId() ? tenant.activeCompanyName() : null"
      (submitted)="declare($event)"
      (close)="closeDeclare()"
    />

    <app-adopt-jetson-dialog
      [device]="adopting()"
      [companies]="canAllocate() ? tenant.selectableCompanies() : []"
      [defaultCompanyId]="tenant.activeCompanyId()"
      [saving]="store.saving()"
      [failureMessage]="store.failure()?.message ?? null"
      (submitted)="adopt($event)"
      (close)="adopting.set(null)"
    />
  `,
})
export class JetsonsPage {
  protected readonly store = inject(JetsonsStore);
  protected readonly tenant = inject(TenantFacade);
  protected readonly isSuperAdmin = inject(AuthFacade).isSuperAdmin;
  private readonly passwordConfirm = inject(PasswordConfirmService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('jetson:create');
  protected readonly canDelete = this.permissions.can('jetson:delete');
  protected readonly canAdopt = this.permissions.can('jetson:adopt');
  protected readonly canAllocate = this.permissions.can('jetson:allocate');
  protected readonly canReadDetected = this.permissions.can('jetson:read-detected');
  protected readonly canBind = this.permissions.can('jetson:bind-machine');
  /** SUPER_ADMIN : tous les detectes ; admin d'usine : ceux de son reseau. */
  protected readonly canSeeDetected = computed(() => this.canReadDetected() || this.canBind());
  /** Un SUPER_ADMIN n'a pas de societe : le jeton n'a de sens qu'une societe choisie. */
  protected readonly showEnrollmentToken = computed(
    () => this.canBind() && (!this.isSuperAdmin() || !!this.tenant.activeCompanyId()),
  );

  protected readonly declareOpen = signal(false);

  protected readonly tourSteps = buildJetsonsTourSteps;
  /** Table et detectes lus (ou en echec) : les etapes visent la premiere ligne et le panneau. */
  protected readonly tourReady = computed(() => !this.store.loading() && !this.store.detectedLoading());
  protected readonly adopting = signal<DetectedJetson | null>(null);

  protected readonly subtitle = computed(() =>
    this.store.listFailure() ? 'Inventaire indisponible' : `${this.store.stats().total} boîtier(s)`,
  );

  protected readonly emptyMessage = computed(() => {
    if (this.store.search()) return 'Aucun boîtier ne correspond.';
    return this.canCreate()
      ? 'Aucun boîtier déclaré. « Déclarer un boîtier » génère le matricule à flasher.'
      : 'Aucun boîtier dans votre société. Démarrez-en un avec le jeton ci-dessus, ou liez-le par son code d’appairage depuis l’onglet Boîtier d’une machine.';
  });

  protected openDeclare(): void {
    this.store.clearDeclared();
    this.declareOpen.set(true);
  }

  protected openAdopt(device: DetectedJetson): void {
    this.store.clearDeclared();
    this.adopting.set(device);
  }

  protected closeDeclare(): void {
    this.declareOpen.set(false);
    this.store.clearDeclared();
  }

  /** Le dialogue reste ouvert apres succes : il affiche alors le matricule obtenu. */
  protected async declare(form: DeclareJetsonForm): Promise<void> {
    await this.store.declare({
      label: form.label,
      matricule: form.matricule,
      companyId: this.tenant.activeCompanyId(),
    });
  }

  protected async adopt(form: AdoptJetsonForm): Promise<void> {
    const device = this.adopting();
    if (!device) return;
    const adopted = await this.store.adopt({ matricule: device.matricule, label: form.label, companyId: form.companyId });
    if (adopted) this.adopting.set(null);
  }

  protected async confirmRemove(jetson: Jetson): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer le boîtier',
      message: removalMessage(jetson),
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.remove(jetson.id);
  }
}

