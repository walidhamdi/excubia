import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectButtonModule } from 'primeng/selectbutton';
import { MessageModule } from 'primeng/message';
import {
  ROLE_SCOPE_LABELS,
  type AccessRole,
  type CustomRoleScope,
  type PermissionCatalogue,
  type PermissionDef,
  type SaveRoleCommand,
} from '@domain/roles/role.model';
import { grantBlocker, splitGrantable, toggleGroup, type GrantBlocker } from '@domain/roles/role-grants';

interface ItemView {
  readonly def: PermissionDef;
  readonly checked: boolean;
  readonly blocker: GrantBlocker | null;
}

interface GroupView {
  readonly resource: string;
  readonly label: string;
  readonly items: readonly ItemView[];
  readonly grantableCount: number;
  readonly allOn: boolean;
}

const SCOPE_OPTIONS: { value: CustomRoleScope; label: string }[] = [
  { value: 'COMPANY', label: ROLE_SCOPE_LABELS.COMPANY },
  { value: 'ASSIGNED_ONLY', label: ROLE_SCOPE_LABELS.ASSIGNED_ONLY },
];

const BLOCKER_TEXT: Readonly<Record<GrantBlocker, string>> = {
  platform: 'réservée à la plateforme',
  'not-held': "vous ne l'avez pas",
  unknown: 'inconnue du catalogue',
};

export type RoleEditorMode = 'create' | 'edit' | 'duplicate';

/**
 * Creation, modification ou duplication d'un role — presentationnel.
 *
 * La matrice se lit PAR RESSOURCE. Une case n'est cochable que si
 * l'utilisateur detient lui-meme la permission et qu'elle n'est pas de portee
 * plateforme (regle anti-escalade du serveur). Les droits deja presents mais
 * non attribuables (duplication d'un role systeme, role dote par un autre
 * administrateur) sont montres, et l'enregistrement les retire en le disant —
 * le serveur refuserait sinon la liste entiere.
 */
@Component({
  selector: 'app-role-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, SelectButtonModule, MessageModule],
  styles: `
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
    @media (max-width: 560px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 0.875rem;
      min-width: 0;
    }
    label,
    .field-label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .matrix {
      max-height: 45vh;
      overflow-y: auto;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      padding: 0.25rem 0.75rem;
    }
    fieldset {
      border: 0;
      padding: 0.5rem 0;
      margin: 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    fieldset:last-child {
      border-bottom: 0;
    }
    legend {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.8125rem;
      font-weight: 600;
      padding: 0;
      width: 100%;
    }
    .group-toggle {
      margin-left: auto;
    }
    .item {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      padding: 0.25rem 0;
      font-size: 0.8125rem;
    }
    .item input {
      margin-top: 0.2rem;
      accent-color: var(--p-primary-color);
      width: 1rem;
      height: 1rem;
      flex: none;
    }
    .item.locked {
      opacity: 0.55;
    }
    .item.locked.checked {
      opacity: 1;
    }
    .key {
      display: block;
      font-family: ui-monospace, monospace;
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
    }
    .note {
      font-size: 0.6875rem;
      margin-left: 0.375rem;
      color: var(--p-text-muted-color);
    }
    .note.contested {
      color: var(--p-amber-600);
    }
    .note.blocked {
      color: var(--p-red-500);
    }
    p-message {
      display: block;
      margin-top: 0.75rem;
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
      margin-top: 1rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '48rem', maxWidth: 'calc(100vw - 1rem)' }"
      [header]="header()"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        @if (systemEdit()) {
          <p-message severity="info">
            Rôle de base : la modification s'applique uniquement à cette société. Son nom et sa portée restent ceux
            définis par le code.
          </p-message>
        }
        <div class="grid">
          <div class="field">
            <label for="roleName">Nom du rôle</label>
            <input pInputText id="roleName" formControlName="name" placeholder="Chef d'atelier" />
            @if (form.controls.name.touched && form.controls.name.invalid) {
              <span class="error" role="alert">Le nom est obligatoire (64 caractères au maximum).</span>
            }
          </div>
          <div class="field">
            <label for="roleDescription">Description</label>
            <input
              pInputText
              id="roleDescription"
              formControlName="description"
              placeholder="Supervise la ligne de production"
            />
            @if (form.controls.description.invalid) {
              <span class="error" role="alert">500 caractères au maximum.</span>
            }
          </div>
        </div>

        <div class="field">
          <span class="field-label" id="roleScopeLabel">Portée des données</span>
          <p-selectbutton
            formControlName="scopeKind"
            [options]="scopeOptions"
            optionLabel="label"
            optionValue="value"
            [allowEmpty]="false"
            ariaLabelledBy="roleScopeLabel"
            size="small"
          />
          <span class="hint">Les permissions disent quelles actions ; la portée dit sur quelles données.</span>
        </div>

        <div class="field">
          <span class="field-label">Permissions — {{ grantedCount() }} cochée(s)</span>
          <div class="matrix">
            @for (group of groups(); track group.resource) {
              <fieldset>
                <legend>
                  {{ group.label }}
                  @if (group.grantableCount) {
                    <p-button
                      class="group-toggle"
                      size="small"
                      [text]="true"
                      [label]="group.allOn ? 'Tout décocher' : 'Tout cocher'"
                      [ariaLabel]="(group.allOn ? 'Tout décocher : ' : 'Tout cocher : ') + group.label"
                      (onClick)="toggleAll(group.resource, !group.allOn)"
                    />
                  }
                </legend>
                @for (item of group.items; track item.def.key) {
                  <div class="item" [class.locked]="item.blocker" [class.checked]="item.checked">
                    <input
                      type="checkbox"
                      [id]="'perm-' + item.def.key"
                      [checked]="item.checked"
                      [disabled]="!!item.blocker"
                      (change)="toggle(item.def.key)"
                    />
                    <label [for]="'perm-' + item.def.key">
                      {{ item.def.label }}
                      @if (item.def.contested) {
                        <span class="note contested">ouverte à tous jusqu'ici</span>
                      }
                      @if (item.blocker) {
                        <span class="note" [class.blocked]="item.checked">{{ blockerText[item.blocker] }}</span>
                      }
                      <span class="key">{{ item.def.key }}</span>
                    </label>
                  </div>
                }
              </fieldset>
            }
          </div>
        </div>

        @if (dropped().length) {
          <p-message severity="warn">
            {{ dropped().length }} droit(s) de ce rôle ne peuvent pas être accordés par vous et seront retirés à
            l'enregistrement : {{ droppedLabels() }}.
          </p-message>
        }

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            [label]="mode() === 'edit' ? 'Enregistrer' : 'Créer le rôle'"
            [loading]="saving()"
            [disabled]="saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class RoleEditorDialog {
  readonly visible = input.required<boolean>();
  readonly mode = input<RoleEditorMode>('create');
  /** Role modifie, ou modele d'une duplication. */
  readonly source = input<AccessRole | null>(null);
  readonly catalogue = input<PermissionCatalogue | null>(null);
  /** Permissions detenues par l'utilisateur connecte. */
  readonly held = input<ReadonlySet<string>>(new Set());
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<SaveRoleCommand>();
  readonly close = output<void>();

  protected readonly scopeOptions = SCOPE_OPTIONS;
  protected readonly blockerText = BLOCKER_TEXT;

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(64)] }),
    description: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    scopeKind: new FormControl<CustomRoleScope>('COMPANY', { nonNullable: true }),
  });

  /** Hors du FormGroup : une matrice de ~60 cases se pilote mieux comme un ensemble. */
  private readonly selected = signal<readonly string[]>([]);

  /** Role systeme : seules les permissions et la description changent. */
  protected readonly systemEdit = computed(() => this.mode() === 'edit' && !!this.source()?.isSystem);

  protected readonly header = computed(() => {
    const source = this.source();
    switch (this.mode()) {
      case 'edit':
        return `Modifier « ${source?.name ?? ''} »`;
      case 'duplicate':
        return `Dupliquer « ${source?.name ?? ''} »`;
      default:
        return 'Nouveau rôle';
    }
  });

  protected readonly groups = computed((): readonly GroupView[] => {
    const catalogue = this.catalogue();
    if (!catalogue) return [];
    const held = this.held();
    const selected = new Set(this.selected());
    return catalogue.groups.map((group) => {
      const items = group.items.map((def) => ({
        def,
        checked: selected.has(def.key),
        blocker: grantBlocker(def.key, catalogue, held),
      }));
      const grantable = items.filter((item) => !item.blocker);
      return {
        resource: group.resource,
        label: group.label,
        items,
        grantableCount: grantable.length,
        allOn: grantable.length > 0 && grantable.every((item) => item.checked),
      };
    });
  });

  private readonly split = computed(() => {
    const catalogue = this.catalogue();
    return catalogue ? splitGrantable(this.selected(), catalogue, this.held()) : { kept: [], dropped: [] };
  });
  protected readonly grantedCount = computed(() => this.split().kept.length);
  protected readonly dropped = computed(() => this.split().dropped);
  protected readonly droppedLabels = computed(() => {
    const catalogue = this.catalogue();
    return this.dropped()
      .map(({ key }) => catalogue?.byKey.get(key)?.label ?? key)
      .join(', ');
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => this.reset());
    });
  }

  protected toggle(key: string): void {
    this.selected.update((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  }

  protected toggleAll(resource: string, on: boolean): void {
    const group = this.catalogue()?.groups.find((g) => g.resource === resource);
    if (group) this.selected.update((keys) => toggleGroup(keys, group.items, this.held(), on));
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({
      name: value.name,
      description: value.description,
      scopeKind: value.scopeKind,
      permissions: this.split().kept,
    });
  }

  private reset(): void {
    const source = this.source();
    const mode = this.mode();
    const name = !source ? '' : mode === 'duplicate' ? `${source.name} (copie)`.slice(0, 64) : source.name;
    this.form.reset({
      name,
      description: source?.description ?? '',
      // Un role personnalise ne peut pas etre de portee plateforme.
      scopeKind: source && source.scopeKind !== 'PLATFORM' ? source.scopeKind : 'COMPANY',
    });
    this.selected.set(source ? [...source.permissions] : []);
    for (const control of [this.form.controls.name, this.form.controls.scopeKind]) {
      if (this.systemEdit()) control.disable();
      else control.enable();
    }
  }
}
