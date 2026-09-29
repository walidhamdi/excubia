import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import type { CompanyCreated, CreateCompanyCommand } from '@domain/companies/company.model';

/** Longueur minimale imposee par le serveur sur le mot de passe administrateur. */
const MIN_PASSWORD_LENGTH = 8;

/**
 * Creation d'une societe et de son premier administrateur — presentationnel.
 *
 * Le serveur cree les deux en UNE transaction : une societe sans compte pour
 * s'y connecter n'est pas un etat utile. Le formulaire reflete cette
 * indivisibilite en refusant de soumettre l'un sans l'autre.
 *
 * Apres succes, on affiche le token d'enrolement plutot que de refermer : il
 * doit etre reporte sur les Jetson du client, et ce n'est plus jamais l'unique
 * occasion de le lire.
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
      gap: 0.5rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [style]="{ width: '30rem' }"
      [header]="created() ? 'Societe creee' : 'Creer un client'"
      [draggable]="false"
    >
      @if (created(); as result) {
        <p>
          La societe <strong>{{ result.company.name }}</strong> et son administrateur
          <strong>{{ result.admin.email }}</strong> ont ete crees.
        </p>
        <div class="token-box">
          <div class="token-box__label">TOKEN D'ENROLEMENT — a configurer sur les Jetson de ce client</div>
          <code>{{ result.company.enrollmentToken }}</code>
        </div>
        <div class="footer">
          <p-button label="Piloter cette societe" (onClick)="piloted.emit(result.company.id)" />
          <p-button label="Fermer" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
        </div>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="field">
            <label for="companyName">Nom de la societe</label>
            <input pInputText id="companyName" formControlName="name" placeholder="Usine Nord" />
          </div>

          <div class="section-title">Premier administrateur de cette societe</div>

          <div class="field">
            <label for="adminName">Nom</label>
            <input pInputText id="adminName" formControlName="adminName" placeholder="Ahmed Ben Ali" />
          </div>
          <div class="field">
            <label for="adminEmail">Email</label>
            <input
              pInputText
              id="adminEmail"
              type="email"
              formControlName="adminEmail"
              placeholder="admin@usine-nord.local"
            />
          </div>
          <div class="field">
            <label for="adminPassword">Mot de passe ({{ MIN_PASSWORD_LENGTH }} caracteres minimum)</label>
            <p-password
              inputId="adminPassword"
              formControlName="adminPassword"
              [feedback]="false"
              [toggleMask]="true"
              [inputStyle]="{ width: '100%' }"
            />
          </div>

          @if (failureMessage(); as message) {
            <p-message severity="error" [text]="message" styleClass="w-full" />
          }

          <div class="footer">
            <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
            <p-button
              type="submit"
              label="Creer la societe"
              [loading]="saving()"
              [disabled]="form.invalid || saving()"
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
    adminName: [''],
    adminEmail: ['', [Validators.required, Validators.email]],
    adminPassword: ['', [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)]],
  });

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
        // Le serveur retombe sur l'email si le nom est vide ; on rend cette
        // regle explicite ici plutot que de dependre d'un comportement distant.
        name: value.adminName.trim() || value.adminEmail.trim(),
        email: value.adminEmail.trim(),
        password: value.adminPassword,
      },
    });
  }
}
