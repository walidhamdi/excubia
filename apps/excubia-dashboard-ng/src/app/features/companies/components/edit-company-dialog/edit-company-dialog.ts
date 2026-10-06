import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { MessageModule } from 'primeng/message';
import type { Company, UpdateCompanyCommand } from '@domain/companies/company.model';

/**
 * Modification d'une societe — presentationnel.
 *
 * Le slug est affiche mais pas modifiable : il alimente les ACL MQTT, et le
 * serveur l'ignore en modification.
 */
@Component({
  selector: 'app-edit-company-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, ToggleSwitchModule, MessageModule],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 1rem;
    }
    .field--inline {
      flex-direction: row;
      align-items: center;
      gap: 0.75rem;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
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
      [style]="{ width: '28rem', maxWidth: 'calc(100vw - 2rem)' }"
      header="Modifier la société"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="editCompanyName">Nom de la société</label>
          <input pInputText id="editCompanyName" formControlName="name" autocomplete="organization" />
        </div>

        @if (company(); as current) {
          <div class="field">
            <span class="hint">Identifiant (slug) : <code>{{ current.slug }}</code> — non modifiable.</span>
          </div>
        }

        <div class="field field--inline">
          <p-toggleswitch inputId="editCompanyActive" formControlName="isActive" />
          <label for="editCompanyActive">Société active</label>
        </div>

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            label="Enregistrer"
            [loading]="saving()"
            [disabled]="formStatus() !== 'VALID' || saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class EditCompanyDialog {
  readonly visible = input.required<boolean>();
  readonly company = input<Company | null>(null);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<UpdateCompanyCommand>();
  readonly close = output<void>();

  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(255)]],
    isActive: [true],
  });

  protected readonly formStatus = toSignal(this.form.statusChanges, { initialValue: this.form.status });

  constructor() {
    effect(() => {
      const company = this.company();
      if (this.visible()) {
        untracked(() => this.form.reset({ name: company?.name ?? '', isActive: company?.isActive ?? true }));
      }
    });
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }

  protected submit(): void {
    const company = this.company();
    if (!company || this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({ id: company.id, name: value.name.trim(), isActive: value.isActive });
  }
}
