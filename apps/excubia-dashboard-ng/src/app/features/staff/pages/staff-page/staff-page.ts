import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { TourButton } from '@core/tour/tour-button';
import { PageHeader } from '@shared/ui/page-header';
import { ErrorState } from '@shared/ui/state-views';
import type { StaffMember } from '@domain/staff/staff-member.model';
import {
  StaffEditorDialog,
  type StaffEditorValue,
} from '../../components/staff-editor-dialog/staff-editor-dialog';
import { planRoleOnCreate, planRoleOnEdit, roleLabelOf } from '../../staff-roles';
import { StaffStore } from '../../staff.store';
import { buildStaffTourSteps } from '../../staff-tour.steps';

/**
 * Personnel d'usine — CONTENEUR, sur le motif de `ZonesPage`.
 *
 * `user:update` et `role:assign` sont DISTINCTS : corriger un telephone et
 * distribuer des pouvoirs ne sont pas le meme geste. L'edition de la fiche et
 * l'attribution du role partent donc sur deux routes.
 */
@Component({
  selector: 'app-staff-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    TableModule,
    TagModule,
    MessageModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    PageHeader,
    ErrorState,
    StaffEditorDialog,
    TourButton,
  ],
  providers: [StaffStore],
  styles: `
    .toolbar {
      margin-bottom: 0.75rem;
    }
    .toolbar p-iconfield,
    .toolbar input {
      width: 100%;
      max-width: 22rem;
    }
    .table-wrap {
      overflow-x: auto;
    }
    .name {
      font-weight: 600;
    }
    .email {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      overflow-wrap: anywhere;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
    .actions {
      display: flex;
      gap: 0.375rem;
      justify-content: flex-end;
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header title="Personnel" [subtitle]="store.entities().length + ' membre(s)'">
      <app-tour-button tourId="staff" [steps]="tourSteps" [ready]="!store.loading()" />
      @if (canCreate()) {
        <p-button
          data-tour="staff-create"
          label="Ajouter un membre"
          icon="pi pi-plus"
          [disabled]="tenant.requiresCompanySelection()"
          (onClick)="openCreate()"
        />
      }
    </app-page-header>

    @if (tenant.requiresCompanySelection()) {
      <p-message
        data-tour="staff-company-warning"
        severity="warn"
        text="Sélectionnez une société dans l'en-tête pour pouvoir créer un membre du personnel."
      />
    }

    <div class="toolbar">
      <p-iconfield data-tour="staff-search">
        <p-inputicon styleClass="pi pi-search" />
        <input
          pInputText
          type="search"
          placeholder="Rechercher (nom, e-mail, rôle, zone, compétence)"
          aria-label="Rechercher un membre du personnel"
          [value]="store.search()"
          (input)="store.setSearch($any($event.target).value)"
        />
      </p-iconfield>
    </div>

    @if (store.failure() && !store.entities().length && !editorOpen()) {
      <app-error-state [message]="store.failure()!.message" (retry)="store.load(null)" />
    } @else {
      <div class="table-wrap" data-tour="staff-table">
        <p-table
          [value]="rows()"
          [loading]="store.loading()"
          dataKey="id"
          size="small"
          [rowTrackBy]="trackById"
          [paginator]="rows().length > 25"
          [rows]="25"
        >
          <ng-template #header>
            <tr>
              <th scope="col" pSortableColumn="name" data-tour="staff-col-member">Membre <p-sortIcon field="name" /></th>
              <th scope="col" data-tour="staff-col-role">Rôle</th>
              <th scope="col" data-tour="staff-col-zones">Zone(s)</th>
              <th scope="col" data-tour="staff-col-skills">Compétences</th>
              <th scope="col" style="width: 7rem"><span class="p-hidden-accessible">Actions</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-member>
            <tr>
              <td>
                <div class="name">
                  {{ member.name }}
                  @if (!member.isActive) {
                    <p-tag data-tour="staff-disabled" value="Désactivé" severity="danger" />
                  }
                </div>
                <div class="email">{{ member.email }}</div>
              </td>
              <td><p-tag [value]="roleLabel(member)" [severity]="member.roleName ? 'info' : 'secondary'" /></td>
              <td>
                @if (member.zoneLabels.length) {
                  {{ member.zoneLabels.join(', ') }}
                } @else {
                  <span class="muted">—</span>
                }
              </td>
              <td>
                <div class="chips">
                  @for (skill of member.skills.slice(0, 3); track skill) {
                    <p-tag [value]="skill" severity="secondary" />
                  }
                  @if (member.skills.length > 3) {
                    <span class="muted">+{{ member.skills.length - 3 }}</span>
                  }
                  @if (!member.skills.length) {
                    <span class="muted">—</span>
                  }
                </div>
              </td>
              <td>
                <div class="actions">
                  @if (canUpdate() || canAssignRole()) {
                    <p-button
                      data-tour="staff-edit"
                      icon="pi pi-pencil"
                      severity="secondary"
                      [text]="true"
                      size="small"
                      [ariaLabel]="'Modifier ' + member.name"
                      (onClick)="openEdit(member)"
                    />
                  }
                  @if (canDelete() && member.id !== currentUserId()) {
                    <p-button
                      data-tour="staff-delete"
                      icon="pi pi-trash"
                      severity="danger"
                      [text]="true"
                      size="small"
                      [ariaLabel]="'Supprimer ' + member.name"
                      (onClick)="confirmDelete(member)"
                    />
                  }
                </div>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr>
              <td colspan="5" style="text-align: center; padding: 2rem">
                {{ store.search() ? 'Aucun membre ne correspond.' : 'Aucun membre du personnel.' }}
              </td>
            </tr>
          </ng-template>
        </p-table>
      </div>
    }

    <app-staff-editor-dialog
      [visible]="editorOpen()"
      [member]="editedMember()"
      [roleOptions]="store.roleOptions()"
      [canAssignRole]="canAssignRole()"
      [rolesUnavailable]="store.rolesUnavailable()"
      [canEditProfile]="editedMember() ? canUpdate() : true"
      [zoneOptions]="store.zoneOptions()"
      [skillCatalog]="store.skillCatalog()"
      [saving]="store.saving()"
      [failureMessage]="editorOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="save($event)"
      (close)="editorOpen.set(false)"
    />
  `,
})
export class StaffPage {
  protected readonly store = inject(StaffStore);
  protected readonly tenant = inject(TenantFacade);
  private readonly auth = inject(AuthFacade);
  private readonly passwordConfirm = inject(PasswordConfirmService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('user:create');
  protected readonly canUpdate = this.permissions.can('user:update');
  protected readonly canDelete = this.permissions.can('user:delete');
  protected readonly canAssignRole = this.permissions.can('role:assign');

  /** Le serveur refuse de supprimer son propre compte : on ne le propose pas. */
  protected readonly currentUserId = computed(() => this.auth.user()?.id ?? null);

  protected readonly editorOpen = signal(false);
  protected readonly tourSteps = buildStaffTourSteps;
  protected readonly editedMember = signal<StaffMember | null>(null);

  /** p-table attend un tableau mutable ; copie a la frontiere. */
  protected readonly rows = computed(() => [...this.store.filtered()]);
  protected readonly trackById = (_: number, member: StaffMember) => member.id;

  protected roleLabel(member: StaffMember): string {
    return roleLabelOf(member);
  }

  protected openCreate(): void {
    this.store.clearFailure();
    this.editedMember.set(null);
    this.editorOpen.set(true);
  }

  protected openEdit(member: StaffMember): void {
    this.store.clearFailure();
    this.editedMember.set(member);
    this.editorOpen.set(true);
  }

  /** Le dialogue ne se ferme qu'une fois l'ecriture acceptee ; sinon il affiche l'erreur serveur. */
  protected async save(value: StaffEditorValue): Promise<void> {
    const option = this.store.roleOptions().find((candidate) => candidate.value === value.roleValue);
    const member = this.editedMember();
    let saved: boolean;
    if (member && !this.canUpdate()) {
      const roleId = planRoleOnEdit(member, option, this.canAssignRole());
      saved = roleId ? await this.store.assignRole(member.id, roleId) : true;
    } else if (member) {
      saved = await this.store.update(
        {
          id: member.id,
          name: value.name,
          email: value.email,
          phone: value.phone,
          password: value.password,
          zoneLabels: value.zoneLabels,
          skills: value.skills,
        },
        planRoleOnEdit(member, option, this.canAssignRole()),
      );
    } else {
      const plan = planRoleOnCreate(option, this.canAssignRole());
      saved = await this.store.create(
        {
          name: value.name,
          email: value.email,
          phone: value.phone,
          password: value.password ?? '',
          role: plan.role,
          zoneLabels: value.zoneLabels,
          skills: value.skills,
          companyId: this.tenant.targetCompanyId(),
        },
        plan.assignRoleId,
      );
    }
    if (saved) this.editorOpen.set(false);
  }

  protected async confirmDelete(member: StaffMember): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer le membre',
      message: `${member.name} (${member.email}) sera supprimé définitivement.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.remove(member.id);
  }
}
