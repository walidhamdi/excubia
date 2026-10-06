import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectButtonModule } from 'primeng/selectbutton';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import {
  FAULT_TYPES,
  STOP_ANSWERS,
  VALIDATION_LABELS,
  type AnswerCommand,
  type FaultType,
  type StopAnswer,
  type ValidationLabel,
} from '@domain/validations/validation.model';

/**
 * Formulaire de reponse — presentationnel.
 *
 * Deux vocabulaires selon le type de question : FAULT_REAL porte l'etiquette
 * d'apprentissage (+ type de panne facultatif), STOP_REASON son propre motif.
 * Le type de panne n'a de sens que pour une panne reelle : il est efface des
 * qu'on choisit autre chose, pour ne jamais envoyer une combinaison absurde.
 */
@Component({
  selector: 'app-validation-answer-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonModule, SelectButtonModule, InputTextModule, MessageModule],
  styles: `
    :host {
      display: block;
      margin-top: 0.75rem;
      padding: 0.75rem;
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-hover-background);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 0.75rem;
    }
    .field-label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .footer {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    p-selectbutton {
      flex-wrap: wrap;
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()">
      @if (isFault()) {
        <div class="field" data-tour="va-verdict">
          <span class="field-label" [id]="ids().label">Verdict</span>
          <p-selectbutton
            formControlName="label"
            [options]="labelOptions"
            optionLabel="label"
            optionValue="value"
            [ariaLabelledBy]="ids().label"
            size="small"
          />
          @if (form.controls.label.touched && form.controls.label.invalid) {
            <span class="error" role="alert">Choisissez un verdict.</span>
          }
        </div>
        @if (isRealFault()) {
          <div class="field">
            <span class="field-label" [id]="ids().faultType">Type de panne (facultatif)</span>
            <p-selectbutton
              formControlName="faultType"
              [options]="faultOptions"
              optionLabel="label"
              optionValue="value"
              [ariaLabelledBy]="ids().faultType"
              size="small"
            />
          </div>
        }
      } @else {
        <div class="field" data-tour="va-stop-reason">
          <span class="field-label" [id]="ids().answer">Motif de l'arrêt</span>
          <p-selectbutton
            formControlName="answer"
            [options]="stopOptions"
            optionLabel="label"
            optionValue="value"
            [ariaLabelledBy]="ids().answer"
            size="small"
          />
          @if (form.controls.answer.touched && form.controls.answer.invalid) {
            <span class="error" role="alert">Choisissez un motif.</span>
          }
        </div>
      }

      <div class="field" data-tour="va-comment">
        <label class="field-label" [for]="ids().comment">Commentaire (facultatif)</label>
        <input pInputText [id]="ids().comment" formControlName="comment" placeholder="Ce que vous avez constaté" />
        @if (form.controls.comment.invalid) {
          <span class="error" role="alert">500 caractères au maximum.</span>
        }
      </div>

      @if (failureMessage(); as message) {
        <p-message severity="error" [text]="message" size="small" />
      }

      <div class="footer">
        <p-button data-tour="va-submit" type="submit" label="Envoyer la réponse" size="small" [loading]="sending()" [disabled]="sending()" />
      </div>
    </form>
  `,
})
export class ValidationAnswerForm {
  readonly requestId = input.required<string>();
  readonly kind = input.required<string>();
  readonly sending = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<AnswerCommand>();

  protected readonly labelOptions = [...VALIDATION_LABELS];
  protected readonly faultOptions = [...FAULT_TYPES];
  protected readonly stopOptions = [...STOP_ANSWERS];

  private readonly formBuilder = inject(FormBuilder);

  protected readonly form = this.formBuilder.group({
    label: this.formBuilder.control<ValidationLabel | null>(null),
    faultType: this.formBuilder.control<FaultType | null>(null),
    answer: this.formBuilder.control<StopAnswer | null>(null),
    comment: this.formBuilder.nonNullable.control('', Validators.maxLength(500)),
  });

  protected readonly isFault = computed(() => this.kind() === 'FAULT_REAL');
  private readonly label = toSignal(this.form.controls.label.valueChanges, { initialValue: null });
  protected readonly isRealFault = computed(() => this.label() === 'REAL_FAULT');

  /** Identifiants uniques par demande : plusieurs formulaires coexistent sur la page. */
  protected readonly ids = computed(() => {
    const id = this.requestId();
    return {
      label: `answer-label-${id}`,
      faultType: `answer-fault-${id}`,
      answer: `answer-stop-${id}`,
      comment: `answer-comment-${id}`,
    };
  });

  constructor() {
    this.form.controls.label.valueChanges.pipe(takeUntilDestroyed()).subscribe((label) => {
      if (label !== 'REAL_FAULT') this.form.controls.faultType.setValue(null, { emitEvent: false });
    });
  }

  protected submit(): void {
    const { label, faultType, answer, comment } = this.form.getRawValue();
    const verdictMissing = this.isFault() ? !label : !answer;
    if (verdictMissing || this.form.invalid) {
      const control = this.isFault() ? this.form.controls.label : this.form.controls.answer;
      control.setErrors({ required: true });
      this.form.markAllAsTouched();
      return;
    }
    this.submitted.emit(
      this.isFault()
        ? { kind: 'FAULT_REAL', label: label!, faultType, comment }
        : { kind: 'STOP_REASON', answer: answer!, comment },
    );
  }
}
