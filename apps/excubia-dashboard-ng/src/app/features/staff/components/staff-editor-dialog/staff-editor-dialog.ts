import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { AutoCompleteModule, type AutoCompleteCompleteEvent } from 'primeng/autocomplete';
import { MessageModule } from 'primeng/message';
import type { StaffMember } from '@domain/staff/staff-member.model';
import { MIN_PASSWORD_LENGTH, passwordPolicyError } from '@domain/staff/password-policy';
import { defaultRoleValue, isRoleSelectable, memberRoleValue, type RoleOption } from '../../staff-roles';

/** Valeur saisie ; la page la traduit en commande (creation ou edition). */
export interface StaffEditorValue {
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  /** `null` en edition = mot de passe inchange. */
  readonly password: string | null;
  readonly roleValue: string | null;
  readonly zoneLabels: readonly string[];
  readonly skills: readonly string[];
}

/**
 * Creation et edition d'un membre — presentationnel.
 *
 * Mot de passe : exige a la creation, facultatif en edition (vide =
 * inchange) ; dans les deux cas la politique serveur s'applique s'il est
 * saisi.
 */
@Component({
  selector: 'app-staff-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    PasswordModule,
    SelectModule,
    MultiSelectModule,
    AutoCompleteModule,
    MessageModule,
  ],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 1rem;
      min-width: 0;
    }
    label {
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
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0 0.75rem;
    }
    .footer {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      justify-content: flex-end;
    }
    p-message {
      display: block;
      margin-bottom: 1rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '36rem', maxWidth: 'calc(100vw - 2rem)' }"
      [header]="member() ? 'Modifier « ' + member()!.name + ' »' : 'Ajouter un membre du personnel'"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="staffName">Nom</label>
          <input pInputText id="staffName" formControlName="name" placeholder="Ahmed" autocomplete="off" />
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="staffEmail">Adresse e-mail</label>
            <input pInputText id="staffEmail" type="email" formControlName="email" autocomplete="off" />
          </div>
          <div class="field">
            <label for="staffPhone">Téléphone</label>
            <input
              pInputText
              id="staffPhone"
              type="tel"
              formControlName="phone"
              placeholder="+216 XX XXX XXX"
              autocomplete="off"
            />
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="staffRole">Rôle</label>
            <p-select
              inputId="staffRole"
              formControlName="roleValue"
              [options]="selectableOptions()"
              optionLabel="label"
              optionValue="value"
              optionDisabled="disabled"
              placeholder="Choisir un rôle"
              appendTo="body"
              styleClass="w-full"
            />
            @if (roleHint(); as hint) {
              <span class="hint">{{ hint }}</span>
            }
          </div>
          <div class="field">
            <label for="staffZones">Zone(s)</label>
            <p-multiselect
              inputId="staffZones"
              formControlName="zoneLabels"
              [options]="zoneChoices()"
              display="chip"
              appendTo="body"
              placeholder="Aucune"
              emptyMessage="Aucune zone définie"
              styleClass="w-full"
            />
          </div>
        </div>

        <div class="field">
          <label for="staffSkills">Compétences</label>
          <p-autocomplete
            inputId="staffSkills"
            formControlName="skills"
            [multiple]="true"
            [suggestions]="skillSuggestions()"
            (completeMethod)="searchSkills($event)"
            [addOnBlur]="true"
            separator=","
            [unique]="true"
            [typeahead]="true"
            appendTo="body"
            styleClass="w-full"
          />
          <span class="hint">Choisissez dans le catalogue ou saisissez une compétence puis « , ».</span>
        </div>

        <div class="field">
          <label for="staffPassword">
            {{ member() ? 'Nouveau mot de passe (vide = inchangé)' : 'Mot de passe' }} —
            {{ MIN_PASSWORD_LENGTH }} caractères minimum
          </label>
          <p-password
            inputId="staffPassword"
            formControlName="password"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="new-password"
            [inputStyle]="{ width: '100%' }"
            styleClass="w-full"
          />
          @if (passwordError(); as message) {
            <span class="error" role="alert">{{ message }}</span>
          }
        </div>

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            [label]="member() ? 'Enregistrer' : 'Créer'"
            [loading]="saving()"
            [disabled]="formStatus() !== 'VALID' || saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class StaffEditorDialog {
  readonly visible = input.required<boolean>();
  /** `null` = creation. */
  readonly member = input<StaffMember | null>(null);
  readonly roleOptions = input.required<readonly RoleOption[]>();
  readonly canAssignRole = input(false);
  /** Liste des roles non chargee : en edition, le role ne peut pas changer. */
  readonly rolesUnavailable = input(false);
  /** Faux sans `user:update` : seule l'attribution du role reste ouverte. */
  readonly canEditProfile = input(true);
  readonly zoneOptions = input.required<readonly string[]>();
  readonly skillCatalog = input<readonly string[]>([]);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<StaffEditorValue>();
  readonly close = output<void>();

  protected readonly MIN_PASSWORD_LENGTH = MIN_PASSWORD_LENGTH;

  private readonly formBuilder = inject(FormBuilder);

  /** Obligatoire a la creation, facultatif en edition ; politique serveur des qu'il est saisi. */
  private readonly passwordRule = (control: AbstractControl<string>): ValidationErrors | null => {
    const value = control.value ?? '';
    if (!value && this.member()) return null;
    const message = passwordPolicyError(value);
    return message ? { policy: message } : null;
  };

  protected readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(255)]],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.maxLength(255)]],
    roleValue: [null as string | null],
    zoneLabels: [[] as string[]],
    skills: [[] as string[]],
    password: ['', [this.passwordRule]],
  });

  protected readonly formStatus = toSignal(this.form.statusChanges, { initialValue: this.form.status });
  private readonly passwordValue = toSignal(this.form.controls.password.valueChanges, { initialValue: '' });

  protected readonly passwordError = computed(() => {
    const value = this.passwordValue();
    return value.length > 0 ? passwordPolicyError(value) : null;
  });

  private readonly mode = computed(() => (this.member() ? 'edit' : 'create'));

  protected readonly selectableOptions = computed(() =>
    this.roleOptions().map((option) => ({
      ...option,
      disabled: !isRoleSelectable(option, this.mode(), this.canAssignRole()),
    })),
  );

  protected readonly roleHint = computed(() => {
    if (this.member() && this.rolesUnavailable()) {
      return "Liste des rôles indisponible : le rôle ne peut pas être modifié pour l'instant.";
    }
    if (this.canAssignRole()) return null;
    return this.member()
      ? "Vous n'avez pas le droit d'attribuer un rôle : il restera inchangé."
      : "Sans le droit d'attribuer un rôle, seuls les rôles système sont proposés.";
  });

  /** Libelles du membre edite inclus, meme s'ils ne sont plus au referentiel. */
  protected readonly zoneChoices = computed(() => {
    const extra = this.member()?.zoneLabels ?? [];
    return [...new Set([...this.zoneOptions(), ...extra])];
  });

  protected readonly skillSuggestions = signal<string[]>([]);

  constructor() {
    // Chaque ouverture repart de la fiche editee, ou d'un formulaire vierge.
    effect(() => {
      if (!this.visible()) return;
      const member = this.member();
      const options = this.roleOptions();
      const canAssign = this.canAssignRole();
      const canEditProfile = this.canEditProfile();
      const rolesUnavailable = this.rolesUnavailable();
      // Hors suivi : le `writeValue` des champs PrimeNG lit leurs signaux internes ;
      // suivi, chaque choix dans la liste relancerait l'effet et reinitialiserait le formulaire.
      untracked(() => {
        this.form.enable();
        this.form.reset({
          name: member?.name ?? '',
          email: member?.email ?? '',
          phone: member?.phone ?? '',
          roleValue: member ? memberRoleValue(member, options) : defaultRoleValue(options, canAssign),
          zoneLabels: [...(member?.zoneLabels ?? [])],
          skills: [...(member?.skills ?? [])],
          password: '',
        });
        // Le role ne se modifie qu'avec `role:assign`, la fiche qu'avec `user:update`.
        if (member && (!canAssign || rolesUnavailable)) this.form.controls.roleValue.disable();
        if (!canEditProfile) {
          for (const [key, control] of Object.entries(this.form.controls)) {
            if (key !== 'roleValue') control.disable();
          }
        }
      });
    });
  }

  protected searchSkills(event: AutoCompleteCompleteEvent): void {
    const query = event.query.trim().toLocaleLowerCase('fr');
    const chosen = new Set(this.form.controls.skills.value);
    const matches = this.skillCatalog().filter(
      (skill) => !chosen.has(skill) && skill.toLocaleLowerCase('fr').includes(query),
    );
    this.skillSuggestions.set(matches.slice(0, 20));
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
      name: value.name.trim(),
      email: value.email.trim(),
      phone: value.phone.trim() || null,
      password: value.password || null,
      roleValue: value.roleValue,
      zoneLabels: value.zoneLabels,
      skills: value.skills.map((skill) => skill.trim()).filter((skill) => skill.length > 0),
    });
  }
}
