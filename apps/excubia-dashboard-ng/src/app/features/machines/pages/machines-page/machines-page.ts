import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import type { CreateMachineCommand, Machine } from '@domain/machines/machine.model';
import { PageHeader } from '@shared/ui/page-header';
import { ErrorState, LoadingState } from '@shared/ui/state-views';
import { MachineList } from '../../components/machine-list/machine-list';
import { CreateMachineDialog } from '../../components/create-machine-dialog/create-machine-dialog';
import { AssignmentDialog } from '../../components/assignment-dialog/assignment-dialog';
import { MachinesStore } from '../../machines.store';
import { TourButton } from '@core/tour/tour-button';
import { buildMachinesTourSteps } from '../../machines-tour.steps';

/**
 * Parc de machines — composant CONTENEUR.
 *
 * Etats de dialogue en signals locaux ; machines, zones et techniciens via
 * `MachinesStore` (fourni ici, detruit avec la page).
 */
@Component({
  selector: 'app-machines-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    MessageModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    PageHeader,
    ErrorState,
    LoadingState,
    MachineList,
    CreateMachineDialog,
    AssignmentDialog,
    TourButton,
  ],
  providers: [MachinesStore],
  styles: `
    .toolbar {
      margin-bottom: 1rem;
    }
    .toolbar p-iconfield,
    .toolbar input {
      width: 100%;
      max-width: 24rem;
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header title="Machines" [subtitle]="subtitle()" data-tour="machines-header">
      <app-tour-button tourId="machines" [steps]="tourSteps" [ready]="tourReady()" />
      <p-button
        data-tour="machines-create"
        label="Créer une machine"
        icon="pi pi-plus"
        [disabled]="!canCreate() || tenant.requiresCompanySelection()"
        (onClick)="openCreate()"
      />
    </app-page-header>

    @if (tenant.requiresCompanySelection() && canCreate()) {
      <p-message
        data-tour="machines-company-warning"
        severity="warn"
        text="Sélectionnez une société dans l'en-tête pour pouvoir créer une machine."
      />
    }

    <div class="toolbar">
      <p-iconfield data-tour="machines-search">
        <p-inputicon styleClass="pi pi-search" />
        <input
          pInputText
          type="search"
          placeholder="Nom, matricule, zone, boîtier…"
          aria-label="Rechercher une machine"
          [value]="store.search()"
          (input)="store.setSearch($any($event.target).value)"
        />
      </p-iconfield>
    </div>

    @if (store.loading()) {
      <app-loading-state [rows]="5" />
    } @else if (store.loadFailure() && store.total() === 0) {
      <app-error-state [message]="store.loadFailure()!.message" (retry)="store.retry()" />
    } @else {
      <app-machine-list
        [groups]="store.groups()"
        [canAssign]="canAssign()"
        [canDelete]="canDelete()"
        [emptyMessage]="emptyMessage()"
        (assignmentRequested)="assignmentMachineId.set($event.id)"
        (deleteRequested)="confirmDelete($event)"
      />
    }

    <app-create-machine-dialog
      [visible]="createDialogOpen()"
      [zones]="store.zones()"
      [saving]="store.saving()"
      [created]="store.lastCreated()"
      [failureMessage]="store.failure()?.message ?? null"
      (submitted)="create($event)"
      (close)="closeCreateDialog()"
    />

    <app-assignment-dialog
      [machine]="assignmentTarget()"
      [zones]="store.zones()"
      [technicians]="store.technicians()"
      [saving]="store.saving()"
      [canBindZone]="canBindZone()"
      [canAssignTechnician]="canAssignTechnician()"
      (zoneSelected)="assignZone($event)"
      (technicianAssigned)="assignTechnician($event)"
      (technicianUnassigned)="unassignTechnician($event)"
      (close)="assignmentMachineId.set(null)"
    />
  `,
})
export class MachinesPage {
  protected readonly store = inject(MachinesStore);
  protected readonly tenant = inject(TenantFacade);
  private readonly live = inject(LiveMachinesStore);
  private readonly passwordConfirm = inject(PasswordConfirmService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('machine:create');
  protected readonly canDelete = this.permissions.can('machine:delete');
  protected readonly canBindZone = this.permissions.can('machine:bind-zone');
  protected readonly canAssignTechnician = this.permissions.can('machine:assign-technician');
  /** Le dialogue couvre zone ET techniciens : l'un des deux droits suffit a l'ouvrir. */
  protected readonly canAssign = computed(() => this.canBindZone() || this.canAssignTechnician());

  protected readonly createDialogOpen = signal(false);

  protected readonly tourSteps = buildMachinesTourSteps;
  /** Liste rendue (ou en echec) : les etapes visent la premiere ligne. */
  protected readonly tourReady = computed(() => !this.store.loading());
  /**
   * L'ID et non l'objet : la machine affichee reste celle du store temps reel,
   * a jour apres une affectation ou un evenement socket.
   */
  protected readonly assignmentMachineId = signal<string | null>(null);
  protected readonly assignmentTarget = computed<Machine | null>(() => {
    const id = this.assignmentMachineId();
    return id ? this.live.machine(id)() : null;
  });

  protected readonly subtitle = computed(() => {
    const total = this.store.total();
    const unlinked = this.store.unlinkedCount();
    const shown = this.store.search() ? ` · ${this.store.filteredCount()} affichée(s)` : '';
    return `${total} machine(s)${unlinked > 0 ? ` · ${unlinked} sans boîtier` : ''}${shown}`;
  });

  protected readonly emptyMessage = computed(() =>
    this.store.search()
      ? 'Aucune machine ne correspond à la recherche.'
      : 'Aucune machine. Créez-en une pour obtenir son matricule.',
  );

  protected openCreate(): void {
    this.store.clearCreated();
    this.createDialogOpen.set(true);
  }

  protected closeCreateDialog(): void {
    this.createDialogOpen.set(false);
    this.store.clearCreated();
  }

  /** Le dialogue reste ouvert apres succes : il presente alors le matricule. */
  protected async create(command: Omit<CreateMachineCommand, 'companyId'>): Promise<void> {
    await this.store.create({ ...command, companyId: this.tenant.targetCompanyId() });
  }

  protected async assignZone(zoneId: string | null): Promise<void> {
    const machineId = this.assignmentMachineId();
    if (machineId) await this.store.assignZone({ machineId, zoneId });
  }

  protected async assignTechnician(technicianId: string): Promise<void> {
    const machineId = this.assignmentMachineId();
    if (machineId) await this.store.assignTechnician({ machineId, technicianId });
  }

  protected async unassignTechnician(technicianId: string): Promise<void> {
    const machineId = this.assignmentMachineId();
    if (machineId) await this.store.unassignTechnician({ machineId, technicianId });
  }

  protected async confirmDelete(machine: Machine): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer la machine',
      message: `« ${machine.name} » sera supprimée définitivement, avec ses événements et ses ordres de réparation.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.remove(machine.id);
  }
}
