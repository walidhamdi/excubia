import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, untracked } from '@angular/core';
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
import { MessageModule } from 'primeng/message';
import type { CompanyCreated, CreateCompanyCommand } from '@domain/companies/company.model';
import { MIN_PASSWORD_LENGTH, passwordPolicyError } from '@domain/staff/password-policy';

const passwordPolicy = (control: AbstractControl<string>): ValidationErrors | null => {
  const message = passwordPolicyError(control.value ?? '');
  return message ? { policy: message } : null;
};

/**
 * Creation d'une societe et de son premier administrateur — presentationnel.
 *
 * Le serveur cree les deux en UNE transaction : le formulaire refuse de
 * soumettre l'un sans l'autre. Apres succes, le dialogue affiche le jeton
 * d'enrolement au lieu de se fermer : il doit etre reporte sur les Jetson.
 */
@Component({
  selector: 'app-create-company-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, PasswordModule, MessageModule],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 1rem;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .section-title {
      font-size: 0.8125rem;
      font-weight: 700;
      color: var(--p-primary-color);
      margin: 1.25rem 0 0.75rem;
      padding-top: 1rem;
      border-top: 1px solid var(--p-content-border-color);
    }
    .token-box {
      padding: 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-hover-background);
      margin: 1rem 0;
      word-break: break-all;
    }
    .token-box__label {
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.375rem;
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
      [style]="{ width: '30rem', maxWidth: 'calc(100vw - 2rem)' }"
      [header]="created() ? 'Société créée' : 'Créer un client'"
      [draggable]="false"
    >
      @if (created(); as result) {
        <p>
          La société <strong>{{ result.company.name }}</strong> et son administrateur
          <strong>{{ result.admin.email }}</strong> ont été créés.
        </p>
        <div class="token-box">
          <div class="token-box__label">JETON D'ENRÔLEMENT — à configurer sur les Jetson de ce client</div>
          <code>{{ result.company.enrollmentToken }}</code>
        </div>
        <div class="footer">
          <p-button label="Fermer" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button label="Piloter cette société" (onClick)="piloted.emit(result.company.id)" />
        </div>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="field">
            <label for="companyName">Nom de la société</label>
            <input pInputText id="companyName" formControlName="name" placeholder="Usine Nord" autocomplete="organization" />
          </div>

          <div class="section-title">Premier administrateur de cette société</div>

          <div class="field">
            <label for="adminName">Nom de l'administrateur</label>
            <input pInputText id="adminName" formControlName="adminName" placeholder="Ahmed Ben Ali" autocomplete="off" />
          </div>
          <div class="field">
            <label for="adminEmail">Adresse e-mail</label>
            <input
              pInputText
              id="adminEmail"
              type="email"
              formControlName="adminEmail"
              placeholder="admin@usine-nord.local"
              autocomplete="off"
            />
          </div>
          <div class="field">
            <label for="adminPassword">Mot de passe ({{ MIN_PASSWORD_LENGTH }} caractères minimum)</label>
            <p-password
              inputId="adminPassword"
              formControlName="adminPassword"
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
              label="Créer la société"
              [loading]="saving()"
              [disabled]="formStatus() !== 'VALID' || saving()"
            />
          </div>
        </form>
      }
    </p-dialog>
  `,
})
export class CreateCompanyDialog {
  readonly visible = input.required<boolean>();
  readonly saving = input<boolean>(false);
  readonly created = input<CompanyCreated | null>(null);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<CreateCompanyCommand>();
  readonly close = output<void>();
  readonly piloted = output<string>();

  protected readonly MIN_PASSWORD_LENGTH = MIN_PASSWORD_LENGTH;

  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    adminName: ['', [Validators.maxLength(255)]],
    adminEmail: ['', [Validators.required, Validators.email]],
    adminPassword: ['', [passwordPolicy]],
  });

  /** Statut en signal : en zoneless/OnPush, `form.invalid` lu dans le template ne se rafraichit pas seul. */
  protected readonly formStatus = toSignal(this.form.statusChanges, { initialValue: this.form.status });
  private readonly passwordValue = toSignal(this.form.controls.adminPassword.valueChanges, { initialValue: '' });

  /** N'accuse qu'une fois la saisie commencee. */
  protected readonly passwordError = computed(() => {
    const value = this.passwordValue();
    return value.length > 0 ? passwordPolicyError(value) : null;
  });

  constructor() {
    // Chaque ouverture repart d'un formulaire vierge.
    effect(() => {
      if (this.visible()) untracked(() => this.form.reset());
    });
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
      admin: {
        // Le schema exige un nom : a defaut, l'email en tient lieu.
        name: value.adminName.trim() || value.adminEmail.trim(),
        email: value.adminEmail.trim(),
        password: value.adminPassword,
      },
    });
  }
}
