import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import type { Zone } from '@domain/zones/zone.model';

/**
 * Creation et renommage — presentationnel.
 *
 * Un seul composant pour les deux operations : le formulaire est identique, et
 * la seule difference (existence d'une zone a editer) est portee par une
 * entree. Deux composants jumeaux auraient diverge a la premiere evolution.
 */
@Component({
  selector: 'app-zone-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, MessageModule],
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
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-bottom: 1rem;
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
      [draggable]="false"
      [style]="{ width: '26rem' }"
      [header]="zone() ? 'Renommer la zone' : 'Ajouter une zone'"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="zoneName">Nom de la zone</label>
          <input pInputText id="zoneName" formControlName="name" placeholder="Atelier Peinture" />
        </div>

        @if (zone()) {
          <div class="hint">
            Le libelle sera repercute sur les machines de cette zone : l'escalade et les analytics
            s'appuient encore dessus.
          </div>
        }

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" styleClass="w-full" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            label="Enregistrer"
            [loading]="saving()"
            [disabled]="form.invalid || saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class ZoneEditorDialog {
  readonly visible = input.required<boolean>();
  readonly zone = input<Zone | null>(null);
  readonly saving = input<boolean>(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<string>();
  readonly close = output<void>();

  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
  });

  constructor() {
    // Le formulaire suit la zone editee : ouvrir le dialogue sur une autre
    // zone ne doit pas conserver la valeur precedente.
    effect(() => {
      const zone = this.zone();
      untracked(() => this.form.reset({ name: zone?.name ?? '' }));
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
    this.submitted.emit(this.form.getRawValue().name.trim());
  }
}
