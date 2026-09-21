import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import { ToastModule } from 'primeng/toast';
import { AuthFacade } from '@core/state/auth/auth.facade';

/**
 * Ecran de connexion.
 *
 * Le formulaire est type de bout en bout (`nonNullable`) : `form.value.email`
 * est un `string`, jamais `string | null | undefined`, ce qui supprime la
 * classe entiere des gardes defensives sur les valeurs de formulaire.
 *
 * Le composant ne connait ni HTTP, ni jeton, ni navigation : il declare une
 * intention a la facade. Toute la mecanique de session vit dans les effects,
 * ce qui rend cet ecran testable sans la moindre infrastructure.
 */
@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule, PasswordModule, MessageModule, ToastModule],
  styles: `
    :host {
      display: grid;
      place-items: center;
      min-height: 100vh;
      padding: 1.5rem;
    }
    .card {
      width: min(24rem, 100%);
      padding: 2rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-lg);
      background: var(--p-content-background);
    }
    .brand {
      text-align: center;
      margin-bottom: 1.75rem;
    }
    .brand__name {
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: 0.2em;
      color: var(--p-primary-color);
    }
    .brand__tagline {
      font-size: 0.6875rem;
      letter-spacing: 0.16em;
      color: var(--p-text-muted-color);
      margin-top: 0.375rem;
    }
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
  `,
  template: `
    <form class="card" [formGroup]="form" (ngSubmit)="submit()">
      <div class="brand">
        <div class="brand__name">EXCUBIA</div>
        <div class="brand__tagline">FACTORY AI SUPERVISOR</div>
      </div>

      <div class="field">
        <label for="email">Email</label>
        <input
          pInputText
          id="email"
          type="email"
          formControlName="email"
          autocomplete="username"
          [attr.aria-invalid]="isInvalid('email')"
        />
        @if (isInvalid('email')) {
          <p-message severity="error" text="Email requis et valide" [size]="'small'" />
        }
      </div>

      <div class="field">
        <label for="password">Mot de passe</label>
        <p-password
          inputId="password"
          formControlName="password"
          [feedback]="false"
          [toggleMask]="true"
          styleClass="w-full"
          [inputStyle]="{ width: '100%' }"
          autocomplete="current-password"
        />
        @if (isInvalid('password')) {
          <p-message severity="error" text="Mot de passe requis" [size]="'small'" />
        }
      </div>

      @if (auth.failure(); as failure) {
        <p-message severity="error" [text]="failure.message" styleClass="w-full" />
      }

      <p-button
        type="submit"
        label="Se connecter"
        styleClass="w-full"
        [loading]="auth.loading()"
        [disabled]="auth.loading()"
      />
    </form>

    <p-toast position="bottom-right" />
  `,
})
export class LoginPage {
  protected readonly auth = inject(AuthFacade);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  protected isInvalid(control: 'email' | 'password'): boolean {
    const field = this.form.controls[control];
    return field.invalid && (field.dirty || field.touched);
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password);
  }
}
