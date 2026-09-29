import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import { ToastModule } from 'primeng/toast';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { formatCountdown, lockoutSeconds, loginFailureMessage } from './lockout';

/**
 * Ecran de connexion.
 *
 * Le composant ne connait ni HTTP, ni jeton, ni navigation : il declare une
 * intention a la facade, la mecanique de session vit dans les effects.
 *
 * Verrouillage (429) : le serveur bloque le compte ou l'adresse pour une
 * duree donnee. On desactive l'envoi pendant ce temps, avec un decompte,
 * plutot que de laisser l'utilisateur relancer une tentative vouee a l'echec.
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
      min-height: 100dvh;
      padding: 1rem;
      background: var(--p-surface-ground, var(--p-content-background));
    }
    .card {
      width: min(24rem, 100%);
      padding: 2rem 1.5rem;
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
      margin: 0;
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
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    p-message {
      display: block;
      margin-bottom: 1rem;
    }
  `,
  template: `
    <form class="card" [formGroup]="form" (ngSubmit)="submit()" novalidate aria-labelledby="login-title">
      <div class="brand">
        <h1 class="brand__name" id="login-title">EXCUBIA</h1>
        <div class="brand__tagline">SUPERVISION IA D'USINE</div>
      </div>

      <div class="field">
        <label for="email">Adresse e-mail</label>
        <input
          pInputText
          id="email"
          name="email"
          type="email"
          inputmode="email"
          formControlName="email"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          [attr.aria-invalid]="emailError() ? true : null"
          [attr.aria-describedby]="emailError() ? 'email-error' : null"
          (blur)="touched.set(true)"
        />
        @if (emailError()) {
          <span class="error" id="email-error" role="alert">Adresse e-mail requise et valide.</span>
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
          ariaLabel="Mot de passe"
        />
        @if (passwordError()) {
          <span class="error" role="alert">Mot de passe requis.</span>
        }
      </div>

      @if (lockedSeconds() > 0) {
        <p-message
          severity="warn"
          icon="pi pi-lock"
          [text]="'Trop de tentatives. Nouvel essai possible dans ' + countdown() + '.'"
        />
      } @else if (failureMessage(); as message) {
        <p-message severity="error" [text]="message" />
      }

      <p-button
        type="submit"
        [label]="lockedSeconds() > 0 ? 'Patientez… ' + countdown() : 'Se connecter'"
        styleClass="w-full"
        [loading]="auth.loading()"
        [disabled]="auth.loading() || lockedSeconds() > 0"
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

  /** Tentative d'envoi ou champ quitte : les erreurs ne s'affichent qu'ensuite. */
  protected readonly touched = signal(false);
  private readonly submitted = signal(false);
  private readonly values = signal(this.form.getRawValue());

  protected readonly emailError = computed(() => {
    const email = this.values().email;
    return this.touched() && (!email || this.form.controls.email.invalid);
  });
  protected readonly passwordError = computed(() => this.submitted() && !this.values().password);

  protected readonly failureMessage = computed(() => {
    const failure = this.auth.failure();
    return failure ? loginFailureMessage(failure) : null;
  });

  private readonly lockedUntil = signal(0);
  private readonly now = signal(Date.now());
  protected readonly lockedSeconds = computed(() => Math.max(0, Math.ceil((this.lockedUntil() - this.now()) / 1000)));
  protected readonly countdown = computed(() => formatCountdown(this.lockedSeconds()));

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.values.set(this.form.getRawValue()));

    // Chaque nouvel echec 429 (nouvel objet) relance le decompte.
    effect(() => {
      const seconds = lockoutSeconds(this.auth.failure());
      if (seconds) {
        this.now.set(Date.now());
        this.lockedUntil.set(Date.now() + seconds * 1000);
      }
    });

    const timer = setInterval(() => {
      if (this.lockedUntil() > this.now()) this.now.set(Date.now());
    }, 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected submit(): void {
    this.touched.set(true);
    this.submitted.set(true);
    if (this.form.invalid || this.lockedSeconds() > 0) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.auth.login(email.trim(), password);
  }
}
