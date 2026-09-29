import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { MachinesFacade } from '../../facades/machines.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { MachineList } from '../../components/machine-list/machine-list';
import { CreateMachineDialog } from '../../components/create-machine-dialog/create-machine-dialog';
import { AssignmentDialog } from '../../components/assignment-dialog/assignment-dialog';
import type { CreateMachineCommand, Machine } from '@domain/machines/machine.model';

/**
 * Gestion des machines — composant CONTENEUR.
 *
 * Assemble facades et composants de presentation, sans logique metier propre.
 * Les etats de dialogue sont des signals locaux (purement visuels, sans portee
 * hors de cet ecran) tandis que machines, zones et techniciens viennent du
 * Store — c'est le partage de responsabilite signals / NgRx.
 */
@Component({
  selector: 'app-machines-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    MessageModule,
    ConfirmDialogModule,
    MachineList,
    CreateMachineDialog,
    AssignmentDialog,
  ],
  providers: [MachinesFacade, ConfirmationService],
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
        <h1>Machines</h1>
        <div class="subtitle">
          {{ facade.machines().length }} machine(s)
          @if (facade.unlinkedCount() > 0) {
            · {{ facade.unlinkedCount() }} sans boîtier
          }
        </div>
      </div>
      <p-button
        label="Creer une machine"
        icon="pi pi-plus"
        [disabled]="!canCreate() || tenant.requiresCompanySelection()"
        (onClick)="openCreate()"
      />
    </header>

    @if (tenant.requiresCompanySelection()) {
      <p-message
        severity="warn"
        text="Selectionnez une societe dans l'en-tete pour pouvoir creer une machine."
        styleClass="w-full"
      />
    }

    <app-machine-list
      [groups]="facade.groups()"
      [canAssign]="canAssign()"
      [canDelete]="canDelete()"
      (assignmentRequested)="openAssignment($event)"
      (deleteRequested)="confirmDelete($event)"
    />

    <app-create-machine-dialog
      [visible]="createDialogOpen()"
      [zones]="facade.assignableZones()"
      [saving]="facade.saving()"
      [created]="facade.lastCreated()"
      [failureMessage]="facade.failure()?.message ?? null"
      (submitted)="create($event)"
      (close)="closeCreateDialog()"
    />

    <app-assignment-dialog
      [machine]="assignmentTarget()"
      [zones]="facade.assignableZones()"
      [technicians]="facade.assignableTechnicians()"
      (zoneSelected)="assignZone($event)"
      (technicianAssigned)="assignTechnician($event)"
      (technicianUnassigned)="unassignTechnician($event)"
      (close)="assignmentMachineId.set(null)"
    />

    <p-confirmDialog />
  `,
})
export class MachinesPage {
  protected readonly facade = inject(MachinesFacade);
  protected readonly tenant = inject(TenantFacade);
  private readonly confirmation = inject(ConfirmationService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('machine:create');
  protected readonly canDelete = this.permissions.can('machine:delete');
  private readonly canBindZone = this.permissions.can('machine:bind-zone');
  private readonly canAssignTechnician = this.permissions.can('machine:assign-technician');
  /** Le dialogue couvre zone ET techniciens : l'un des deux droits suffit a l'ouvrir. */
  protected readonly canAssign = computed(() => this.canBindZone() || this.canAssignTechnician());
  protected readonly createDialogOpen = signal(false);

  /**
   * On conserve l'ID, pas l'objet : la machine affichee reste ainsi celle du
   * Store, et se reactualise apres une affectation ou un evenement temps reel
   * sans qu'on ait a resynchroniser une copie locale.
   */
  protected readonly assignmentMachineId = signal<string | null>(null);

  protected readonly assignmentTarget = computed<Machine | null>(() => {
    const id = this.assignmentMachineId();
    return id ? (this.facade.machines().find((machine) => machine.id === id) ?? null) : null;
  });

  constructor() {
    this.facade.load();
    // Le dialogue reste ouvert apres succes pour presenter le matricule.
    effect(() => {
      if (this.facade.lastCreated()) this.createDialogOpen.set(true);
    });
  }

  protected openCreate(): void {
    this.facade.closeCreateDialog();
    this.createDialogOpen.set(true);
  }

  protected closeCreateDialog(): void {
    this.createDialogOpen.set(false);
    this.facade.closeCreateDialog();
  }

  protected create(command: Omit<CreateMachineCommand, 'companyId'>): void {
    this.facade.create({ ...command, companyId: this.tenant.targetCompanyId() });
  }

  protected openAssignment(machine: Machine): void {
    this.assignmentMachineId.set(machine.id);
  }

  protected assignZone(zoneId: string | null): void {
    const machineId = this.assignmentMachineId();
    if (machineId) this.facade.assignZone({ machineId, zoneId });
  }

  protected assignTechnician(technicianId: string): void {
    const machineId = this.assignmentMachineId();
    if (machineId) this.facade.assignTechnician({ machineId, technicianId });
  }

  protected unassignTechnician(technicianId: string): void {
    const machineId = this.assignmentMachineId();
    if (machineId) this.facade.unassignTechnician({ machineId, technicianId });
  }

  protected confirmDelete(machine: Machine): void {
    this.confirmation.confirm({
      header: 'Supprimer la machine',
      message: `"${machine.name}" sera supprimee definitivement, avec ses evenements et ses ordres de reparation.`,
      acceptLabel: 'Supprimer',
      rejectLabel: 'Annuler',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.facade.remove(machine.id),
    });
  }
}
