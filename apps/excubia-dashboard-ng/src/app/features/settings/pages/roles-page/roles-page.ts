import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import { SUPER_ADMIN_ROLE_SLUG, type AccessRole, type SaveRoleCommand } from '@domain/roles/role.model';
import { RoleCard } from '../../components/role-card/role-card';
import { RoleEditorDialog, type RoleEditorMode } from '../../components/role-editor-dialog/role-editor-dialog';
import { RolesStore } from '../../roles.store';

/**
 * Roles & permissions — ici et non dans Personnel : definir ce que « Chef
 * d'atelier » veut dire est une CONFIGURATION ; dire que Karim en est un est
 * une ASSIGNATION, qui reste dans Personnel.
 */
@Component({
  selector: 'app-roles-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, EmptyState, ErrorState, LoadingState, RoleCard, RoleEditorDialog],
  providers: [RolesStore],
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .intro {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin: 0;
      max-width: 56rem;
    }
    .list {
      display: grid;
      gap: 0.5rem;
    }
  `,
  template: `
    <div class="toolbar">
      <p class="intro">
        Les permissions sont définies par le code ; les rôles, par vous. Chaque société a ses propres rôles :
        modifier les permissions d'un rôle de base ne change rien dans les autres sociétés.
      </p>
      @if (canManage()) {
        <p-button
          label="Nouveau rôle"
          icon="pi pi-plus"
          [disabled]="tenant.requiresCompanySelection() || !store.catalogue()"
          (onClick)="open('create', null)"
        />
      }
    </div>

    @if (store.loadFailure() && !store.entities().length) {
      <app-error-state [message]="store.loadFailure()!.message" (retry)="store.load(null)" />
    } @else if (!store.loaded()) {
      <app-loading-state [rows]="4" />
    } @else if (tenant.requiresCompanySelection()) {
      <app-empty-state
        message="Chaque société a ses propres rôles : choisissez une société dans l'en-tête pour les voir et les modifier."
        icon="pi pi-building"
      />
    } @else if (!store.rows().length) {
      <app-empty-state message="Aucun rôle : le serveur n'a pas encore synchronisé son catalogue." icon="pi pi-shield" />
    } @else {
      <div class="list">
        @for (row of store.rows(); track row.role.id) {
          <app-role-card
            [role]="row.role"
            [count]="row.count"
            [areas]="row.areas"
            [contested]="row.contested"
            [canManage]="canManage()"
            [canDuplicate]="!tenant.requiresCompanySelection()"
            [canEdit]="canEdit(row.role)"
            (edit)="open('edit', row.role)"
            (reset)="confirmReset(row.role)"
            (duplicate)="open('duplicate', row.role)"
            (remove)="confirmDelete(row.role)"
          />
        }
      </div>
    }

    <app-role-editor-dialog
      [visible]="editorOpen()"
      [mode]="mode()"
      [source]="source()"
      [catalogue]="store.catalogue()"
      [held]="store.held()"
      [saving]="store.saving()"
      [failureMessage]="editorOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="save($event)"
      (close)="editorOpen.set(false)"
    />
  `,
})
export class RolesPage {
  protected readonly store = inject(RolesStore);
  protected readonly tenant = inject(TenantFacade);
  private readonly passwordConfirm = inject(PasswordConfirmService);
  protected readonly canManage = inject(PermissionService).can('role:manage');

  protected readonly editorOpen = signal(false);
  protected readonly mode = signal<RoleEditorMode>('create');
  protected readonly source = signal<AccessRole | null>(null);

  protected open(mode: RoleEditorMode, role: AccessRole | null): void {
    this.store.clearFailure();
    this.mode.set(mode);
    this.source.set(role);
    this.editorOpen.set(true);
  }

  protected async save(command: SaveRoleCommand): Promise<void> {
    const role = this.source();
    const saved =
      this.mode() === 'edit' && role
        ? await this.store.update(role.id, command)
        : await this.store.create({ ...command, companyId: this.tenant.targetCompanyId() });
    if (saved) this.editorOpen.set(false);
  }

  /** Chaque société a ses rôles : `role:manage` suffit. Super Admin (global) reste verrouillé. */
  protected canEdit(role: AccessRole): boolean {
    return this.canManage() && role.slug !== SUPER_ADMIN_ROLE_SLUG;
  }

  protected async confirmReset(role: AccessRole): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Rétablir les permissions par défaut',
      message: `Le rôle « ${role.name} » retrouvera les permissions définies par le code, pour cette société uniquement.`,
      confirmLabel: 'Rétablir',
    });
    if (confirmed) await this.store.reset(role.id);
  }

  protected async confirmDelete(role: AccessRole): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer le rôle',
      message: `Le rôle « ${role.name} » sera supprimé définitivement.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.remove(role.id);
  }
}
