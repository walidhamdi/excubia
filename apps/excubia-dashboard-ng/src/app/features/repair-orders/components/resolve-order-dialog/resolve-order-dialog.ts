import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { MessageModule } from 'primeng/message';
import {
  ACTION_TAKEN_OPTIONS,
  COMPONENT_OPTIONS,
  DECISION_OPTIONS,
  FALSE_ALARM_REASON_OPTIONS,
  FAULT_TYPE_OPTIONS,
  ROOT_CAUSE_OPTIONS,
  type Decision,
} from '@domain/repair-orders/resolution.vocabulary';
import { MAX_PHOTOS, validateAttachment } from '@domain/uploads/attachment';
import type { ResolveCommand } from '@domain/repair-orders/repair-order.model';

export interface ResolveFormResult {
  readonly command: ResolveCommand;
  readonly photos: readonly File[];
  readonly audio: File | null;
}

const COMMENT_MAX = 2000;

/**
 * Cloture d'intervention — presentationnel.
 *
 * AUCUNE reponse pre-cochee : le protocole d'etiquetage v2 l'interdit, une
 * valeur par defaut produirait des etiquettes que personne n'a posees. Les
 * champs obligatoires suivent la decision, comme le schema Joi du serveur.
 */
@Component({
  selector: 'app-resolve-order-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, SelectModule, SelectButtonModule, TextareaModule, MessageModule],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      margin-bottom: 0.875rem;
    }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
      gap: 0 0.75rem;
    }
    label,
    .legend {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .files {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin: 0.25rem 0 0;
      padding-left: 1rem;
    }
    p-select,
    textarea {
      width: 100%;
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
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      header="Clôturer l'intervention"
      [style]="{ width: '40rem' }"
      [breakpoints]="{ '640px': '100vw' }"
      appendTo="body"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <span class="legend" id="resolve-decision">Verdict *</span>
          <p-selectbutton
            formControlName="decision"
            [options]="decisionOptions"
            optionLabel="label"
            optionValue="value"
            ariaLabelledBy="resolve-decision"
          />
          @if (form.controls.decision.invalid && form.controls.decision.touched) {
            <span class="error">Indiquez s'il s'agissait d'une vraie panne ou d'une fausse alerte.</span>
          }
        </div>

        @if (decision() === 'TRUE_FAULT') {
          <div class="row">
            <div class="field">
              <label for="resolve-action">Action effectuée *</label>
              <p-select inputId="resolve-action" formControlName="actionTaken" [options]="actionOptions" optionLabel="label" optionValue="value" placeholder="Choisir" appendTo="body" />
              @if (form.controls.actionTaken.invalid && form.controls.actionTaken.touched) {
                <span class="error">L'action effectuée est obligatoire.</span>
              }
            </div>
            <div class="field">
              <label for="resolve-fault">Nature de la panne *</label>
              <p-select inputId="resolve-fault" formControlName="faultType" [options]="faultOptions" optionLabel="label" optionValue="value" placeholder="Choisir" appendTo="body" />
              @if (form.controls.faultType.invalid && form.controls.faultType.touched) {
                <span class="error">La nature de la panne est obligatoire.</span>
              }
            </div>
            <div class="field">
              <label for="resolve-component">Composant</label>
              <p-select inputId="resolve-component" formControlName="component" [options]="componentOptions" optionLabel="label" optionValue="value" placeholder="Facultatif" [showClear]="true" appendTo="body" />
            </div>
            <div class="field">
              <label for="resolve-cause">Cause racine</label>
              <p-select inputId="resolve-cause" formControlName="rootCause" [options]="rootCauseOptions" optionLabel="label" optionValue="value" placeholder="Facultatif" [showClear]="true" appendTo="body" />
            </div>
          </div>
        } @else if (decision() === 'FALSE_ALARM') {
          <div class="field">
            <label for="resolve-reason">Raison de la fausse alerte *</label>
            <p-select inputId="resolve-reason" formControlName="falseAlarmReason" [options]="reasonOptions" optionLabel="label" optionValue="value" placeholder="Choisir" appendTo="body" />
            @if (form.controls.falseAlarmReason.invalid && form.controls.falseAlarmReason.touched) {
              <span class="error">La raison est obligatoire.</span>
            }
          </div>
        }

        <div class="field">
          <label for="resolve-comment">Commentaire</label>
          <textarea pTextarea id="resolve-comment" formControlName="comment" rows="3" [maxlength]="commentMax"></textarea>
          @if (form.controls.comment.invalid) {
            <span class="error">{{ commentMax }} caractères au maximum.</span>
          }
        </div>

        @if (canUpload()) {
          <div class="row">
            <div class="field">
              <label for="resolve-photos">Photos (≤ {{ maxPhotos }}, 5 Mo chacune)</label>
              <input id="resolve-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple (change)="onPhotos($event)" />
              @if (photos().length) {
                <ul class="files">
                  @for (file of photos(); track file.name) {
                    <li>{{ file.name }}</li>
                  }
                </ul>
              }
            </div>
            <div class="field">
              <label for="resolve-audio">Message vocal (2 Mo max.)</label>
              <input id="resolve-audio" type="file" accept="audio/*" (change)="onAudio($event)" />
            </div>
          </div>
          @for (error of fileErrors(); track error) {
            <div class="error" role="alert">{{ error }}</div>
          }
        }

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button type="submit" label="Clôturer" icon="pi pi-check" [loading]="saving()" [disabled]="saving()" />
        </div>
      </form>
    </p-dialog>
  `,
})
export class ResolveOrderDialog {
  readonly visible = input.required<boolean>();
  readonly saving = input(false);
  readonly canUpload = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<ResolveFormResult>();
  readonly close = output<void>();

  protected readonly decisionOptions = [...DECISION_OPTIONS];
  protected readonly actionOptions = [...ACTION_TAKEN_OPTIONS];
  protected readonly faultOptions = [...FAULT_TYPE_OPTIONS];
  protected readonly componentOptions = [...COMPONENT_OPTIONS];
  protected readonly rootCauseOptions = [...ROOT_CAUSE_OPTIONS];
  protected readonly reasonOptions = [...FALSE_ALARM_REASON_OPTIONS];
  protected readonly maxPhotos = MAX_PHOTOS;
  protected readonly commentMax = COMMENT_MAX;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    decision: new FormControl<Decision | null>(null, Validators.required),
    actionTaken: new FormControl<string | null>(null),
    faultType: new FormControl<string | null>(null),
    component: new FormControl<string | null>(null),
    rootCause: new FormControl<string | null>(null),
    falseAlarmReason: new FormControl<string | null>(null),
    comment: ['', [Validators.maxLength(COMMENT_MAX)]],
  });

  protected readonly decision = signal<Decision | null>(null);
  protected readonly photos = signal<readonly File[]>([]);
  protected readonly audio = signal<File | null>(null);
  protected readonly fileErrors = signal<readonly string[]>([]);

  constructor() {
    // Les champs obligatoires dependent du verdict : meme regle que le `.when()` Joi.
    this.form.controls.decision.valueChanges.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((decision) => {
      this.decision.set(decision);
      const { actionTaken, faultType, falseAlarmReason } = this.form.controls;
      actionTaken.setValidators(decision === 'TRUE_FAULT' ? Validators.required : null);
      faultType.setValidators(decision === 'TRUE_FAULT' ? Validators.required : null);
      falseAlarmReason.setValidators(decision === 'FALSE_ALARM' ? Validators.required : null);
      for (const control of [actionTaken, faultType, falseAlarmReason]) control.updateValueAndValidity({ emitEvent: false });
    });

    // Chaque ouverture repart d'un formulaire vierge.
    effect(() => {
      if (!this.visible()) return;
      untracked(() => this.form.reset());
      this.photos.set([]);
      this.audio.set(null);
      this.fileErrors.set([]);
    });
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }

  protected onPhotos(event: Event): void {
    const files = Array.from((event.target as HTMLInputElement).files ?? []);
    const errors = files.map((file) => validateAttachment(file, 'photo')).filter((e): e is string => e !== null);
    const accepted = files.filter((file) => validateAttachment(file, 'photo') === null).slice(0, MAX_PHOTOS);
    if (files.length > MAX_PHOTOS) errors.push(`${MAX_PHOTOS} photos au maximum : les suivantes sont ignorées.`);
    this.photos.set(accepted);
    this.fileErrors.set(errors);
  }

  protected onAudio(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    const error = file ? validateAttachment(file, 'audio') : null;
    this.audio.set(error ? null : file);
    this.fileErrors.set(error ? [error] : []);
    if (error) (event.target as HTMLInputElement).value = '';
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const command: ResolveCommand =
      value.decision === 'TRUE_FAULT'
        ? {
            decision: 'TRUE_FAULT',
            actionTaken: value.actionTaken ?? '',
            faultType: value.faultType ?? '',
            component: value.component,
            rootCause: value.rootCause,
            comment: value.comment,
          }
        : { decision: 'FALSE_ALARM', falseAlarmReason: value.falseAlarmReason ?? '', comment: value.comment };
    this.submitted.emit({ command, photos: this.photos(), audio: this.audio() });
  }
}
