import { ChangeDetectionStrategy, Component, computed, effect, input, output, untracked } from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { MessageModule } from 'primeng/message';
import {
  PLANNED_STOP_TYPES,
  PLANNED_STOP_TYPE_LABELS,
  type CreatePlannedStopCommand,
  type PlannedStopType,
} from '@domain/planned-stops/planned-stop.model';

export interface StopMachineOption {
  readonly label: string;
  readonly value: string;
}

const TYPE_OPTIONS = PLANNED_STOP_TYPES.map((value) => ({ value, label: PLANNED_STOP_TYPE_LABELS[value] }));

/** La fin doit suivre le debut : sinon la fenetre ne couvre rien et le serveur l'accepterait quand meme. */
const endAfterStart = (group: AbstractControl): ValidationErrors | null => {
  const { startAt, endAt } = group.value as { startAt: string; endAt: string };
  if (!startAt || !endAt) return null;
  return new Date(endAt).getTime() > new Date(startAt).getTime() ? null : { endBeforeStart: true };
};

/** `yyyy-MM-ddTHH:mm` local, format attendu par `<input type="datetime-local">`. */
const toLocalInput = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/**
 * Declaration d'un arret planifie — presentationnel.
 *
 * Champ natif `datetime-local` : saisie clavier fiable, clavier adapte sur
 * mobile, et aucune ambiguite de fuseau (la valeur est locale, convertie en
 * ISO UTC a l'envoi).
 */
@Component({
  selector: 'app-planned-stop-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, SelectModule, TextareaModule, MessageModule],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 0.875rem;
      min-width: 0;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
    @media (max-width: 520px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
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
      [style]="{ width: '32rem', maxWidth: 'calc(100vw - 1rem)' }"
      header="Planifier un arrêt"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="stopMachine">Machine</label>
          <p-select
            inputId="stopMachine"
            formControlName="machineId"
            [options]="machineList()"
            optionLabel="label"
            optionValue="value"
            [filter]="true"
            placeholder="Choisir une machine"
            appendTo="body"
            [fluid]="true"
          />
          @if (form.controls.machineId.touched && form.controls.machineId.invalid) {
            <span class="error" role="alert">Choisissez la machine concernée.</span>
          }
        </div>

        <div class="field">
          <label for="stopType">Type</label>
          <p-select
            inputId="stopType"
            formControlName="type"
            [options]="typeOptions"
            optionLabel="label"
            optionValue="value"
            appendTo="body"
            [fluid]="true"
          />
        </div>

        <div class="grid">
          <div class="field">
            <label for="stopStart">Début</label>
            <input pInputText id="stopStart" type="datetime-local" formControlName="startAt" />
            @if (form.controls.startAt.touched && form.controls.startAt.invalid) {
              <span class="error" role="alert">Date de début obligatoire.</span>
            }
          </div>
          <div class="field">
            <label for="stopEnd">Fin</label>
            <input pInputText id="stopEnd" type="datetime-local" formControlName="endAt" />
            @if (form.controls.endAt.touched && form.controls.endAt.invalid) {
              <span class="error" role="alert">Date de fin obligatoire.</span>
            } @else if (form.touched && form.hasError('endBeforeStart')) {
              <span class="error" role="alert">La fin doit suivre le début.</span>
            }
          </div>
        </div>

        <div class="field">
          <label for="stopDescription">Description (facultatif)</label>
          <textarea
            pTextarea
            id="stopDescription"
            formControlName="description"
            rows="2"
            placeholder="Calibration annuelle"
          ></textarea>
          @if (form.controls.description.invalid) {
            <span class="error" role="alert">2 000 caractères au maximum.</span>
          }
        </div>

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button type="submit" label="Planifier" [loading]="saving()" [disabled]="saving()" />
        </div>
      </form>
    </p-dialog>
  `,
})
export class PlannedStopDialog {
  readonly visible = input.required<boolean>();
  readonly machineOptions = input<readonly StopMachineOption[]>([]);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<CreatePlannedStopCommand>();
  readonly close = output<void>();

  protected readonly typeOptions = TYPE_OPTIONS;
  protected readonly machineList = computed(() => [...this.machineOptions()]);

  protected readonly form = new FormGroup(
    {
      machineId: new FormControl<string | null>(null, Validators.required),
      type: new FormControl<PlannedStopType>('PREVENTIVE', { nonNullable: true, validators: Validators.required }),
      startAt: new FormControl('', { nonNullable: true, validators: Validators.required }),
      endAt: new FormControl('', { nonNullable: true, validators: Validators.required }),
      description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(2000) }),
    },
    { validators: endAfterStart },
  );

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        // Proposition : la prochaine heure pleine, pour une heure.
        const start = new Date();
        start.setMinutes(0, 0, 0);
        start.setHours(start.getHours() + 1);
        const end = new Date(start.getTime() + 3_600_000);
        this.form.reset({
          machineId: this.machineOptions().length === 1 ? (this.machineOptions()[0]?.value ?? null) : null,
          type: 'PREVENTIVE',
          startAt: toLocalInput(start),
          endAt: toLocalInput(end),
          description: '',
        });
      });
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
      machineId: value.machineId!,
      type: value.type,
      description: value.description,
      startAt: new Date(value.startAt),
      endAt: new Date(value.endAt),
    });
  }
}
