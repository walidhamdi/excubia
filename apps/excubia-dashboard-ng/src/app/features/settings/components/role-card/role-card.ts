import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { ROLE_SCOPE_LABELS, type AccessRole } from '@domain/roles/role.model';

/**
 * Un role, lisible sans clic : portee, titulaires, nombre de droits et
 * domaines couverts — presentationnel.
 */
@Component({
  selector: 'app-role-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TagModule],
  styles: `
    :host {
      display: block;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-background);
    }
    :host(.custom) {
      border-left: 3px solid var(--p-primary-color);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      flex-wrap: wrap;
    }
    h3 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0 0.25rem 0 0;
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
    }
    .actions {
      margin-left: auto;
      display: flex;
      gap: 0.25rem;
    }
    .description {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
    .summary {
      font-size: 0.8125rem;
      margin-top: 0.375rem;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
  `,
  host: { '[class.custom]': '!role().isSystem' },
  template: `
    <div class="head">
      <h3>
        @if (role().isSystem) {
          <i class="pi pi-lock" aria-hidden="true"></i><span class="p-hidden-accessible">Rôle système :</span>
        }
        {{ role().name }}
      </h3>
      <p-tag [value]="scopeLabel()" [severity]="role().scopeKind === 'PLATFORM' ? 'danger' : 'info'" />
      <p-tag [value]="holders()" [severity]="role().userCount ? 'success' : 'secondary'" />
      @if (role().customized) {
        <p-tag value="Modifié" severity="warn" />
      }
      @if (contested()) {
        <p-tag [value]="contested() + ' droit(s) hérité(s)'" severity="warn" />
      }
      @if (canManage()) {
        <div class="actions">
          <p-button
            icon="pi pi-copy"
            size="small"
            severity="secondary"
            [text]="true"
            [disabled]="!canDuplicate()"
            [ariaLabel]="'Dupliquer le rôle ' + role().name"
            (onClick)="duplicate.emit()"
          />
          @if (canEdit()) {
            <p-button
              icon="pi pi-pencil"
              size="small"
              severity="secondary"
              [text]="true"
              [ariaLabel]="'Modifier le rôle ' + role().name"
              (onClick)="edit.emit()"
            />
          }
          @if (canEdit() && role().customized) {
            <p-button
              icon="pi pi-undo"
              size="small"
              severity="secondary"
              [text]="true"
              [ariaLabel]="'Rétablir les permissions par défaut du rôle ' + role().name"
              (onClick)="reset.emit()"
            />
          }
          @if (!role().isSystem) {
            <p-button
              icon="pi pi-trash"
              size="small"
              severity="danger"
              [text]="true"
              [disabled]="role().userCount > 0"
              [ariaLabel]="
                role().userCount > 0
                  ? 'Suppression impossible : le rôle ' + role().name + ' a des titulaires'
                  : 'Supprimer le rôle ' + role().name
              "
              (onClick)="remove.emit()"
            />
          }
        </div>
      }
    </div>
    @if (role().description) {
      <div class="description">{{ role().description }}</div>
    }
    <div class="summary">
      <strong>{{ count() }}</strong> droit(s)
      @if (areas().length) {
        <span class="muted"> · {{ areasText() }}</span>
      }
    </div>
  `,
})
export class RoleCard {
  readonly role = input.required<AccessRole>();
  readonly count = input(0);
  readonly areas = input<readonly string[]>([]);
  readonly contested = input(0);
  readonly canManage = input(false);
  /** Dupliquer = creer : un SUPER_ADMIN doit d'abord designer la societe cible. */
  readonly canDuplicate = input(true);
  /** Decide par la page : un role systeme ne se modifie que par un SUPER_ADMIN. */
  readonly canEdit = input(false);

  readonly edit = output<void>();
  readonly duplicate = output<void>();
  readonly remove = output<void>();
  readonly reset = output<void>();

  protected readonly scopeLabel = computed(() => ROLE_SCOPE_LABELS[this.role().scopeKind]);
  protected readonly holders = computed(() => {
    const count = this.role().userCount;
    return count > 1 ? `${count} titulaires` : count === 1 ? '1 titulaire' : 'Aucun titulaire';
  });
  protected readonly areasText = computed(() => this.areas().join(' · '));
}
