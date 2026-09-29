import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { PasswordModule } from 'primeng/password';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';

/** Dialogue unique, monte une fois dans le shell, pilote par `PasswordConfirmService`. */
@Component({
  selector: 'app-password-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, DialogModule, PasswordModule],
  styles: `
    form {
      display: grid;
      gap: 0.75rem;
    }
    .error {
      color: var(--p-red-500);
      font-size: 0.8125rem;
    }
    .footer {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="open()"
      (visibleChange)="!$event && cancel()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(26rem, 95vw)' }"
      [header]="service.pending()?.title ?? ''"
    >
      <form (ngSubmit)="submit()">
        <p>{{ service.pending()?.message }}</p>
        <label for="confirm-password">Votre mot de passe</label>
        <p-password
          inputId="confirm-password"
          [(ngModel)]="password"
          name="password"
          [feedback]="false"
          [toggleMask]="true"
          styleClass="w-full"
          inputStyleClass="w-full"
          [attr.aria-describedby]="error() ? 'confirm-password-error' : null"
        />
        @if (error()) {
          <div id="confirm-password-error" class="error" role="alert">{{ error() }}</div>
        }
        <div class="footer">
          <p-button label="Annuler" severity="secondary" [text]="true" (onClick)="cancel()" />
          <p-button
            type="submit"
            [label]="service.pending()?.confirmLabel ?? 'Confirmer'"
            severity="danger"
            [loading]="checking()"
            [disabled]="!password"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class PasswordConfirmDialog {
  protected readonly service = inject(PasswordConfirmService);
  protected readonly open = computed(() => this.service.pending() !== null);
  protected readonly error = signal<string | null>(null);
  protected readonly checking = signal(false);
  protected password = '';

  protected async submit(): Promise<void> {
    if (!this.password || this.checking()) return;
    this.checking.set(true);
    this.error.set(await this.service.submit(this.password));
    this.checking.set(false);
    if (!this.error()) this.password = '';
  }

  protected cancel(): void {
    this.password = '';
    this.error.set(null);
    this.service.cancel();
  }
}
