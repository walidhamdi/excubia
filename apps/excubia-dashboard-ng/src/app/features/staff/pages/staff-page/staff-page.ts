import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { StaffFacade } from '../../facades/staff.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { CreateStaffDialog } from '../../components/create-staff-dialog/create-staff-dialog';
import { ROLE_LABELS } from '@core/models/role.model';
import type { CreateStaffMemberCommand, StaffMember } from '@domain/staff/staff-member.model';

/**
 * Personnel d'usine — composant CONTENEUR.
 *
 * Les libelles de zone proposes viennent du referentiel des zones (une
 * societe neuve doit pouvoir affecter son premier membre), completes par les
 * libelles deja portes par le personnel, qui peuvent le preceder.
 */
@Component({
  selector: 'app-staff-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TableModule, TagModule, MessageModule, ConfirmDialogModule, CreateStaffDialog],
  providers: [StaffFacade, ConfirmationService],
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
    .actions {
      display: flex;
      gap: 0.375rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <header class="page-header">
      <div>
        <h1>Personnel</h1>
        <div class="subtitle">{{ facade.members().length }} membre(s)</div>
      </div>
      <p-button
        label="Ajouter un membre"
        icon="pi pi-plus"
        [disabled]="!canCreate() || tenant.requiresCompanySelection()"
        (onClick)="createDialogOpen.set(true)"
      />
    </header>

    @if (tenant.requiresCompanySelection()) {
      <p-message
        severity="warn"
        text="Selectionnez une societe dans l'en-tete pour pouvoir creer un membre du personnel."
        styleClass="w-full"
      />
    }

    <p-table [value]="rows()" [loading]="facade.loading()" dataKey="id" styleClass="p-datatable-sm">
      <ng-template #header>
        <tr>
          <th>Membre</th>
          <th>Role</th>
          <th>Zone(s)</th>
          <th>Competences</th>
          <th style="width: 6rem"></th>
        </tr>
      </ng-template>
      <ng-template #body let-member>
        <tr>
          <td>
            <div style="font-weight: 600">{{ member.name }}</div>
            <div style="font-size: 0.75rem; color: var(--p-text-muted-color)">{{ member.email }}</div>
          </td>
          <td><p-tag [value]="roleLabel(member)" severity="info" /></td>
          <td>{{ member.zoneLabels.join(', ') || '—' }}</td>
          <td>{{ member.skills.join(', ') || '—' }}</td>
          <td>
            <div class="actions">
              @if (canDelete()) {
                <p-button
                  icon="pi pi-trash"
                  severity="danger"
                  [text]="true"
                  size="small"
                  (onClick)="confirmDelete(member)"
                />
              }
            </div>
          </td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td colspan="5" style="text-align: center; padding: 2rem">Aucun membre du personnel.</td>
        </tr>
      </ng-template>
    </p-table>

    <app-create-staff-dialog
      [visible]="createDialogOpen()"
      [availableZoneLabels]="knownZoneLabels()"
      [saving]="facade.saving()"
      [failureMessage]="facade.failure()?.message ?? null"
      (submitted)="create($event)"
      (close)="createDialogOpen.set(false)"
    />

    <p-confirmDialog />
  `,
})
export class StaffPage {
  protected readonly facade = inject(StaffFacade);
  protected readonly tenant = inject(TenantFacade);
  private readonly confirmation = inject(ConfirmationService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('user:create');
  protected readonly canDelete = this.permissions.can('user:delete');
  protected readonly createDialogOpen = signal(false);

  protected readonly rows = computed(() => [...this.facade.members()]);

  protected readonly knownZoneLabels = computed(() =>
    [
      ...new Set([...this.facade.zoneNames(), ...this.facade.members().flatMap((member) => member.zoneLabels)]),
    ].sort((a, b) => a.localeCompare(b, 'fr')),
  );

  constructor() {
    this.facade.load();
  }

  protected roleLabel(member: StaffMember): string {
    return ROLE_LABELS[member.role];
  }

  protected create(command: Omit<CreateStaffMemberCommand, 'companyId'>): void {
    this.facade.create({ ...command, companyId: this.tenant.targetCompanyId() });
    this.createDialogOpen.set(false);
  }

  protected confirmDelete(member: StaffMember): void {
    this.confirmation.confirm({
      header: 'Supprimer le membre',
      message: `${member.name} (${member.email}) sera supprime definitivement.`,
      acceptLabel: 'Supprimer',
      rejectLabel: 'Annuler',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.facade.remove(member.id),
    });
  }
}
