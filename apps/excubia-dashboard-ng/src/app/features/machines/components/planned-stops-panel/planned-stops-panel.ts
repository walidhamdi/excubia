import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import {
  PLANNED_STOP_LABELS,
  PLANNED_STOP_TYPES,
  type PlannedStop,
  type PlannedStopType,
} from '@domain/machines/machine-detail.model';
import { EmptyState } from '@shared/ui/state-views';

export interface PlannedStopDraft {
  readonly type: PlannedStopType;
  readonly description: string;
  readonly startAt: Date;
  readonly endAt: Date;
}

/** La fin doit suivre le debut : le serveur refuse sinon, autant le dire avant l'envoi. */
const endAfterStart = (group: AbstractControl): ValidationErrors | null => {
  const { startAt, endAt } = group.value as { startAt: string; endAt: string };
  return startAt && endAt && new Date(endAt) <= new Date(startAt) ? { endBeforeStart: true } : null;
};

/**
 * Arrets planifies d'une machine — presentationnel.
 *
 * Une fenetre declaree ici n'emet pas de fausse alerte. `formVersion` est
 * incremente par la page quand le serveur a accepte : le formulaire repart
 * alors vierge, et seulement alors.
 */
@Component({
  selector: 'app-planned-stops-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    ReactiveFormsModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TagModule,
    MessageModule,
    EmptyState,
  ],
  styles: `
    :host {
      display: block;
    }
    form {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0.75rem;
      align-items: end;
      padding: 0.875rem;
      margin-bottom: 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
    }
    label {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .full {
      grid-column: 1 / -1;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-size: 0.8125rem;
    }
    .when {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
      margin-top: 0.25rem;
    }
  `,
  template: `
    @if (canCreate()) {
      <form [formGroup]="form" (ngSubmit)="submit()" aria-label="Planifier un arrêt">
        <div class="field">
          <label for="stopType">Type</label>
          <p-select
            inputId="stopType"
            formControlName="type"
            [options]="typeOptions"
            optionLabel="label"
            optionValue="value"
            appendTo="body"
          />
        </div>
        <div class="field">
          <label for="stopDescription">Description</label>
          <input
            pInputText
            id="stopDescription"
            formControlName="description"
            placeholder="Maintenance préventive"
          />
        </div>
        <div class="field">
          <label for="stopStart">Début</label>
          <input pInputText id="stopStart" type="datetime-local" formControlName="startAt" />
        </div>
        <div class="field">
          <label for="stopEnd">Fin</label>
          <input pInputText id="stopEnd" type="datetime-local" formControlName="endAt" />
        </div>
        @if (endBeforeStart()) {
          <p-message class="full" severity="warn" text="La fin doit suivre le début." />
        }
        <div class="full">
          <p-button
            type="submit"
            label="Planifier"
            icon="pi pi-plus"
            [loading]="saving()"
            [disabled]="form.invalid || saving()"
          />
        </div>
      </form>
    }

    @if (rows().length === 0) {
      <app-empty-state icon="pi pi-calendar" message="Aucun arrêt planifié." />
    } @else {
      <ul>
        @for (stop of rows(); track stop.id) {
          <li>
            <div>
              <p-tag [value]="stop.typeLabel" severity="secondary" />
              <span> {{ stop.description || '—' }}</span>
              <div class="when">
                {{ stop.startAt | date: 'short' }} → {{ stop.endAt | date: 'short' }}
              </div>
            </div>
            @if (canDelete()) {
              <p-button
                icon="pi pi-trash"
                severity="danger"
                [text]="true"
                size="small"
                [disabled]="saving()"
                [ariaLabel]="'Supprimer l’arrêt ' + stop.typeLabel"
                (onClick)="deleted.emit(stop.id)"
              />
            }
          </li>
        }
      </ul>
    }
  `,
})
export class PlannedStopsPanel {
  readonly stops = input.required<readonly PlannedStop[]>();
  readonly canCreate = input(false);
  readonly canDelete = input(false);
  readonly saving = input(false);
  readonly formVersion = input(0);

  readonly submitted = output<PlannedStopDraft>();
  readonly deleted = output<string>();

  protected readonly typeOptions = PLANNED_STOP_TYPES.map((value) => ({
    value,
    label: PLANNED_STOP_LABELS[value] ?? value,
  }));

  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      type: ['PREVENTIVE' as PlannedStopType, Validators.required],
      description: ['', Validators.maxLength(2000)],
      startAt: ['', Validators.required],
      endAt: ['', Validators.required],
    },
    { validators: endAfterStart },
  );

  protected readonly endBeforeStart = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.hasError('endBeforeStart'))),
    { initialValue: false },
  );

  protected readonly rows = computed(() =>
    this.stops().map((stop) => ({
      ...stop,
      typeLabel: PLANNED_STOP_LABELS[stop.type] ?? stop.type,
    })),
  );

  constructor() {
    effect(() => {
      if (this.formVersion() > 0) untracked(() => this.form.reset());
    });
  }

  protected submit(): void {
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    // `datetime-local` est une heure LOCALE sans fuseau : `new Date()` l'interprete comme telle.
    this.submitted.emit({
      type: value.type,
      description: value.description.trim(),
      startAt: new Date(value.startAt),
      endAt: new Date(value.endAt),
    });
  }
}
