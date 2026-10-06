import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import type { KnowledgeDraft, KnowledgeEntry } from '@domain/knowledge/knowledge.model';
import { ChipsInput } from './chips-input';

/**
 * Creation et modification d'une fiche — presentationnel. Un seul formulaire
 * pour les deux : les champs sont ceux du meme schema Joi.
 */
@Component({
  selector: 'app-knowledge-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, InputNumberModule, MessageModule, ChipsInput],
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
      gap: 0 1rem;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 0.875rem;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .required::after {
      content: ' *';
      color: var(--p-red-500);
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
      margin-top: 0.5rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="!$event && close.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '40rem' }"
      [breakpoints]="{ '640px': '95vw' }"
      [header]="entry() ? 'Modifier la fiche' : 'Nouvelle fiche'"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="grid">
          <div class="field">
            <label for="kbCode" class="required">Code erreur</label>
            <input pInputText id="kbCode" formControlName="errorCode" placeholder="4523" />
          </div>
          <div class="field">
            <label for="kbTitle" class="required">Titre</label>
            <input pInputText id="kbTitle" formControlName="title" placeholder="Force de sertissage hors tolérance" />
          </div>
          <div class="field">
            <label for="kbBrand">Marque</label>
            <input pInputText id="kbBrand" formControlName="brand" placeholder="KOMAX" />
          </div>
          <div class="field">
            <label for="kbType">Modèle de machine</label>
            <input pInputText id="kbType" formControlName="machineType" placeholder="Kappa 320" />
          </div>
        </div>
        <div class="field">
          <label for="kbSymptoms">Symptômes</label>
          <app-chips-input inputId="kbSymptoms" formControlName="symptoms" />
        </div>
        <div class="field">
          <label for="kbCauses">Causes</label>
          <app-chips-input inputId="kbCauses" formControlName="causes" />
        </div>
        <div class="field">
          <label for="kbSolutions">Solutions</label>
          <app-chips-input inputId="kbSolutions" formControlName="solutions" />
        </div>
        <div class="grid">
          <div class="field">
            <label for="kbTime">Temps moyen de réparation (min)</label>
            <p-inputnumber inputId="kbTime" formControlName="avgRepairTime" [min]="0" [max]="100000" [useGrouping]="false" />
          </div>
          <div class="field">
            <label for="kbParts">Pièces nécessaires</label>
            <app-chips-input inputId="kbParts" formControlName="partsNeeded" placeholder="Référence puis Entrée" />
          </div>
        </div>

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" styleClass="w-full" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            [label]="entry() ? 'Enregistrer' : 'Créer'"
            [loading]="saving()"
            [disabled]="form.invalid || saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class KnowledgeEditorDialog {
  readonly visible = input.required<boolean>();
  readonly entry = input<KnowledgeEntry | null>(null);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<KnowledgeDraft>();
  readonly close = output<void>();

  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly form = this.fb.group({
    errorCode: ['', [Validators.required, Validators.maxLength(255)]],
    title: ['', [Validators.required, Validators.maxLength(255)]],
    brand: ['', Validators.maxLength(255)],
    machineType: ['', Validators.maxLength(255)],
    symptoms: [[] as readonly string[]],
    causes: [[] as readonly string[]],
    solutions: [[] as readonly string[]],
    partsNeeded: [[] as readonly string[]],
    avgRepairTime: this.fb.control<number | null>(null),
  });

  constructor() {
    // A chaque ouverture : fiche editee ou formulaire vierge.
    effect(() => {
      if (!this.visible()) return;
      const entry = this.entry();
      untracked(() =>
        this.form.reset({
          errorCode: entry?.errorCode ?? '',
          title: entry?.title ?? '',
          brand: entry?.brand ?? '',
          machineType: entry?.machineType ?? '',
          symptoms: entry?.symptoms ?? [],
          causes: entry?.causes ?? [],
          solutions: entry?.solutions ?? [],
          partsNeeded: entry?.partsNeeded ?? [],
          avgRepairTime: entry?.avgRepairTime ?? null,
        }),
      );
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({ ...value, brand: value.brand || null, machineType: value.machineType || null });
  }
}
